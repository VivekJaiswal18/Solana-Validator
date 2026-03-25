import bs58 from "bs58";
import { ledger, TOKEN_PROGRAM_ID } from "../state.js";

const MINT_SIZE = 82;
const TOKEN_ACCOUNT_SIZE = 165;

export function executeTokenInstruction(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (data.length < 1) throw new Error("Token instruction too short");

  const discriminator = data[0];

  switch (discriminator) {
    case 0:
      initializeMint(data, accountKeys, accountIndexes);
      break;
    case 1:
      initializeAccount(data, accountKeys, accountIndexes);
      break;
    case 3:
      tokenTransfer(data, accountKeys, accountIndexes, signers);
      break;
    case 7:
      mintTo(data, accountKeys, accountIndexes, signers);
      break;
    case 8:
      burn(data, accountKeys, accountIndexes, signers);
      break;
    case 9:
      closeAccount(data, accountKeys, accountIndexes, signers);
      break;
    case 12:
      transferChecked(data, accountKeys, accountIndexes, signers);
      break;
    case 18:
      initializeAccount3(data, accountKeys, accountIndexes);
      break;
    case 20:
      initializeMint2(data, accountKeys, accountIndexes);
      break;
    default:
      throw new Error(`Unknown token instruction: ${discriminator}`);
  }
}

function writeMintData(
  buf: Buffer,
  mintAuthority: Buffer,
  supply: bigint,
  decimals: number,
  isInitialized: boolean,
  freezeAuthority: Buffer | null
): void {
  if (mintAuthority.length === 32) {
    buf.writeUInt32LE(1, 0);
    mintAuthority.copy(buf, 4);
  } else {
    buf.writeUInt32LE(0, 0);
  }
  buf.writeBigUInt64LE(supply, 36);
  buf[44] = decimals;
  buf[45] = isInitialized ? 1 : 0;
  if (freezeAuthority && freezeAuthority.length === 32) {
    buf.writeUInt32LE(1, 46);
    freezeAuthority.copy(buf, 50);
  } else {
    buf.writeUInt32LE(0, 46);
  }
}

function readMintData(buf: Buffer) {
  const mintAuthorityOption = buf.readUInt32LE(0);
  const mintAuthority = mintAuthorityOption === 1 ? buf.subarray(4, 36) : null;
  const supply = buf.readBigUInt64LE(36);
  const decimals = buf[44];
  const isInitialized = buf[45] === 1;
  const freezeAuthorityOption = buf.readUInt32LE(46);
  const freezeAuthority = freezeAuthorityOption === 1 ? buf.subarray(50, 82) : null;
  return { mintAuthority, supply, decimals, isInitialized, freezeAuthority };
}

function writeTokenAccountData(
  buf: Buffer,
  mint: Buffer,
  owner: Buffer,
  amount: bigint,
  state: number
): void {
  mint.copy(buf, 0);
  owner.copy(buf, 32);
  buf.writeBigUInt64LE(amount, 64);
  buf.writeUInt32LE(0, 72);
  buf[108] = state;
  buf.writeUInt32LE(0, 109);
  buf.writeBigUInt64LE(0n, 121);
  buf.writeUInt32LE(0, 129);
}

export function readTokenAccountData(buf: Buffer) {
  if (buf.length < TOKEN_ACCOUNT_SIZE)
    throw new Error("Not a token account (data too small)");
  const mint = buf.subarray(0, 32);
  const owner = buf.subarray(32, 64);
  const amount = buf.readBigUInt64LE(64);
  const state = buf[108];
  return { mint, owner, amount, state };
}

