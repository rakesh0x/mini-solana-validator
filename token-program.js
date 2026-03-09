import { store } from './store.js';
import { PublicKey } from '@solana/web3.js';

export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

/*
Token Account Data Layout (165 bytes):
[32 bytes mint][32 bytes owner][8 bytes amount (u64 LE)][36 bytes delegate option][1 byte state][12 bytes isNative option][8 bytes delegatedAmount (u64 LE)][36 bytes closeAuthority option]

Mint Data Layout (82 bytes):
[4 bytes mintAuthorityOption (u32 LE)][32 bytes mintAuthority][8 bytes supply (u64 LE)][1 byte decimals][1 byte isInitialized][4 bytes freezeAuthorityOption (u32 LE)][32 bytes freezeAuthority]
*/

export function processTokenInstruction(instruction, accounts) {
    const data = instruction.data;
    const discriminator = data[0];

    switch (discriminator) {
        case 0: // InitializeMint
        case 20: // InitializeMint2
            return handleInitializeMint2(data, accounts);
        case 1: // InitializeAccount
        case 18: // InitializeAccount3
            return handleInitializeAccount3(data, accounts);
        case 7: // MintTo
            return handleMintTo(data, accounts);
        case 3: // Transfer
            return handleTransfer(data, accounts);
        case 12: // TransferChecked
            return handleTransferChecked(data, accounts);
        case 8: // Burn
            return handleBurn(data, accounts);
        case 9: // CloseAccount
            return handleCloseAccount(data, accounts);
        default:
            throw new Error(`Token Program: Unknown instruction discriminator ${discriminator}`);
    }
}

function handleInitializeMint2(data, accounts) {
    const decimals = data[1];
    const mintAuthority = new PublicKey(data.slice(2, 34)).toBase58();
    const hasFreezeAuth = data[34];
    const freezeAuthority = hasFreezeAuth ? new PublicKey(data.slice(35, 67)).toBase58() : PublicKey.default.toBase58();

    const [mint] = accounts;
    let mintAccount = store.getAccount(mint.pubkey);
    
    if (mintAccount && mintAccount.data.length >= 46 && mintAccount.data[45] === 1) {
        throw new Error('InitializeMint: Already initialized');
    }

    const mintData = Buffer.alloc(82);
    mintData.writeUInt32LE(1, 0); // mintAuthorityOption
    mintData.set(new PublicKey(mintAuthority).toBuffer(), 4);
    mintData.writeBigUInt64LE(0n, 36); // supply
    mintData[44] = decimals;
    mintData[45] = 1; // isInitialized
    mintData.writeUInt32LE(hasFreezeAuth ? 1 : 0, 46); // freezeAuthorityOption
    mintData.set(new PublicKey(freezeAuthority).toBuffer(), 50);

    store.saveAccount(mint.pubkey, {
        lamports: mintAccount ? mintAccount.lamports : 0,
        data: mintData,
        owner: TOKEN_PROGRAM_ID,
        executable: false
    });
}

function handleInitializeAccount3(data, accounts) {
    const owner = new PublicKey(data.slice(1, 33)).toBase58();
    const [tokenAccount, mint] = accounts;

    const tokenAcc = store.getAccount(tokenAccount.pubkey);
    if (tokenAcc && tokenAcc.data.length > 0 && tokenAcc.data[108] === 1) {
        throw new Error('InitializeAccount3: Already initialized');
    }

    const accountData = Buffer.alloc(165);
    accountData.set(new PublicKey(mint.pubkey).toBuffer(), 0);
    accountData.set(new PublicKey(owner).toBuffer(), 32);
    accountData.writeBigUInt64LE(0n, 64); // amount
    accountData[108] = 1; // state: initialized

    store.saveAccount(tokenAccount.pubkey, {
        lamports: tokenAcc ? tokenAcc.lamports : 0,
        data: accountData,
        owner: TOKEN_PROGRAM_ID,
        executable: false
    });
}

