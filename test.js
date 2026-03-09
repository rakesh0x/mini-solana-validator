import {
    Connection,
    Keypair,
    SystemProgram,
    Transaction,
    clusterApiUrl,
    PublicKey,
    sendAndConfirmTransaction
} from '@solana/web3.js';
import {
    createMint,
    getOrCreateAssociatedTokenAccount,
    mintTo,
    transfer,
    getAccount,
    getMint,
    TOKEN_PROGRAM_ID
} from '@solana/spl-token';
import bs58 from 'bs58';

async function sendAndConfirm(connection, tx, signers) {
    const signature = await connection.sendTransaction(tx, signers);
    console.log('Transaction sent:', signature);
    
    let confirmed = false;
    for (let i = 0; i < 30; i++) {
        const { value } = await connection.getSignatureStatuses([signature]);
        if (value && value[0] && value[0].confirmationStatus === 'finalized') {
            confirmed = true;
            break;
        }
        await new Promise(r => setTimeout(r, 500));
    }
    if (!confirmed) throw new Error(`Transaction ${signature} confirmation timed out`);
    return signature;
}

async function test() {
    const connection = new Connection('http://127.0.0.1:3000', 'confirmed');
    const payer = Keypair.generate();

    console.log('--- Testing Airdrop ---');
    const airdropSig = await connection.requestAirdrop(payer.publicKey, 10 * 10**9);
    console.log('Airdrop Signature:', airdropSig);
    
    // Manual polling
    await new Promise(r => setTimeout(r, 1000));
    let balance = await connection.getBalance(payer.publicKey);
    console.log('Payer Balance:', balance);

    console.log('\n--- Testing System Program Transfer ---');
    const receiver = Keypair.generate();
    const transferTx = new Transaction().add(
        SystemProgram.transfer({
            fromPubkey: payer.publicKey,
            toPubkey: receiver.publicKey,
            lamports: 1 * 10**9
        })
    );
    await sendAndConfirm(connection, transferTx, [payer]);
    
    balance = await connection.getBalance(receiver.publicKey);
    console.log('Receiver Balance:', balance);

    console.log('\n--- Testing SPL Token Program (Mint Creation) ---');
    const mint = Keypair.generate();
    const rent = await connection.getMinimumBalanceForRentExemption(82);
    const createMintTx = new Transaction().add(
        SystemProgram.createAccount({
            fromPubkey: payer.publicKey,
            newAccountPubkey: mint.publicKey,
            lamports: rent,
            space: 82,
            programId: new PublicKey(TOKEN_PROGRAM_ID)
        }),
        {
            keys: [{ pubkey: mint.publicKey, isSigner: false, isWritable: true }],
            programId: new PublicKey(TOKEN_PROGRAM_ID),
            data: Buffer.from([20, 9, ...payer.publicKey.toBytes(), 0]) // InitializeMint2
        }
    );
    await sendAndConfirm(connection, createMintTx, [payer, mint]);
    console.log('Mint Created:', mint.publicKey.toBase58());

    console.log('\n--- Testing ATA Program ---');
    const ata = (await PublicKey.findProgramAddressSync(
        [receiver.publicKey.toBuffer(), new PublicKey(TOKEN_PROGRAM_ID).toBuffer(), mint.publicKey.toBuffer()],
        new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
    ))[0];
    
    const createAtaTx = new Transaction().add({
        keys: [
            { pubkey: payer.publicKey, isSigner: true, isWritable: true },
            { pubkey: ata, isSigner: false, isWritable: true },
            { pubkey: receiver.publicKey, isSigner: false, isWritable: false },
            { pubkey: mint.publicKey, isSigner: false, isWritable: false },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
            { pubkey: new PublicKey(TOKEN_PROGRAM_ID), isSigner: false, isWritable: false }
        ],
        programId: new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
        data: Buffer.alloc(0)
    });
    await sendAndConfirm(connection, createAtaTx, [payer]);
    console.log('ATA Created:', ata.toBase58());

    console.log('\n--- Testing MintTo ---');
    const mintToTx = new Transaction().add({
        keys: [
            { pubkey: mint.publicKey, isSigner: false, isWritable: true },
            { pubkey: ata, isSigner: false, isWritable: true },
            { pubkey: payer.publicKey, isSigner: true, isWritable: false }
        ],
        programId: new PublicKey(TOKEN_PROGRAM_ID),
        data: Buffer.from([7, 0x40, 0x42, 0x0f, 0, 0, 0, 0, 0]) // 1,000,000
    });
    await sendAndConfirm(connection, mintToTx, [payer]);
    
    const tokenBalance = await connection.getTokenAccountBalance(ata);
    console.log('ATA Token Balance:', tokenBalance.value.uiAmount);

    console.log('\n--- Testing Cluster Info ---');
    console.log('Version:', await connection.getVersion());
    console.log('Slot:', await connection.getSlot());
}

test().catch(console.error);
