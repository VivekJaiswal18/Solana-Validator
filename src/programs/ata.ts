import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { ledger, TOKEN_PROGRAM_ID, ATA_PROGRAM_ID, AccountInfo } from "../state.js";

const TOKEN_ACCOUNT_SIZE = 165;

export function executeAtaInstruction(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 6)
    throw new Error("CreateATA requires at least 6 accounts");

  const idempotent = data.length >= 1 && data[0] === 1;

  const payerKey = accountKeys[accountIndexes[0]];
  const ataKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];
  const mintKey = accountKeys[accountIndexes[3]];

  if (!signers.has(payerKey)) throw new Error("Payer must be a signer");

  const existing = ledger.getAccount(ataKey);
  if (existing && (existing.lamports > 0 || existing.data.length > 0)) {
    if (idempotent) return;
    throw new Error("ATA already exists");
  }

  const [derivedAta] = PublicKey.findProgramAddressSync(
    [
      new PublicKey(ownerKey).toBuffer(),
      new PublicKey(TOKEN_PROGRAM_ID).toBuffer(),
      new PublicKey(mintKey).toBuffer(),
    ],
    new PublicKey(ATA_PROGRAM_ID)
  );

  if (derivedAta.toBase58() !== ataKey) {
    throw new Error("Derived ATA address does not match provided account");
  }

  const rentExempt = ledger.rentExemptMinimum(TOKEN_ACCOUNT_SIZE);

  const payer = ledger.getOrCreateAccount(payerKey);
  if (payer.lamports < rentExempt) {
    throw new Error("Payer has insufficient funds for rent-exempt ATA");
  }
  payer.lamports -= rentExempt;

  const ataData = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  const mintBytes = bs58.decode(mintKey);
  const ownerBytes = bs58.decode(ownerKey);

  Buffer.from(mintBytes).copy(ataData, 0);
  Buffer.from(ownerBytes).copy(ataData, 32);
  ataData.writeBigUInt64LE(0n, 64);
  ataData.writeUInt32LE(0, 72);
  ataData[108] = 1;
  ataData.writeUInt32LE(0, 109);
  ataData.writeBigUInt64LE(0n, 121);
  ataData.writeUInt32LE(0, 129);

  const ataAccount: AccountInfo = {
    lamports: rentExempt,
    data: ataData,
    owner: TOKEN_PROGRAM_ID,
    executable: false,
    rentEpoch: 0,
  };
  ledger.setAccount(ataKey, ataAccount);
}
