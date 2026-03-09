import { store } from './store.js';
import { PublicKey } from '@solana/web3.js';

export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';

export function processSystemInstruction(instruction, accounts) {
    const data = instruction.data;
    const discriminator = data.readUInt32LE(0);

    switch (discriminator) {
        case 0: // CreateAccount
            return handleCreateAccount(data, accounts);
        case 2: // Transfer
            return handleTransfer(data, accounts);
        default:
            throw new Error(`System Program: Unknown instruction discriminator ${discriminator}`);
    }
}

function handleCreateAccount(data, accounts) {
    // [u32 disc][u64 lamports][u64 space][32-byte owner pubkey]
    const lamports = Number(data.readBigUInt64LE(4));
    const space = Number(data.readBigUInt64LE(12));
    const owner = new PublicKey(data.slice(20, 52)).toBase58();

    const [payer, newAccount] = accounts;

    if (!newAccount.isSigner) {
        throw new Error('CreateAccount: New account must be a signer');
    }

    const payerAccount = store.getAccount(payer.pubkey);
    if (!payerAccount || payerAccount.lamports < lamports) {
        throw new Error('CreateAccount: Insufficient funds');
    }

    if (store.getAccount(newAccount.pubkey)) {
        throw new Error('CreateAccount: Account already exists');
    }

    // Debit payer
    payerAccount.lamports -= lamports;
    store.saveAccount(payer.pubkey, payerAccount);

    // Create new account
    store.saveAccount(newAccount.pubkey, {
        lamports: lamports,
        data: Buffer.alloc(space),
        owner: owner,
        executable: false
    });
}

function handleTransfer(data, accounts) {
    // [u32 disc][u64 lamports]
    const lamports = Number(data.readBigUInt64LE(4));
    const [from, to] = accounts;

    if (!from.isSigner) {
        throw new Error('Transfer: Source account must be a signer');
    }

    const fromAccount = store.getAccount(from.pubkey);
    if (!fromAccount || fromAccount.lamports < lamports) {
        throw new Error('Transfer: Insufficient funds');
    }

    let toAccount = store.getAccount(to.pubkey);
    if (!toAccount) {
        toAccount = {
            lamports: 0,
            data: Buffer.alloc(0),
            owner: SYSTEM_PROGRAM_ID,
            executable: false
        };
    }

    fromAccount.lamports -= lamports;
    toAccount.lamports += lamports;

    store.saveAccount(from.pubkey, fromAccount);
    store.saveAccount(to.pubkey, toAccount);
}
