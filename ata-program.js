import { store } from './store.js';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from './token-program.js';
import { SYSTEM_PROGRAM_ID } from './system-program.js';

export const ATA_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

export function processATAInstruction(instruction, accounts) {
    const data = instruction.data;
    const discriminator = data.length > 0 ? data[0] : 0;

    if (discriminator !== 0) {
        throw new Error(`ATA Program: Unknown instruction discriminator ${discriminator}`);
    }

    // Accounts: [payer, ata, owner, mint, systemProgram, tokenProgram]
    const [payer, ata, owner, mint] = accounts;

    // Verify ATA address
    const [expectedAta, bump] = PublicKey.findProgramAddressSync(
        [
            new PublicKey(owner.pubkey).toBuffer(),
            new PublicKey(TOKEN_PROGRAM_ID).toBuffer(),
            new PublicKey(mint.pubkey).toBuffer()
        ],
        new PublicKey(ATA_PROGRAM_ID)
    );

    if (expectedAta.toBase58() !== ata.pubkey) {
        throw new Error('ATA Program: Derived address mismatch');
    }

    if (store.getAccount(ata.pubkey)) {
        throw new Error('ATA Program: Account already exists');
    }

    const payerAcc = store.getAccount(payer.pubkey);
    const rentExemptBalance = (165 + 128) * 2; // Simple formula from request

    if (!payerAcc || payerAcc.lamports < rentExemptBalance) {
        throw new Error('ATA Program: Insufficient funds for rent exemption');
    }

    // Debit payer
    payerAcc.lamports -= rentExemptBalance;
    store.saveAccount(payer.pubkey, payerAcc);

    // Create and Initialize ATA
    const accountData = Buffer.alloc(165);
    accountData.set(new PublicKey(mint.pubkey).toBuffer(), 0);
    accountData.set(new PublicKey(owner.pubkey).toBuffer(), 32);
    accountData.writeBigUInt64LE(0n, 64); // amount
    accountData[108] = 1; // state: initialized

    store.saveAccount(ata.pubkey, {
        lamports: rentExemptBalance,
        data: accountData,
        owner: TOKEN_PROGRAM_ID,
        executable: false
    });
}
