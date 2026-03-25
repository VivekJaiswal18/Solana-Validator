import express, { Request, Response } from "express";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { ledger, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./state.js";
import { readTokenAccountData } from "./programs/token.js";
import { processTransaction } from "./transaction.js";

const app = express();
app.use(express.json({ limit: "10mb" }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

interface WsSubscription {
  id: number;
  method: string;
  signature?: string;
  commitment?: string;
}

const wsClients = new Map<WebSocket, WsSubscription[]>();

wss.on("connection", (ws: WebSocket) => {
  wsClients.set(ws, []);

  ws.on("message", (raw: Buffer) => {
    try {
      const msg = JSON.parse(raw.toString());
      handleWsMessage(ws, msg);
    } catch {}
  });

  ws.on("close", () => {
    wsClients.delete(ws);
  });
});

let nextSubId = 1;

function handleWsMessage(ws: WebSocket, msg: any) {
  const { jsonrpc, id, method, params } = msg;

  if (method === "signatureSubscribe") {
    const subId = nextSubId++;
    const signature = params?.[0];
    const commitment = params?.[1]?.commitment || "confirmed";

    const subs = wsClients.get(ws) || [];
    subs.push({ id: subId, method: "signatureSubscribe", signature, commitment });
    wsClients.set(ws, subs);

    ws.send(JSON.stringify({ jsonrpc: "2.0", result: subId, id }));

    const status = ledger.getSignatureStatus(signature);
    if (status) {
      setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            jsonrpc: "2.0",
            method: "signatureNotification",
            params: {
              result: { context: { slot: status.slot }, value: { err: status.err } },
              subscription: subId,
            },
          }));
        }
      }, 50);
    }
  } else if (method === "signatureUnsubscribe") {
    const subId = params?.[0];
    const subs = wsClients.get(ws) || [];
    const idx = subs.findIndex((s) => s.id === subId);
    if (idx !== -1) subs.splice(idx, 1);
    ws.send(JSON.stringify({ jsonrpc: "2.0", result: true, id }));
  } else {
    ws.send(JSON.stringify({ jsonrpc: "2.0", result: true, id }));
  }
}

export function notifySignature(signature: string, slot: number, err: any) {
  for (const [ws, subs] of wsClients) {
    for (const sub of subs) {
      if (sub.method === "signatureSubscribe" && sub.signature === signature) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            jsonrpc: "2.0",
            method: "signatureNotification",
            params: {
              result: { context: { slot }, value: { err } },
              subscription: sub.id,
            },
          }));
        }
      }
    }
  }
}

function jsonRpcSuccess(id: any, result: any) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id: any, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

app.post("/", (req: Request, res: Response) => {
  const body = req.body;

  if (!body || typeof body !== "object") {
    return res.json(jsonRpcError(null, -32600, "Invalid request"));
  }

  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== "2.0" || id === undefined || !method) {
    return res.json(jsonRpcError(id ?? null, -32600, "Invalid request"));
  }

  try {
    const result = handleMethod(method, params || []);
    return res.json(jsonRpcSuccess(id, result));
  } catch (err: any) {
    if (err.rpcCode) {
      return res.json(jsonRpcError(id, err.rpcCode, err.message));
    }
    return res.json(jsonRpcError(id, -32603, err.message || "Internal error"));
  }
});

class RpcError extends Error {
  rpcCode: number;
  constructor(code: number, message: string) {
    super(message);
    this.rpcCode = code;
  }
}

