import {
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET_PASSPHRASE, config } from "./config";

/** Something that can sign for one account: the Freighter wallet or a throwaway test account. */
export interface Signer {
  kind: "freighter" | "test";
  address: string;
  sign(xdr: string): Promise<string>;
}

/** Connects to Freighter. Refuses any network but testnet. */
export async function connectFreighter(): Promise<Signer> {
  const connection = await isConnected();
  if (connection.error || !connection.isConnected) {
    throw new Error("Freighter was not found. Install it and reload, or use a test account.");
  }
  const access = await requestAccess();
  if (access.error) throw new Error(access.error.message ?? "Freighter did not give access.");
  await requireTestnet();
  const { address } = access;
  return {
    kind: "freighter",
    address,
    async sign(xdr) {
      await requireTestnet();
      const signed = await signTransaction(xdr, {
        networkPassphrase: TESTNET_PASSPHRASE,
        address,
      });
      if (signed.error) throw new Error(signed.error.message ?? "The request was not signed.");
      return signed.signedTxXdr;
    },
  };
}

async function requireTestnet() {
  const network = await getNetworkDetails();
  if (network.error || network.networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error("Switch Freighter to Test Net, then try again.");
  }
}

// Test accounts: keys made in this browser for testnet only, so that anyone can
// try the app without a wallet. They must never hold anything of value.

const KEY = "asterism-payouts:test-accounts";

function savedSecrets(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}

function signerFor(keypair: Keypair): Signer {
  return {
    kind: "test",
    address: keypair.publicKey(),
    async sign(xdr) {
      const transaction = TransactionBuilder.fromXDR(xdr, TESTNET_PASSPHRASE);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

/** The test account with this address, if this browser created it. */
export function findTestAccount(address: string): Signer | null {
  for (const secret of savedSecrets()) {
    const keypair = Keypair.fromSecret(secret);
    if (keypair.publicKey() === address) return signerFor(keypair);
  }
  return null;
}

/** Creates and funds a throwaway testnet account in this browser. */
export async function createTestAccount(): Promise<Signer> {
  const keypair = Keypair.random();
  await fundWithTestXlm(keypair.publicKey());
  localStorage.setItem(KEY, JSON.stringify([...savedSecrets(), keypair.secret()]));
  return signerFor(keypair);
}

/** Asks Friendbot, the testnet faucet, to create and fund an account. */
export async function fundWithTestXlm(address: string): Promise<void> {
  const response = await fetch(`${config.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  if (!response.ok) throw new Error("The testnet faucet is busy. Wait a moment and try again.");
}