function initializeMint(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 1) throw new Error("InitializeMint requires 1 account");
  const mintKey = accountKeys[accountIndexes[0]];
  const acc = ledger.getAccount(mintKey);
  if (!acc) throw new Error("Mint account not found");
  if (acc.data.length >= MINT_SIZE && acc.data[45] === 1)
    throw new Error("Mint already initialized");

  const decimals = data[1];
  const mintAuthority = data.subarray(2, 34);
  const hasFreezeAuth = data.length > 34 ? data[34] : 0;
  const freezeAuth = hasFreezeAuth && data.length >= 67 ? data.subarray(35, 67) : null;

  if (acc.data.length < MINT_SIZE) {
    acc.data = Buffer.alloc(MINT_SIZE);
  }

  writeMintData(
    acc.data,
    Buffer.from(mintAuthority),
    0n,
    decimals,
    true,
    freezeAuth ? Buffer.from(freezeAuth) : null
  );
}

function initializeMint2(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 1) throw new Error("InitializeMint2 requires 1 account");
  const mintKey = accountKeys[accountIndexes[0]];
  const acc = ledger.getAccount(mintKey);
  if (!acc) throw new Error("Mint account not found");
  if (acc.data.length >= MINT_SIZE && acc.data[45] === 1)
    throw new Error("Mint already initialized");

  const decimals = data[1];
  const mintAuthority = data.subarray(2, 34);
  const hasFreezeAuth = data[34];
  const freezeAuth = hasFreezeAuth ? data.subarray(35, 67) : null;

  if (acc.data.length < MINT_SIZE) {
    acc.data = Buffer.alloc(MINT_SIZE);
  }

  writeMintData(
    acc.data,
    Buffer.from(mintAuthority),
    0n,
    decimals,
    true,
    freezeAuth ? Buffer.from(freezeAuth) : null
  );
}

function initializeAccount(
  _data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 3)
    throw new Error("InitializeAccount requires at least 3 accounts");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  const acc = ledger.getAccount(tokenAccountKey);
  if (!acc) throw new Error("Token account not found");

  const mintAcc = ledger.getAccount(mintKey);
  if (!mintAcc) throw new Error("Mint account not found");

  const mintBytes = bs58.decode(mintKey);
  const ownerBytes = bs58.decode(ownerKey);

  if (acc.data.length < TOKEN_ACCOUNT_SIZE) {
    acc.data = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  }

  writeTokenAccountData(
    acc.data,
    Buffer.from(mintBytes),
    Buffer.from(ownerBytes),
    0n,
    1
  );
}

function initializeAccount3(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 2)
    throw new Error("InitializeAccount3 requires 2 accounts");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];

  const ownerBytes = data.subarray(1, 33);

  const acc = ledger.getAccount(tokenAccountKey);
  if (!acc) throw new Error("Token account not found");

  const mintAcc = ledger.getAccount(mintKey);
  if (!mintAcc) throw new Error("Mint account not found");

  const mintBytes = bs58.decode(mintKey);

  if (acc.data.length < TOKEN_ACCOUNT_SIZE) {
    acc.data = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  }

  writeTokenAccountData(
    acc.data,
    Buffer.from(mintBytes),
    Buffer.from(ownerBytes),
    0n,
    1
  );
}

function mintTo(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("MintTo requires 3 accounts");

  const mintKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const authorityKey = accountKeys[accountIndexes[2]];

  if (!signers.has(authorityKey)) throw new Error("Authority must be a signer");

  const amount = data.readBigUInt64LE(1);

  const mintAcc = ledger.getAccount(mintKey);
  if (!mintAcc) throw new Error("Mint account not found");
  const mintData = readMintData(mintAcc.data);
  if (!mintData.isInitialized) throw new Error("Mint not initialized");

  if (
    !mintData.mintAuthority ||
    bs58.encode(mintData.mintAuthority) !== authorityKey
  ) {
    throw new Error("Authority does not match mint authority");
  }

  const destAcc = ledger.getAccount(destKey);
  if (!destAcc) throw new Error("Destination account not found");
  const destData = readTokenAccountData(destAcc.data);

  const newAmount = destData.amount + amount;
  destAcc.data.writeBigUInt64LE(newAmount, 64);

  const newSupply = mintData.supply + amount;
  mintAcc.data.writeBigUInt64LE(newSupply, 36);
}

