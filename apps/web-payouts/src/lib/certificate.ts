import { canonicalize, fromHex, sha256Hex, toHex } from "@asterism/sdk";
import { StrKey, nativeToScVal } from "@stellar/stellar-sdk";

/** The private part of a certificate. Only its hash goes on chain. */
export interface Holder {
  name: string;
  course: string;
  /** Random, so nobody can guess the name from the on-chain hash. */
  salt: string;
}

/** What one certificate entitles its holder to, as the payouts contract defines it. */
export interface Entitlement {
  payouts: string;
  program: string;
  recipient: string;
  period: number;
  /** Smallest token unit, as a decimal string so it survives JSON. */
  amount: string;
}

/** Everything a holder needs to claim. This is what a certificate link carries. */
export interface Certificate extends Entitlement {
  v: 1;
  batch: string;
  holder: Holder;
  proof: string[];
}

export const isAddress = (s: string) =>
  StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s);

export function certificateHash(holder: Holder): Promise<string> {
  const { name, course, salt } = holder;
  return sha256Hex(canonicalize({ name, course, salt }));
}

/** The leaf bytes `payouts.entitlement_leaf` returns: the XDR of the contract's struct. */
export function entitlementLeaf(e: Entitlement, certificateHashHex: string): Uint8Array {
  const field = <T extends string>(type: T): ["symbol", T] => ["symbol", type];
  const value = nativeToScVal(
    {
      amount: BigInt(e.amount),
      certificate_hash: fromHex(certificateHashHex),
      payouts: e.payouts,
      period: e.period,
      program_id: BigInt(e.program),
      recipient: e.recipient,
    },
    {
      type: {
        amount: field("i128"),
        certificate_hash: field("bytes"),
        payouts: field("address"),
        period: field("u32"),
        program_id: field("u64"),
        recipient: field("address"),
      },
    },
  );
  return fromHex(value.toXDR("hex"));
}

const tagged = (tag: number, ...parts: string[]) =>
  sha256Hex(new Uint8Array([tag, ...parts.flatMap((p) => Array.from(fromHex(p)))]));

/** Leaf hash as the registry computes it. */
export const leafHash = (leaf: Uint8Array) => tagged(0, toHex(leaf));

/**
 * Merkle root and one proof per leaf, with the registry's rules: the smaller
 * hash goes first, and an unpaired node is carried up unchanged.
 */
export async function buildTree(leaves: string[]): Promise<{ root: string; proofs: string[][] }> {
  if (leaves.length === 0) throw new Error("A batch needs at least one certificate.");
  const proofs: string[][] = leaves.map(() => []);
  let level = leaves;
  for (let depth = 0; level.length > 1; depth++) {
    const current = level;
    proofs.forEach((proof, i) => {
      const sibling = current[(i >> depth) ^ 1];
      if (sibling) proof.push(sibling);
    });
    const next: Promise<string>[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const a = current[i]!;
      const b = current[i + 1];
      next.push(b === undefined ? Promise.resolve(a) : tagged(1, ...(a < b ? [a, b] : [b, a])));
    }
    level = await Promise.all(next);
  }
  return { root: level[0]!, proofs };
}

/** The certificate goes in the URL fragment, which browsers never send to a server. */
export function certificateLink(origin: string, certificate: Certificate): string {
  const bytes = new TextEncoder().encode(JSON.stringify(certificate));
  const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  return `${origin}/claim#${base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** Reads a certificate from a link or its fragment. Throws if anything is malformed. */
export function parseCertificate(link: string): Certificate {
  const invalid = () =>
    new Error("This certificate link is incomplete or damaged. Ask your organiser to resend it.");
  let c: Certificate;
  try {
    const encoded = link.trim().split("#").pop()!.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
    c = JSON.parse(new TextDecoder().decode(bytes)) as Certificate;
  } catch {
    throw invalid();
  }
  const text = (v: unknown): v is string => typeof v === "string";
  const digits = (v: unknown) => text(v) && /^\d{1,38}$/.test(v);
  const hash = (v: unknown) => text(v) && /^[0-9a-f]{64}$/.test(v);
  const ok =
    c?.v === 1 &&
    text(c.payouts) &&
    StrKey.isValidContract(c.payouts) &&
    text(c.recipient) &&
    isAddress(c.recipient) &&
    digits(c.program) &&
    digits(c.batch) &&
    digits(c.amount) &&
    Number.isInteger(c.period) &&
    c.period >= 0 &&
    c.period <= 0xffffffff &&
    text(c.holder?.name) &&
    text(c.holder.course) &&
    text(c.holder.salt) &&
    Array.isArray(c.proof) &&
    c.proof.length <= 32 &&
    c.proof.every(hash);
  if (!ok) throw invalid();
  return c;
}