function handleMethod(method: string, params: any[]): any {
  switch (method) {
    case "getVersion":
      return getVersion();
    case "getSlot":
      return getSlot();
    case "getBlockHeight":
      return getBlockHeight();
    case "getHealth":
      return getHealth();
    case "getLatestBlockhash":
      return getLatestBlockhash();
    case "getRecentBlockhash":
      return getRecentBlockhash();
    case "getBalance":
      return getBalance(params);
    case "getAccountInfo":
      return getAccountInfo(params);
    case "getMultipleAccounts":
      return getMultipleAccounts(params);
    case "getMinimumBalanceForRentExemption":
      return getMinimumBalanceForRentExemption(params);
    case "getTokenAccountBalance":
      return getTokenAccountBalance(params);
    case "getTokenAccountsByOwner":
      return getTokenAccountsByOwner(params);
    case "requestAirdrop":
      return requestAirdrop(params);
    case "sendTransaction":
      return sendTransaction(params);
    case "simulateTransaction":
      return simulateTransaction(params);
    case "getSignatureStatuses":
      return getSignatureStatuses(params);
    case "isBlockhashValid":
      return isBlockhashValid(params);
    case "getFeeForMessage":
      return getFeeForMessage();
    case "getEpochInfo":
      return getEpochInfo();
    case "getGenesisHash":
      return getGenesisHash();
    case "getTransactionCount":
      return getTransactionCount();
    case "getRecentPerformanceSamples":
      return getRecentPerformanceSamples();
    case "getRecentPrioritizationFees":
      return getRecentPrioritizationFees();
    default:
      throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

function getVersion() {
  return { "solana-core": "1.18.0", "feature-set": 1 };
}

function getSlot() {
  return ledger.getSlot();
}

function getBlockHeight() {
  return ledger.getBlockHeight();
}

function getHealth() {
  return "ok";
}

function getLatestBlockhash() {
  const blockhash = ledger.generateBlockhash();
  return {
    context: { slot: ledger.getSlot() },
    value: {
      blockhash,
      lastValidBlockHeight: ledger.getBlockHeight() + 150,
    },
  };
}

function getRecentBlockhash() {
  const blockhash = ledger.generateBlockhash();
  return {
    context: { slot: ledger.getSlot() },
    value: {
      blockhash,
      feeCalculator: { lamportsPerSignature: 5000 },
    },
  };
}

function getBalance(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing pubkey");
  }
  const pubkey = params[0];
  validatePubkey(pubkey);

  const acc = ledger.getAccount(pubkey);
  return {
    context: { slot: ledger.getSlot() },
    value: acc ? acc.lamports : 0,
  };
}

function getAccountInfo(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing pubkey");
  }
  const pubkey = params[0];
  validatePubkey(pubkey);

  const acc = ledger.getAccount(pubkey);
  if (!acc) {
    return {
      context: { slot: ledger.getSlot() },
      value: null,
    };
  }

  return {
    context: { slot: ledger.getSlot() },
    value: formatAccountInfo(acc),
  };
}

function getMultipleAccounts(params: any[]) {
  if (!params || params.length < 1 || !Array.isArray(params[0])) {
    throw new RpcError(-32602, "Invalid params: need [pubkeys[]]");
  }

  const pubkeys: string[] = params[0];
  const values = pubkeys.map((pk) => {
    try {
      validatePubkey(pk);
    } catch {
      return null;
    }
    const acc = ledger.getAccount(pk);
    if (!acc) return null;
    return formatAccountInfo(acc);
  });

  return {
    context: { slot: ledger.getSlot() },
    value: values,
  };
}

function formatAccountInfo(acc: { data: Buffer; executable: boolean; lamports: number; owner: string; rentEpoch: number }) {
  return {
    data: [acc.data.toString("base64"), "base64"],
    executable: acc.executable,
    lamports: acc.lamports,
    owner: acc.owner,
    rentEpoch: acc.rentEpoch,
    space: acc.data.length,
  };
}

function getMinimumBalanceForRentExemption(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing data size");
  }
  const dataSize = params[0];
  if (typeof dataSize !== "number" || dataSize < 0) {
    throw new RpcError(-32602, "Invalid params: dataSize must be a non-negative number");
  }
  return ledger.rentExemptMinimum(dataSize);
}

function getTokenAccountBalance(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing pubkey");
  }
  const pubkey = params[0];
  validatePubkey(pubkey);

  const acc = ledger.getAccount(pubkey);
  if (!acc) {
    throw new RpcError(-32602, "Account not found");
  }

  try {
    const tokenData = readTokenAccountData(acc.data);
    const mintPubkey = bs58.encode(tokenData.mint);
    const mintAcc = ledger.getAccount(mintPubkey);
    let decimals = 0;
    if (mintAcc && mintAcc.data.length >= 82) {
      decimals = mintAcc.data[44];
    }

    const amountStr = tokenData.amount.toString();
    const uiAmount = Number(tokenData.amount) / Math.pow(10, decimals);

    return {
      context: { slot: ledger.getSlot() },
      value: {
        amount: amountStr,
        decimals,
        uiAmount,
        uiAmountString: uiAmount.toString(),
      },
    };
  } catch {
    throw new RpcError(-32602, "Account is not a token account");
  }
}

