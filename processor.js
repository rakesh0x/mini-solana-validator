import { Transaction, PublicKey } from '@solana/web3.js';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { store } from './store.js';
import { SYSTEM_PROGRAM_ID, processSystemInstruction } from './system-program.js';
import { TOKEN_PROGRAM_ID, processTokenInstruction } from './token-program.js';
import { ATA_PROGRAM_ID, processATAInstruction } from './ata-program.js';

export function processTransaction(encodedTx) {
    let tx;
    try {
        const buffer = Buffer.from(encodedTx, 'base64');
        tx = Transaction.from(buffer);
    } catch (e) {
        throw { code: -32602, message: 'Invalid transaction encoding' };
    }

    // 1. Verify blockhash
    if (!store.isValidBlockhash(tx.recentBlockhash)) {
        throw { code: -32003, message: 'Blockhash not found' };
    }

    // 2. Verify signatures
    const message = tx.serializeMessage();
    for (const { signature, publicKey } of tx.signatures) {
        if (!signature) {
          throw { code: -32003, message: `Missing signature for ${publicKey.toBase58()}` };
        }
        const isValid = nacl.sign.detached.verify(
            message,
            signature,
            publicKey.toBuffer()
        );
        if (!isValid) {
            throw { code: -32003, message: `Invalid signature for ${publicKey.toBase58()}` };
        }
    }

    // 3. Execute instructions
    try {
        for (const instruction of tx.instructions) {
            const programId = instruction.programId.toBase58();
            const accounts = instruction.keys.map(key => ({
                pubkey: key.pubkey.toBase58(),
                isSigner: key.isSigner,
                isWritable: key.isWritable
            }));

            if (programId === SYSTEM_PROGRAM_ID) {
                processSystemInstruction(instruction, accounts);
            } else if (programId === TOKEN_PROGRAM_ID) {
                processTokenInstruction(instruction, accounts);
            } else if (programId === ATA_PROGRAM_ID) {
                processATAInstruction(instruction, accounts);
            } else {
                throw new Error(`Unknown program: ${programId}`);
            }
        }
    } catch (e) {
        console.error('Execution Error:', e.message);
        const sig = tx.signatures[0] && tx.signatures[0].signature ? bs58.encode(tx.signatures[0].signature) : 'unknown';
        store.recordSignature(sig, e.message);
        throw { code: -32003, message: `Transaction failed: ${e.message}` };
    }

    const signatureBase58 = tx.signatures[0].signature ? bs58.encode(tx.signatures[0].signature) : '';
    
    store.recordSignature(signatureBase58);
    store.advanceSlot();

    console.log(`Transaction Success: ${signatureBase58}`);
    return signatureBase58;
}
