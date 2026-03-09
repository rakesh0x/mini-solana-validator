import { store } from './store.js';
import { processTransaction } from './processor.js';
import { TOKEN_PROGRAM_ID } from './token-program.js';
import { SYSTEM_PROGRAM_ID } from './system-program.js';
import bs58 from 'bs58';
import crypto from 'node:crypto';

export async function handleRPC(body) {
    const { method, params, id } = body;
    console.log(`RPC Method: ${method}`);

    try {
        let result;
        switch (method) {
            case 'getVersion':
                result = { 'solana-core': '1.18.0', 'feature-set': 12345 };
                break;
            case 'getSlot':
                result = store.slot;
                break;
            case 'getBlockHeight':
                result = store.blockHeight;
                break;
            case 'getHealth':
                result = 'ok';
                break;
            case 'getLatestBlockhash':
                result = {
                    context: { slot: store.slot },
                    value: {
                        blockhash: store.latestBlockhash,
                        lastValidBlockHeight: store.blockHeight + 150
                    }
                };
                break;
            case 'getBalance':
                const balanceAcc = store.getAccount(params[0]);
                result = {
                    context: { slot: store.slot },
                    value: balanceAcc ? balanceAcc.lamports : 0
                };
                break;
            case 'getAccountInfo':
                const infoAcc = store.getAccount(params[0]);
                result = {
                    context: { slot: store.slot },
                    value: infoAcc ? {
                        data: [infoAcc.data.toString('base64'), 'base64'],
                        executable: infoAcc.executable,
                        lamports: infoAcc.lamports,
                        owner: infoAcc.owner,
                        rentEpoch: 0
                    } : null
                };
                break;
            case 'getMinimumBalanceForRentExemption':
                const dataSize = params[0];
                result = (dataSize + 128) * 2;
                break;
            case 'getTokenAccountBalance':
                const tokenAcc = store.getAccount(params[0]);
                if (!tokenAcc || tokenAcc.owner !== TOKEN_PROGRAM_ID) {
                    throw { code: -32602, message: 'Account does not exist or is not a token account' };
                }
                const amount = tokenAcc.data.readBigUInt64LE(64);
                // Simple logic for decimals (should really fetch from mint, but for simplicity/request)
                // We'll try to find the mint
                const mintPubkey = bs58.encode(tokenAcc.data.slice(0, 32));
                const mintAcc = store.getAccount(mintPubkey);
                const decimals = mintAcc ? mintAcc.data[44] : 0;
                
                result = {
                    context: { slot: store.slot },
                    value: {
                        amount: amount.toString(),
                        decimals: decimals,
                        uiAmount: Number(amount) / Math.pow(10, decimals)
                    }
                };
                break;
            case 'getTokenAccountsByOwner':
                const owner = params[0];
                const filter = params[1];
                const results = [];
                for (const [pubkey, acc] of store.accounts.entries()) {
                    if (acc.owner === TOKEN_PROGRAM_ID) {
                        const accOwner = bs58.encode(acc.data.slice(32, 64));
                        const accMint = bs58.encode(acc.data.slice(0, 32));
                        
                        if (accOwner === owner) {
                            if (filter.mint && filter.mint !== accMint) continue;
                            if (filter.programId && filter.programId !== TOKEN_PROGRAM_ID) continue;
                            
                            results.push({
                                pubkey: pubkey,
                                account: {
                                    data: [acc.data.toString('base64'), 'base64'],
                                    executable: acc.executable,
                                    lamports: acc.lamports,
                                    owner: acc.owner,
                                    rentEpoch: 0
                                }
                            });
                        }
                    }
                }
                result = { context: { slot: store.slot }, value: results };
                break;
            case 'requestAirdrop':
                const airdropPubkey = params[0];
                const airdropLamports = params[1];
                let airdropAcc = store.getAccount(airdropPubkey);
                if (!airdropAcc) {
                    airdropAcc = {
                        lamports: 0,
                        data: Buffer.alloc(0),
                        owner: SYSTEM_PROGRAM_ID,
                        executable: false
                    };
                }
                airdropAcc.lamports += airdropLamports;
                store.saveAccount(airdropPubkey, airdropAcc);
                
                // Signatures are 64 bytes
                const airdropSigBytes = crypto.randomBytes(64);
                const airdropSigBase58 = bs58.encode(airdropSigBytes);
                
                store.recordSignature(airdropSigBase58);
                // Advancing slot for airdrop as well to be consistent
                store.advanceSlot();
                result = airdropSigBase58;
                break;
            case 'sendTransaction':
                result = processTransaction(params[0]);
                break;
            case 'getSignatureStatuses':
                const signatures = params[0];
                const statuses = signatures.map(sig => {
                    return store.getSignatureStatus(sig);
                });
                result = { context: { slot: store.slot }, value: statuses };
                break;
            default:
                throw { code: -32601, message: 'Method not found' };
        }

        return { jsonrpc: '2.0', result, id };
    } catch (e) {
        return {
            jsonrpc: '2.0',
            error: e.code ? e : { code: -32003, message: e.message },
            id
        };
    }
}
