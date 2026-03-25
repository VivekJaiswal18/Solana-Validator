import bs58 from "bs58";
import { ledger, SYSTEM_PROGRAM_ID, AccountInfo } from "../state.js";

export function executeSystemInstruction(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (data.length < 4) throw new Error("System instruction too short");

  const discriminator = data.readUInt32LE(0);

  switch (discriminator) {
    case 0:
      createAccount(data, accountKeys, accountIndexes, signers);
      break;
    case 1:
      assign(data, accountKeys, accountIndexes, signers);
      break;
    case 2:
      transfer(data, accountKeys, accountIndexes, signers);
      break;
    case 3:
      createAccountWithSeed(data, accountKeys, accountIndexes, signers);
      break;
    case 4:
      advanceNonceAccount();
      break;
    case 8:
      allocate(data, accountKeys, accountIndexes, signers);
      break;
    default:
      break;
  }
}

function createAccount(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 2) throw new Error("CreateAccount requires 2 accounts");
  const payerKey = accountKeys[accountIndexes[0]];
  const newAccountKey = accountKeys[accountIndexes[1]];

  if (!signers.has(payerKey)) throw new Error("Payer must be a signer");
  if (!signers.has(newAccountKey)) throw new Error("New account must be a signer");

  const lamports = Number(data.readBigUInt64LE(4));
  const space = Number(data.readBigUInt64LE(12));
  const ownerBytes = data.subarray(20, 52);
  const ownerKey = bs58.encode(ownerBytes);

  const existing = ledger.getAccount(newAccountKey);
  if (existing && (existing.lamports > 0 || existing.data.length > 0)) {
    throw new Error("Account already exists");
  }

  const payer = ledger.getOrCreateAccount(payerKey);
  if (payer.lamports < lamports) {
    throw new Error("Insufficient funds for CreateAccount");
  }

  payer.lamports -= lamports;

  const newAcc: AccountInfo = {
    lamports,
    data: Buffer.alloc(space),
    owner: ownerKey,
    executable: false,
    rentEpoch: 0,
  };
  ledger.setAccount(newAccountKey, newAcc);
}

function transfer(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 2) throw new Error("Transfer requires 2 accounts");
  const fromKey = accountKeys[accountIndexes[0]];
  const toKey = accountKeys[accountIndexes[1]];

  if (!signers.has(fromKey)) throw new Error("Source must be a signer");

  const lamports = Number(data.readBigUInt64LE(4));

  const from = ledger.getOrCreateAccount(fromKey);
  if (from.lamports < lamports) {
    throw new Error("Insufficient funds for transfer");
  }

  const to = ledger.getOrCreateAccount(toKey);
  from.lamports -= lamports;
  to.lamports += lamports;
}

function assign(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 1) throw new Error("Assign requires 1 account");
  const accountKey = accountKeys[accountIndexes[0]];
  if (!signers.has(accountKey)) throw new Error("Account must be a signer");

  const ownerBytes = data.subarray(4, 36);
  const ownerKey = bs58.encode(ownerBytes);

  const acc = ledger.getOrCreateAccount(accountKey);
  acc.owner = ownerKey;
}

function allocate(
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 1) throw new Error("Allocate requires 1 account");
  const accountKey = accountKeys[accountIndexes[0]];
  if (!signers.has(accountKey)) throw new Error("Account must be a signer");

  const space = Number(data.readBigUInt64LE(4));
  const acc = ledger.getOrCreateAccount(accountKey);
  acc.data = Buffer.alloc(space);
}

function createAccountWithSeed(
  _data: Buffer,
  _accountKeys: string[],
  _accountIndexes: number[],
  _signers: Set<string>
): void {
  // Not commonly used in test flows - no-op
}

function advanceNonceAccount(): void {
  // No-op for nonce advance
}
