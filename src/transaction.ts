import { Transaction } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import {
  ledger,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ATA_PROGRAM_ID,
} from "./state.js";
import { executeSystemInstruction } from "./programs/system.js";
import { executeTokenInstruction } from "./programs/token.js";
import { executeAtaInstruction } from "./programs/ata.js";

const KNOWN_SKIP_PROGRAMS = new Set([
  "ComputeBudget111111111111111111111111111111",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJBfCVP4kQnJaJANB7G78pVe3VbWwXZdBZAg",
  "SysvarRent111111111111111111111111111111111",
  "Sysvar1111111111111111111111111111111111111",
  "SysvarC1ock11111111111111111111111111111111",
]);

export function processTransaction(encodedTx: string): string {
  const txBytes = Buffer.from(encodedTx, "base64");
  const tx = Transaction.from(txBytes);

  if (!tx.signature) {
    throw new Error("Transaction has no signature");
  }

  const message = tx.serializeMessage();
  const signers = new Set<string>();

  for (let i = 0; i < tx.signatures.length; i++) {
    const sigEntry = tx.signatures[i];
    const pubkey = sigEntry.publicKey.toBase58();
    const sig = sigEntry.signature;

    if (!sig || sig.every((b: number) => b === 0)) {
      throw new Error(`Missing signature for ${pubkey}`);
    }

    const valid = nacl.sign.detached.verify(
      new Uint8Array(message),
      new Uint8Array(sig),
      sigEntry.publicKey.toBytes()
    );

    if (!valid) {
      throw new Error(`Invalid signature for ${pubkey}`);
    }

    signers.add(pubkey);
  }

  const recentBlockhash = tx.recentBlockhash;
  if (!recentBlockhash || !ledger.isValidBlockhash(recentBlockhash)) {
    throw new Error("Invalid or unknown recent blockhash");
  }

  const compiledMessage = tx.compileMessage();
  const accountKeys = compiledMessage.accountKeys.map((k) => k.toBase58());

  for (const ix of tx.instructions) {
    const programId = ix.programId.toBase58();
    const ixData = Buffer.from(ix.data);
    const ixAccountIndexes = ix.keys.map((k) => {
      return accountKeys.indexOf(k.pubkey.toBase58());
    });

    switch (programId) {
      case SYSTEM_PROGRAM_ID:
        executeSystemInstruction(ixData, accountKeys, ixAccountIndexes, signers);
        break;
      case TOKEN_PROGRAM_ID:
        executeTokenInstruction(ixData, accountKeys, ixAccountIndexes, signers);
        break;
      case ATA_PROGRAM_ID:
        executeAtaInstruction(ixData, accountKeys, ixAccountIndexes, signers);
        break;
      default:
        if (!KNOWN_SKIP_PROGRAMS.has(programId)) {
          throw new Error(`Unknown program: ${programId}`);
        }
        break;
    }
  }

  const signature = bs58.encode(tx.signatures[0].signature!);

  ledger.incrementSlot();
  ledger.recordSignature(signature, {
    slot: ledger.getSlot(),
    confirmations: null,
    err: null,
    confirmationStatus: "confirmed",
  });

  return signature;
}