function handleMintTo(data, accounts) {
    const amount = data.readBigUInt64LE(1);
    const [mint, destination, authority] = accounts;

    if (!authority.isSigner) throw new Error('MintTo: Authority must be signer');

    const mintAcc = store.getAccount(mint.pubkey);
    const destAcc = store.getAccount(destination.pubkey);

    if (!mintAcc || mintAcc.owner !== TOKEN_PROGRAM_ID) throw new Error('MintTo: Invalid mint');
    if (!destAcc || destAcc.owner !== TOKEN_PROGRAM_ID) throw new Error('MintTo: Invalid destination');

    const mintAuth = new PublicKey(mintAcc.data.slice(4, 36)).toBase58();
    if (authority.pubkey !== mintAuth) throw new Error('MintTo: Invalid mint authority');

    // Update supply
    let supply = mintAcc.data.readBigUInt64LE(36);
    supply += amount;
    mintAcc.data.writeBigUInt64LE(supply, 36);
    store.saveAccount(mint.pubkey, mintAcc);

    // Update destination balance
    let destAmount = destAcc.data.readBigUInt64LE(64);
    destAmount += amount;
    destAcc.data.writeBigUInt64LE(destAmount, 64);
    store.saveAccount(destination.pubkey, destAcc);
}

function handleTransfer(data, accounts) {
    const amount = data.readBigUInt64LE(1);
    const [source, destination, owner] = accounts;

    if (!owner.isSigner) throw new Error('Transfer: Owner must be signer');

    const srcAcc = store.getAccount(source.pubkey);
    const destAcc = store.getAccount(destination.pubkey);

    if (!srcAcc || srcAcc.owner !== TOKEN_PROGRAM_ID) throw new Error('Transfer: Invalid source');
    if (!destAcc || destAcc.owner !== TOKEN_PROGRAM_ID) throw new Error('Transfer: Invalid destination');

    const srcOwner = new PublicKey(srcAcc.data.slice(32, 64)).toBase58();
    if (owner.pubkey !== srcOwner) throw new Error('Transfer: Invalid owner');

    let srcAmount = srcAcc.data.readBigUInt64LE(64);
    if (srcAmount < amount) throw new Error('Transfer: Insufficient funds');

    srcAmount -= amount;
    let destAmount = destAcc.data.readBigUInt64LE(64);
    destAmount += amount;

    srcAcc.data.writeBigUInt64LE(srcAmount, 64);
    destAcc.data.writeBigUInt64LE(destAmount, 64);

    store.saveAccount(source.pubkey, srcAcc);
    store.saveAccount(destination.pubkey, destAcc);
}

function handleTransferChecked(data, accounts) {
    const amount = data.readBigUInt64LE(1);
    const decimals = data[9];
    const [source, mint, destination, owner] = accounts;

    const mintAcc = store.getAccount(mint.pubkey);
    if (!mintAcc || mintAcc.data[44] !== decimals) {
        throw new Error('TransferChecked: Decimals mismatch');
    }

    return handleTransfer(data, [source, destination, owner]);
}

function handleBurn(data, accounts) {
    const amount = data.readBigUInt64LE(1);
    const [tokenAccount, mint, owner] = accounts;

    if (!owner.isSigner) throw new Error('Burn: Owner must be signer');

    const acc = store.getAccount(tokenAccount.pubkey);
    const mintAcc = store.getAccount(mint.pubkey);

    const accOwner = new PublicKey(acc.data.slice(32, 64)).toBase58();
    if (owner.pubkey !== accOwner) throw new Error('Burn: Invalid owner');

    let accAmount = acc.data.readBigUInt64LE(64);
    if (accAmount < amount) throw new Error('Burn: Insufficient funds');

    accAmount -= amount;
    let supply = mintAcc.data.readBigUInt64LE(36);
    supply -= amount;

    acc.data.writeBigUInt64LE(accAmount, 64);
    mintAcc.data.writeBigUInt64LE(supply, 36);

    store.saveAccount(tokenAccount.pubkey, acc);
    store.saveAccount(mint.pubkey, mintAcc);
}

function handleCloseAccount(data, accounts) {
    const [account, destination, owner] = accounts;
    if (!owner.isSigner) throw new Error('CloseAccount: Owner must be signer');

    const acc = store.getAccount(account.pubkey);
    const destAcc = store.getAccount(destination.pubkey);

    const accOwner = new PublicKey(acc.data.slice(32, 64)).toBase58();
    if (owner.pubkey !== accOwner) throw new Error('CloseAccount: Invalid owner');

    const amount = acc.data.readBigUInt64LE(64);
    if (amount > 0n) throw new Error('CloseAccount: Account not empty');

    const lamports = acc.lamports;
    destAcc.lamports += lamports;

    store.saveAccount(destination.pubkey, destAcc);
    store.deleteAccount(account.pubkey);
}
