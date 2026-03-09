import { PublicKey } from '@solana/web3.js';
import crypto from 'crypto';
import bs58 from 'bs58';

class Store {
    constructor() {
        this.accounts = new Map();
        this.blockhashes = new Map();
        this.signatures = new Map();
        this.slot = 0;
        this.blockHeight = 0;
        
        // Blockhash validity (approx 150 slots in real Solana, we can just track them)
        this.latestBlockhash = this.generateBlockhash();
        this.blockhashes.set(this.latestBlockhash, this.slot);
    }

    generateBlockhash() {
        return bs58.encode(crypto.randomBytes(32));
    }

    advanceSlot() {
        this.slot++;
        this.blockHeight++;
        this.latestBlockhash = this.generateBlockhash();
        this.blockhashes.set(this.latestBlockhash, this.slot);
    }

    getAccount(pubkey) {
        if (typeof pubkey !== 'string') {
            pubkey = pubkey.toBase58();
        }
        return this.accounts.get(pubkey) || null;
    }

    saveAccount(pubkey, accountData) {
        if (typeof pubkey !== 'string') {
            pubkey = pubkey.toBase58();
        }
        this.accounts.set(pubkey, {
            ...accountData,
            pubkey
        });
    }

    deleteAccount(pubkey) {
        if (typeof pubkey !== 'string') {
            pubkey = pubkey.toBase58();
        }
        this.accounts.delete(pubkey);
    }

    isValidBlockhash(blockhash) {
        return this.blockhashes.has(blockhash);
    }

    recordSignature(signature, err = null) {
        this.signatures.set(signature, {
            slot: this.slot,
            confirmations: 1, // At least one for "confirmed"
            err: err,
            confirmationStatus: "finalized" // "finalized" is usually what tests wait for
        });
    }

    getSignatureStatus(signature) {
        return this.signatures.get(signature) || null;
    }
}

export const store = new Store();
