import { fromHex, sha256Hex } from "@asterism/sdk";
import { nativeToScVal } from "@stellar/stellar-sdk";
import {
  buildTree,
  certificateHash,
  entitlementLeaf,
  leafHash,
  type Certificate,
  type Entitlement,
} from "./certificate";
import type { Student } from "./class-list";
import { USDC, config } from "./config";
import type { Signer } from "./signer";
import { invoke, read, type Sent } from "./stellar";

const address = (v: string) => nativeToScVal(v, { type: "address" });
const u64 = (v: bigint | string | number) => nativeToScVal(BigInt(v), { type: "u64" });
const u32 = (v: number) => nativeToScVal(v, { type: "u32" });
const i128 = (v: bigint | string) => nativeToScVal(BigInt(v), { type: "i128" });
const bytes = (hex: string) => nativeToScVal(fromHex(hex), { type: "bytes" });
const proofArg = (proof: string[]) => nativeToScVal(proof.map(fromHex));
const none = nativeToScVal(null);

export interface Program {
  sponsor: string;
  issuer: string;
  schema_id: bigint;
  token: string;
  balance: bigint;
  deadline: bigint;
}

export const getProgram = (id: string) => read<Program>(config.payoutsId, "get_program", [u64(id)]);

export const hasEnded = (program: Program) =>
  BigInt(Math.floor(Date.now() / 1000)) >= program.deadline;

/** Registers the certificate type for a new programme and opens it. Two signatures. */
export async function openProgram(
  signer: Signer,
  issuer: string,
  deadline: number,
): Promise<string> {
  const fields = await sha256Hex("asterism-payout-certificate/1:name,course,salt");
  const schema = await invoke<bigint>(signer, config.registryId, "register_schema", [
    address(signer.address),
    nativeToScVal("payout-certificate", { type: "string" }),
    u32(1),
    bytes(fields),
    nativeToScVal(true),
  ]);
  const program = await invoke<bigint>(signer, config.payoutsId, "create_program", [
    address(signer.address),
    address(issuer),
    u64(schema.value),
    address(USDC.contract),
    u64(deadline),
  ]);
  return String(program.value);
}

export const fundProgram = (signer: Signer, id: string, amount: bigint) =>
  invoke<bigint>(signer, config.payoutsId, "fund", [
    address(signer.address),
    u64(id),
    i128(amount),
  ]);

export const refundProgram = (signer: Signer, id: string) =>
  invoke<bigint>(signer, config.payoutsId, "refund", [u64(id)]);

/** Certifies a whole class with one transaction and returns one certificate per student. */
export async function certifyClass(
  signer: Signer,
  programId: string,
  program: Program,
  course: string,
  period: number,
  students: Student[],
): Promise<Sent<Certificate[]>> {
  const drafts = students.map((s) => ({
    v: 1 as const,
    payouts: config.payoutsId,
    program: programId,
    recipient: s.address,
    period,
    amount: s.amount.toString(),
    holder: {
      name: s.name,
      course,
      salt: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    },
  }));
  const leaves = await Promise.all(drafts.map(leafHashOf));
  const { root, proofs } = await buildTree(leaves);
  const { value: batch, hash } = await invoke<bigint>(signer, config.registryId, "issue_batch", [
    address(signer.address),
    u64(program.schema_id),
    bytes(root),
    none,
  ]);
  const value = drafts.map((d, i) => ({ ...d, batch: String(batch), proof: proofs[i]! }));
  return { value, hash };
}

async function leafOf(c: Entitlement & Pick<Certificate, "holder">): Promise<Uint8Array> {
  return entitlementLeaf(c, await certificateHash(c.holder));
}

export async function leafHashOf(c: Entitlement & Pick<Certificate, "holder">): Promise<string> {
  return leafHash(await leafOf(c));
}

/** Revokes one certificate. The rest of its batch stays valid. */
export async function revokeCertificate(signer: Signer, c: Certificate) {
  return invoke<void>(signer, config.registryId, "revoke_leaf", [
    address(signer.address),
    u64(c.batch),
    bytes(await leafHashOf(c)),
    proofArg(c.proof),
  ]);
}

/** Claims the stipend. The contract, not this page, decides whether it is owed. */
export async function claim(signer: Signer, c: Certificate) {
  return invoke<void>(signer, config.payoutsId, "claim", [
    address(signer.address),
    u64(c.program),
    u64(c.batch),
    u32(c.period),
    i128(c.amount),
    bytes(await certificateHash(c.holder)),
    proofArg(c.proof),
  ]);
}

export type Status = "ready" | "paid" | "revoked" | "ended" | "unfunded" | "invalid";

/** The certificate's state, read from the chain. */
export async function statusOf(c: Certificate): Promise<{ status: Status; program: Program }> {
  if (c.payouts !== config.payoutsId) {
    throw new Error("This certificate is for a different payouts contract.");
  }
  const [program, batch, paid, valid] = await Promise.all([
    getProgram(c.program),
    read<{ issuer: string; schema_id: bigint }>(config.registryId, "get", [u64(c.batch)]),
    read<bigint | null | undefined>(config.payoutsId, "claimed_amount", [
      u64(c.program),
      address(c.recipient),
      u32(c.period),
    ]),
    leafOf(c)
      .then((leaf) =>
        read<boolean>(config.registryId, "verify_inclusion", [
          u64(c.batch),
          nativeToScVal(leaf, { type: "bytes" }),
          proofArg(c.proof),
        ]),
      )
      .catch((e: unknown) => {
        // "Not in that batch" is an answer; anything else is a failed read.
        if (e instanceof Error && e.message.includes("not in that batch")) return null;
        throw e;
      }),
  ]);
  const genuine =
    valid !== null && batch.issuer === program.issuer && batch.schema_id === program.schema_id;
  let status: Status = "ready";
  if (!genuine) status = "invalid";
  else if (paid !== null && paid !== undefined) status = "paid";
  else if (!valid) status = "revoked";
  else if (hasEnded(program)) status = "ended";
  else if (program.balance < BigInt(c.amount)) status = "unfunded";
  return { status, program };
}
