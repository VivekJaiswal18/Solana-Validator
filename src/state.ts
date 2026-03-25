import bs58 from "bs58";
import nacl from "tweetnacl";

export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SYSVAR_RENT_ID = "SysvarRent111111111111111111111111111111111";

export interface AccountInfo {
  lamports: number;
  data: Buffer;
  owner: string;
  executable: boolean;
  rentEpoch: number;
}

export interface TransactionStatus {
  slot: number;
  confirmations: null;
  err: null | object;
  confirmationStatus: string;
}

export class Ledger {
  private accounts: Map<string, AccountInfo> = new Map();
  private slot: number = 1;
  private blockHeight: number = 0;
  private blockhashes: Set<string> = new Set();
  private signatures: Map<string, TransactionStatus> = new Map();

  generateBlockhash(): string {
    const bytes = nacl.randomBytes(32);
    const hash = bs58.encode(bytes);
    this.blockhashes.add(hash);
    return hash;
  }

  isValidBlockhash(hash: string): boolean {
    return this.blockhashes.has(hash);
  }

  getSlot(): number {
    return this.slot;
  }

  incrementSlot(): void {
    this.slot++;
    this.blockHeight++;
  }

  getBlockHeight(): number {
    return this.blockHeight;
  }

  getAccount(pubkey: string): AccountInfo | null {
    return this.accounts.get(pubkey) || null;
  }

  setAccount(pubkey: string, info: AccountInfo): void {
    this.accounts.set(pubkey, info);
  }

  deleteAccount(pubkey: string): void {
    this.accounts.delete(pubkey);
  }

  getOrCreateAccount(pubkey: string): AccountInfo {
    let acc = this.accounts.get(pubkey);
    if (!acc) {
      acc = {
        lamports: 0,
        data: Buffer.alloc(0),
        owner: SYSTEM_PROGRAM_ID,
        executable: false,
        rentEpoch: 0,
      };
      this.accounts.set(pubkey, acc);
    }
    return acc;
  }

  recordSignature(sig: string, status: TransactionStatus): void {
    this.signatures.set(sig, status);
  }

  getSignatureStatus(sig: string): TransactionStatus | null {
    return this.signatures.get(sig) || null;
  }

  getAllAccounts(): Map<string, AccountInfo> {
    return this.accounts;
  }

  rentExemptMinimum(dataSize: number): number {
    return (dataSize + 128) * 2;
  }
}

export const ledger = new Ledger();