function getTokenAccountsByOwner(params: any[]) {
  if (!params || params.length < 2) {
    throw new RpcError(-32602, "Invalid params");
  }

  const ownerPubkey = params[0];
  validatePubkey(ownerPubkey);

  const filter = params[1];
  const filterMint = filter?.mint;
  const filterProgramId = filter?.programId;

  const results: any[] = [];
  const allAccounts = ledger.getAllAccounts();

  for (const [pubkey, acc] of allAccounts) {
    if (acc.owner !== TOKEN_PROGRAM_ID) continue;
    if (acc.data.length < 165) continue;

    try {
      const tokenData = readTokenAccountData(acc.data);
      const tokenOwner = bs58.encode(tokenData.owner);
      if (tokenOwner !== ownerPubkey) continue;

      if (filterMint) {
        const tokenMint = bs58.encode(tokenData.mint);
        if (tokenMint !== filterMint) continue;
      }

      if (filterProgramId && acc.owner !== filterProgramId) continue;

      results.push({
        pubkey,
        account: formatAccountInfo(acc),
      });
    } catch {
      continue;
    }
  }

  return {
    context: { slot: ledger.getSlot() },
    value: results,
  };
}

function requestAirdrop(params: any[]) {
  if (!params || params.length < 2) {
    throw new RpcError(-32602, "Invalid params: need [pubkey, lamports]");
  }

  const pubkey = params[0];
  const lamports = params[1];

  validatePubkey(pubkey);
  if (typeof lamports !== "number" || lamports <= 0) {
    throw new RpcError(-32602, "Invalid params: lamports must be positive");
  }

  const acc = ledger.getOrCreateAccount(pubkey);
  acc.lamports += lamports;

  ledger.incrementSlot();

  const sigBytes = nacl.randomBytes(64);
  const signature = bs58.encode(sigBytes);

  ledger.recordSignature(signature, {
    slot: ledger.getSlot(),
    confirmations: null,
    err: null,
    confirmationStatus: "confirmed",
  });

  notifySignature(signature, ledger.getSlot(), null);

  return signature;
}

function sendTransaction(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing encoded transaction");
  }

  const encodedTx = params[0];
  if (typeof encodedTx !== "string") {
    throw new RpcError(-32602, "Invalid params: transaction must be a string");
  }

  try {
    const signature = processTransaction(encodedTx);
    notifySignature(signature, ledger.getSlot(), null);
    return signature;
  } catch (err: any) {
    throw new RpcError(-32003, err.message || "Transaction failed");
  }
}

function simulateTransaction(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing encoded transaction");
  }

  return {
    context: { slot: ledger.getSlot() },
    value: {
      err: null,
      logs: [],
      accounts: null,
      unitsConsumed: 0,
      returnData: null,
    },
  };
}

function getSignatureStatuses(params: any[]) {
  if (!params || params.length < 1 || !Array.isArray(params[0])) {
    throw new RpcError(-32602, "Invalid params: need [[sig1, sig2, ...]]");
  }

  const signatures: string[] = params[0];
  const values = signatures.map((sig) => {
    return ledger.getSignatureStatus(sig) || null;
  });

  return {
    context: { slot: ledger.getSlot() },
    value: values,
  };
}

function isBlockhashValid(params: any[]) {
  if (!params || params.length < 1) {
    throw new RpcError(-32602, "Invalid params: missing blockhash");
  }

  const blockhash = params[0];
  return {
    context: { slot: ledger.getSlot() },
    value: ledger.isValidBlockhash(blockhash),
  };
}

function getFeeForMessage() {
  return {
    context: { slot: ledger.getSlot() },
    value: 5000,
  };
}

function getEpochInfo() {
  return {
    absoluteSlot: ledger.getSlot(),
    blockHeight: ledger.getBlockHeight(),
    epoch: 0,
    slotIndex: ledger.getSlot(),
    slotsInEpoch: 432000,
    transactionCount: 0,
  };
}

function getGenesisHash() {
  return "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY";
}

function getTransactionCount() {
  return ledger.getSlot();
}

function getRecentPerformanceSamples() {
  return [];
}

function getRecentPrioritizationFees() {
  return [];
}

function validatePubkey(pubkey: string): void {
  if (typeof pubkey !== "string") {
    throw new RpcError(-32602, "Invalid pubkey: must be a string");
  }
  try {
    const decoded = bs58.decode(pubkey);
    if (decoded.length !== 32) {
      throw new Error("bad length");
    }
  } catch {
    throw new RpcError(-32602, `Invalid pubkey: ${pubkey}`);
  }
}

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`Mini Solana Validator running on port ${PORT}`);
});
