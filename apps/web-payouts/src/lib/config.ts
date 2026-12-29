import deployment from "../../../../deployments/testnet.json";

/** Public configuration. The defaults are the deployed testnet contracts. */
export const config = {
  registryId: process.env.NEXT_PUBLIC_REGISTRY_CONTRACT_ID ?? deployment.registry,
  payoutsId: process.env.NEXT_PUBLIC_PAYOUTS_CONTRACT_ID ?? deployment.payouts,
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
} as const;

/** The only network this app talks to. Mainnet is not supported. */
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

/** Circle's test USDC. */
export const USDC = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
} as const;

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
