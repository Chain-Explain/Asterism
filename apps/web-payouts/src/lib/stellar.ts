import {
  Account,
  Asset,
  BASE_FEE,
  Contract,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { TESTNET_PASSPHRASE, USDC, config } from "./config";
import { explainContractError } from "./errors";
import { TransactionFailed, retryFailed } from "./retry";
import type { Signer } from "./signer";

const server = () => new rpc.Server(config.rpcUrl);

/** Reads never need a real account; simulation accepts any source. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

function build(source: Account, operations: xdr.Operation[]): Transaction {
  const builder = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  });
  operations.forEach((op) => builder.addOperation(op));
  return builder.setTimeout(120).build();
}

/** Calls a contract function without sending a transaction. */
export async function read<T>(contractId: string, method: string, args: xdr.ScVal[]): Promise<T> {
  const call = new Contract(contractId).call(method, ...args);
  const result = await server().simulateTransaction(build(new Account(NOBODY, "0"), [call]));
  if (rpc.Api.isSimulationError(result)) {
    throw new Error(explainContractError(contractId, result.error));
  }
  if (!result.result) throw new Error("The network returned no result.");
  return scValToNative(result.result.retval) as T;
}

export interface Sent<T> {
  value: T;
  hash: string;
}

async function submit<T>(signer: Signer, prepared: Transaction): Promise<Sent<T>> {
  const signed = await signer.sign(prepared.toXDR());
  const sent = await server().sendTransaction(
    TransactionBuilder.fromXDR(signed, TESTNET_PASSPHRASE),
  );
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new Error("The network did not accept the transaction. Try again.");
  }
  const result = await server().pollTransaction(sent.hash, { attempts: 40 });
  if (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    throw new Error(
      `The network has not confirmed transaction ${sent.hash} yet. Check it before trying again.`,
    );
  }
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new TransactionFailed(`Transaction ${sent.hash} failed. Nothing was changed.`);
  }
  const value = result.returnValue ? (scValToNative(result.returnValue) as T) : (undefined as T);
  return { value, hash: sent.hash };
}

async function accountOf(address: string): Promise<Account> {
  try {
    return await server().getAccount(address);
  } catch (e) {
    if (e instanceof Error && /not found/i.test(e.message)) {
      throw new Error("This account is new. Add free test XLM first.");
    }
    throw e;
  }
}

/** Simulates, signs and sends a contract call, then waits for the result. A retry asks to sign again. */
export async function invoke<T>(
  signer: Signer,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<Sent<T>> {
  const call = new Contract(contractId).call(method, ...args);
  return retryFailed(async () => {
    const transaction = build(await accountOf(signer.address), [call]);
    const simulated = await server().simulateTransaction(transaction);
    if (rpc.Api.isSimulationError(simulated)) {
      throw new Error(explainContractError(contractId, simulated.error));
    }
    return submit<T>(signer, rpc.assembleTransaction(transaction, simulated).build());
  });
}

/** Buys test USDC with test XLM on the testnet exchange, adding the trustline if needed. */
export async function buyTestUsdc(signer: Signer, amount: string): Promise<void> {
  const asset = new Asset(USDC.code, USDC.issuer);
  const operations = [
    Operation.changeTrust({ asset }),
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: "1000",
      destination: signer.address,
      destAsset: asset,
      destAmount: amount,
    }),
  ];
  const transaction = build(await accountOf(signer.address), operations);
  try {
    await submit(signer, transaction);
  } catch (e) {
    throw new Error(
      `${e instanceof Error ? e.message : String(e)} You can also get test USDC at faucet.circle.com.`,
    );
  }
}

export interface Balances {
  /** False if the account does not exist on testnet yet. */
  exists: boolean;
  usdc: bigint;
}

export async function balancesOf(address: string): Promise<Balances> {
  if (StrKey.isValidEd25519PublicKey(address)) {
    try {
      await server().getAccount(address);
    } catch (e) {
      if (e instanceof Error && /not found/i.test(e.message)) return { exists: false, usdc: 0n };
      throw e;
    }
  }
  const asset = new Asset(USDC.code, USDC.issuer);
  try {
    const { balanceEntry } = await server().getAssetBalance(address, asset, TESTNET_PASSPHRASE);
    return { exists: true, usdc: balanceEntry ? BigInt(balanceEntry.amount) : 0n };
  } catch {
    return { exists: true, usdc: 0n };
  }
}
