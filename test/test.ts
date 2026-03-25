import {
  Connection,
  Keypair,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  transfer,
  burn,
  getAccount,
  getMint,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  createBurnInstruction,
  createCloseAccountInstruction,
} from "@solana/spl-token";

const URL = "http://localhost:3000";

async function rpc(method: string, params: any[] = []) {
  const res = await fetch(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json() as any;
}

async function main() {
  const connection = new Connection(URL, "confirmed");

  let passed = 0;
  let failed = 0;

  function assert(cond: boolean, msg: string) {
    if (cond) {
      console.log(`  PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  FAIL: ${msg}`);
      failed++;
    }
  }

  console.log("=== Cluster Info ===");
  {
    const ver = await rpc("getVersion");
    assert(ver.result["solana-core"] !== undefined, "getVersion returns solana-core");

    const health = await rpc("getHealth");
    assert(health.result === "ok", "getHealth returns ok");

    const slot = await rpc("getSlot");
    assert(typeof slot.result === "number", "getSlot returns number");

    const bh = await rpc("getBlockHeight");
    assert(typeof bh.result === "number", "getBlockHeight returns number");
  }

  console.log("\n=== Blockhash ===");
  {
    const res = await rpc("getLatestBlockhash");
    assert(typeof res.result.value.blockhash === "string", "getLatestBlockhash returns blockhash");
    assert(typeof res.result.value.lastValidBlockHeight === "number", "getLatestBlockhash returns lastValidBlockHeight");
    assert(res.result.context.slot !== undefined, "getLatestBlockhash has context.slot");
  }

  console.log("\n=== Airdrop & Balance ===");
  const payer = Keypair.generate();
  {
    const sig = await connection.requestAirdrop(payer.publicKey, 100 * LAMPORTS_PER_SOL);
    assert(typeof sig === "string" && sig.length > 0, "requestAirdrop returns signature");

    await connection.confirmTransaction(sig);

    const balance = await connection.getBalance(payer.publicKey);
    assert(balance === 100 * LAMPORTS_PER_SOL, `Balance is 100 SOL (got ${balance / LAMPORTS_PER_SOL})`);
  }

  console.log("\n=== SOL Transfer via sendAndConfirmTransaction ===");
  const recipient = Keypair.generate();
  {
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: recipient.publicKey,
        lamports: 2 * LAMPORTS_PER_SOL,
      })
    );

    const sig = await sendAndConfirmTransaction(connection, tx, [payer]);
    assert(typeof sig === "string", "sendAndConfirmTransaction returns signature");

    const payerBal = await connection.getBalance(payer.publicKey);
    const recipBal = await connection.getBalance(recipient.publicKey);
    assert(payerBal === 98 * LAMPORTS_PER_SOL, `Payer balance is 98 SOL (got ${payerBal / LAMPORTS_PER_SOL})`);
    assert(recipBal === 2 * LAMPORTS_PER_SOL, `Recipient balance is 2 SOL (got ${recipBal / LAMPORTS_PER_SOL})`);
  }

  console.log("\n=== getAccountInfo ===");
  {
    const info = await connection.getAccountInfo(payer.publicKey);
    assert(info !== null, "getAccountInfo returns non-null for funded account");
    assert(info!.lamports === 98 * LAMPORTS_PER_SOL, "getAccountInfo lamports correct");

    const noInfo = await connection.getAccountInfo(Keypair.generate().publicKey);
    assert(noInfo === null, "getAccountInfo returns null for unknown account");
  }

  console.log("\n=== Signature Status ===");
  {
    const dummyKey = Keypair.generate();
    const sig = await connection.requestAirdrop(dummyKey.publicKey, LAMPORTS_PER_SOL);
    const res = await rpc("getSignatureStatuses", [[sig]]);
    assert(res.result.value[0] !== null, "getSignatureStatuses returns status for known sig");
    assert(res.result.value[0].confirmationStatus === "confirmed", "Status is confirmed");

    const res2 = await rpc("getSignatureStatuses", [["1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111"]]);
    assert(res2.result.value[0] === null, "getSignatureStatuses returns null for unknown sig");
  }

  console.log("\n=== Create Mint via @solana/spl-token ===");
  let mintPubkey: any;
  {
    mintPubkey = await createMint(
      connection,
      payer,
      payer.publicKey,
      null,
      9
    );
    assert(mintPubkey !== null, "createMint returned pubkey");

    const mintInfo = await getMint(connection, mintPubkey);
    assert(mintInfo.decimals === 9, `Mint decimals is 9 (got ${mintInfo.decimals})`);
    assert(mintInfo.supply === 0n, "Mint supply is 0");
    assert(mintInfo.mintAuthority?.equals(payer.publicKey) === true, "Mint authority is payer");
  }

  console.log("\n=== Create ATA via @solana/spl-token ===");
  let payerAta: any;
  {
    payerAta = await createAssociatedTokenAccount(
      connection,
      payer,
      mintPubkey,
      payer.publicKey
    );
    assert(payerAta !== null, "createAssociatedTokenAccount returned pubkey");

    const ataAccount = await getAccount(connection, payerAta);
    assert(ataAccount.mint.equals(mintPubkey), "ATA has correct mint");
    assert(ataAccount.owner.equals(payer.publicKey), "ATA has correct owner");
    assert(ataAccount.amount === 0n, "ATA initial amount is 0");
  }

  console.log("\n=== Mint Tokens via @solana/spl-token ===");
  {
    await mintTo(
      connection,
      payer,
      mintPubkey,
      payerAta,
      payer,
      1_000_000_000_000
    );

    const ataAccount = await getAccount(connection, payerAta);
    assert(ataAccount.amount === 1_000_000_000_000n, `Token amount is 1T (got ${ataAccount.amount})`);

    const mintInfo = await getMint(connection, mintPubkey);
    assert(mintInfo.supply === 1_000_000_000_000n, `Mint supply is 1T (got ${mintInfo.supply})`);
  }

  console.log("\n=== getTokenAccountBalance ===");
  {
    const balRes = await rpc("getTokenAccountBalance", [payerAta.toBase58()]);
    assert(balRes.result.value.amount === "1000000000000", `Token balance is 1000000000000 (got ${balRes.result.value.amount})`);
    assert(balRes.result.value.decimals === 9, "Token decimals is 9");
  }

  console.log("\n=== Create Recipient ATA & Transfer ===");
  let recipientAta: any;
  {
    recipientAta = await createAssociatedTokenAccount(
      connection,
      payer,
      mintPubkey,
      recipient.publicKey
    );

    await transfer(
      connection,
      payer,
      payerAta,
      recipientAta,
      payer,
      500_000_000_000
    );

    const srcAccount = await getAccount(connection, payerAta);
    const dstAccount = await getAccount(connection, recipientAta);
    assert(srcAccount.amount === 500_000_000_000n, `Source has 500B tokens (got ${srcAccount.amount})`);
    assert(dstAccount.amount === 500_000_000_000n, `Dest has 500B tokens (got ${dstAccount.amount})`);
  }

  console.log("\n=== TransferChecked ===");
  {
    const blockhash = (await rpc("getLatestBlockhash")).result.value.blockhash;
    const tx = new Transaction().add(
      createTransferCheckedInstruction(
        payerAta,
        mintPubkey,
        recipientAta,
        payer.publicKey,
        100_000_000_000n,
        9
      )
    );
    tx.recentBlockhash = blockhash;
    tx.feePayer = payer.publicKey;
    tx.sign(payer);
    const raw = tx.serialize().toString("base64");
    const res = await rpc("sendTransaction", [raw, { encoding: "base64" }]);
    assert(!res.error, `TransferChecked succeeded (${res.error?.message || "ok"})`);

    const srcAccount = await getAccount(connection, payerAta);
    assert(srcAccount.amount === 400_000_000_000n, `Source has 400B after checked transfer (got ${srcAccount.amount})`);
  }

  console.log("\n=== getTokenAccountsByOwner ===");
  {
    const res = await rpc("getTokenAccountsByOwner", [
      payer.publicKey.toBase58(),
      { mint: mintPubkey.toBase58() },
      { encoding: "base64" },
    ]);
    assert(res.result.value.length >= 1, `Found ${res.result.value.length} token account(s) for payer`);
    assert(res.result.value[0].pubkey === payerAta.toBase58(), "Correct ATA pubkey returned");
  }

  console.log("\n=== Burn via @solana/spl-token ===");
  {
    await burn(
      connection,
      payer,
      payerAta,
      mintPubkey,
      payer,
      100_000_000_000
    );

    const ataAccount = await getAccount(connection, payerAta);
    assert(ataAccount.amount === 300_000_000_000n, `After burn balance is 300B (got ${ataAccount.amount})`);

    const mintInfo = await getMint(connection, mintPubkey);
    assert(mintInfo.supply === 900_000_000_000n, `Mint supply is 900B after burn (got ${mintInfo.supply})`);
  }

  console.log("\n=== Error handling ===");
  {
    const res = await rpc("nonExistentMethod");
    assert(res.error?.code === -32601, "Unknown method returns -32601");

    const fakePubkey = Keypair.generate();
    const balRes = await rpc("getTokenAccountBalance", [fakePubkey.publicKey.toBase58()]);
    assert(balRes.error !== undefined, "getTokenAccountBalance for non-existent account returns error");
  }

  console.log("\n=== Insufficient funds rejection ===");
  {
    const poor = Keypair.generate();
    await connection.requestAirdrop(poor.publicKey, 100);
    const blockhash = (await rpc("getLatestBlockhash")).result.value.blockhash;
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: poor.publicKey,
        toPubkey: payer.publicKey,
        lamports: 1_000_000,
      })
    );
    tx.recentBlockhash = blockhash;
    tx.feePayer = poor.publicKey;
    tx.sign(poor);
    const raw = tx.serialize().toString("base64");
    const res = await rpc("sendTransaction", [raw, { encoding: "base64" }]);
    assert(res.error?.code === -32003, "Insufficient funds returns -32003");
  }

  console.log("\n=== getMinimumBalanceForRentExemption ===");
  {
    const res = await rpc("getMinimumBalanceForRentExemption", [165]);
    assert(typeof res.result === "number" && res.result > 0, `Rent exemption for 165 bytes: ${res.result}`);
  }

  console.log("\n=== simulateTransaction ===");
  {
    const res = await rpc("simulateTransaction", ["AAAA", { encoding: "base64" }]);
    assert(res.result.value.err === null, "simulateTransaction returns no error");
  }

  console.log("\n=== isBlockhashValid ===");
  {
    const bh = (await rpc("getLatestBlockhash")).result.value.blockhash;
    const res = await rpc("isBlockhashValid", [bh]);
    assert(res.result.value === true, "Known blockhash is valid");

    const res2 = await rpc("isBlockhashValid", ["11111111111111111111111111111111"]);
    assert(res2.result.value === false, "Unknown blockhash is invalid");
  }

  console.log("\n=== getMultipleAccounts ===");
  {
    const res = await rpc("getMultipleAccounts", [
      [payer.publicKey.toBase58(), Keypair.generate().publicKey.toBase58()],
      { encoding: "base64" },
    ]);
    assert(res.result.value[0] !== null, "First account found");
    assert(res.result.value[1] === null, "Second account null");
  }

  console.log(`\n========================================`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log(`========================================`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("Test error:", e);
  process.exit(1);
});