function tokenTransfer(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("Transfer requires 3 accounts");

  const sourceKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  if (!signers.has(ownerKey)) throw new Error("Owner must be a signer");

  const amount = data.readBigUInt64LE(1);

  const sourceAcc = ledger.getAccount(sourceKey);
  if (!sourceAcc) throw new Error("Source account not found");
  const sourceData = readTokenAccountData(sourceAcc.data);

  if (bs58.encode(sourceData.owner) !== ownerKey) {
    throw new Error("Owner does not match source token account owner");
  }

  if (sourceData.amount < amount) {
    throw new Error("Insufficient token balance");
  }

  const destAcc = ledger.getAccount(destKey);
  if (!destAcc) throw new Error("Destination account not found");
  const destTokenData = readTokenAccountData(destAcc.data);

  sourceAcc.data.writeBigUInt64LE(sourceData.amount - amount, 64);
  destAcc.data.writeBigUInt64LE(destTokenData.amount + amount, 64);
}

function transferChecked(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 4) throw new Error("TransferChecked requires 4 accounts");

  const sourceKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const destKey = accountKeys[accountIndexes[2]];
  const ownerKey = accountKeys[accountIndexes[3]];

  if (!signers.has(ownerKey)) throw new Error("Owner must be a signer");

  const amount = data.readBigUInt64LE(1);
  const decimals = data[9];

  const mintAcc = ledger.getAccount(mintKey);
  if (!mintAcc) throw new Error("Mint account not found");
  const mintData = readMintData(mintAcc.data);
  if (mintData.decimals !== decimals) {
    throw new Error("Decimals mismatch");
  }

  const sourceAcc = ledger.getAccount(sourceKey);
  if (!sourceAcc) throw new Error("Source account not found");
  const sourceData = readTokenAccountData(sourceAcc.data);

  if (bs58.encode(sourceData.owner) !== ownerKey) {
    throw new Error("Owner does not match source token account owner");
  }

  if (sourceData.amount < amount) {
    throw new Error("Insufficient token balance");
  }

  const destAcc = ledger.getAccount(destKey);
  if (!destAcc) throw new Error("Destination account not found");
  const destTokenData = readTokenAccountData(destAcc.data);

  sourceAcc.data.writeBigUInt64LE(sourceData.amount - amount, 64);
  destAcc.data.writeBigUInt64LE(destTokenData.amount + amount, 64);
}

function burn(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("Burn requires 3 accounts");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  if (!signers.has(ownerKey)) throw new Error("Owner must be a signer");

  const amount = data.readBigUInt64LE(1);

  const tokenAcc = ledger.getAccount(tokenAccountKey);
  if (!tokenAcc) throw new Error("Token account not found");
  const tokenData = readTokenAccountData(tokenAcc.data);

  if (bs58.encode(tokenData.owner) !== ownerKey) {
    throw new Error("Owner does not match token account owner");
  }

  if (tokenData.amount < amount) {
    throw new Error("Insufficient token balance for burn");
  }

  tokenAcc.data.writeBigUInt64LE(tokenData.amount - amount, 64);

  const mintAcc = ledger.getAccount(mintKey);
  if (!mintAcc) throw new Error("Mint account not found");
  const mintData = readMintData(mintAcc.data);
  mintAcc.data.writeBigUInt64LE(mintData.supply - amount, 36);
}

function closeAccount(
  _data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("CloseAccount requires 3 accounts");

  const accountKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  if (!signers.has(ownerKey)) throw new Error("Owner must be a signer");

  const acc = ledger.getAccount(accountKey);
  if (!acc) throw new Error("Account not found");

  const tokenData = readTokenAccountData(acc.data);
  if (bs58.encode(tokenData.owner) !== ownerKey) {
    throw new Error("Owner does not match token account owner");
  }

  if (tokenData.amount !== 0n) {
    throw new Error("Token account balance is not zero");
  }

  const destAcc = ledger.getOrCreateAccount(destKey);
  destAcc.lamports += acc.lamports;

  ledger.deleteAccount(accountKey);
}
