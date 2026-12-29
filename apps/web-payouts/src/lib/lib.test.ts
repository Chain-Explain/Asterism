import { expect, test } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import { toHex } from "@asterism/sdk";
import { formatAmount, parseAmount } from "./format";
import {
  buildTree,
  certificateHash,
  certificateLink,
  entitlementLeaf,
  leafHash,
  parseCertificate,
  type Certificate,
} from "./certificate";
import { parseClassList } from "./class-list";
import { config } from "./config";
import { explainContractError } from "./errors";
import { TransactionFailed, retryFailed } from "./retry";

const alice = StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(1));
const bob = StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(2));
const PAYOUTS = "CC5MSMHNNK2ML2AI53JL4AETRFQKKQSRVANEK4SZXM7PX4ZNDX7OUF4V";

const certificate: Certificate = {
  v: 1,
  payouts: PAYOUTS,
  program: "7",
  batch: "3",
  recipient: alice,
  period: 2,
  amount: "123456789",
  holder: { name: "Zainab Bello-Ọlá", course: "Rust basics", salt: "00ff" },
  proof: ["ab".repeat(32)],
};

test("leaf bytes match what the deployed contract returns", () => {
  // Output of `entitlement_leaf` on the testnet contract for these arguments.
  const expected =
    "0000001100000001000000060000000f00000006616d6f756e7400000000000a000000000000000000000000075bcd15" +
    "0000000f0000001063657274696669636174655f686173680000000d00000020" +
    "ab".repeat(32) +
    "0000000f000000077061796f757473000000001200000001bac930ed6ab4c5e808eed2be00938960a54251a81a457259bb3efbf32d1dfeea" +
    "0000000f00000006706572696f64000000000003000000020000000f0000000a70726f6772616d5f69640000000000050000000000000007" +
    "0000000f00000009726563697069656e74000000000000120000000000000000764328be248a415831041f8e3af21c2d7732de2c1ac3d8fec20400ac0aba09e4";
  const leaf = entitlementLeaf(
    {
      payouts: PAYOUTS,
      program: "7",
      recipient: "GB3EGKF6ESFECWBRAQPY4OXSDQWXOMW6FQNMHWH6YICABLAKXIE6JV6G",
      period: 2,
      amount: "123456789",
    },
    "ab".repeat(32),
  );
  expect(toHex(leaf)).toBe(expected);
});

test("every proof leads to the root, for full and uneven trees", async () => {
  const { createHash } = await import("node:crypto");
  const node = (a: string, b: string) =>
    createHash("sha256")
      .update(Buffer.from("01" + (a < b ? a + b : b + a), "hex"))
      .digest("hex");
  for (const size of [1, 2, 3, 5, 8, 13]) {
    const leaves = await Promise.all(
      Array.from({ length: size }, (_, i) => leafHash(new Uint8Array([i]))),
    );
    const { root, proofs } = await buildTree(leaves);
    leaves.forEach((leaf, i) => expect(proofs[i]!.reduce(node, leaf)).toBe(root));
  }
  await expect(buildTree([])).rejects.toThrow();
});

test("a certificate survives its link, including non-Latin names", () => {
  const link = certificateLink("https://example.org", certificate);
  expect(link.startsWith("https://example.org/claim#")).toBe(true);
  expect(parseCertificate(link)).toEqual(certificate);
});

test("damaged certificate links are rejected", () => {
  const broken: unknown[] = [
    { ...certificate, v: 2 },
    { ...certificate, recipient: "GABC" },
    { ...certificate, amount: "-5" },
    { ...certificate, proof: ["zz"] },
    { ...certificate, proof: new Array(33).fill("ab".repeat(32)) },
    { ...certificate, holder: undefined },
    null,
  ];
  for (const c of broken) {
    expect(() => parseCertificate(certificateLink("", c as Certificate))).toThrow(/damaged/);
  }
  expect(() => parseCertificate("hello")).toThrow(/damaged/);
});

test("the certificate hash covers the name, course and salt", async () => {
  const base = await certificateHash(certificate.holder);
  for (const change of [{ name: "X" }, { course: "X" }, { salt: "X" }]) {
    expect(await certificateHash({ ...certificate.holder, ...change })).not.toBe(base);
  }
});

test("amounts convert without rounding", () => {
  expect(parseAmount("12.5")).toBe(125_000_000n);
  expect(parseAmount("0.0000001")).toBe(1n);
  expect(formatAmount(125_000_000n)).toBe("12.50");
  expect(formatAmount(1n)).toBe("0.0000001");
  expect(formatAmount(12_345_000_000_0n)).toBe("12,345.00");
  for (const bad of ["", "0", "-1", "1e3", "1.23456789", "1,000", "abc"]) {
    expect(() => parseAmount(bad)).toThrow();
  }
});

test("class lists report the line that is wrong", () => {
  const list = parseClassList(`Amina Yusuf, ${alice}, 10\n\nBello, Jr., ${bob}, 12.5\n`);
  expect(list).toEqual([
    { name: "Amina Yusuf", address: alice, amount: 100_000_000n },
    { name: "Bello, Jr.", address: bob, amount: 125_000_000n },
  ]);
  expect(() => parseClassList(`A, ${alice}, 1\nB, GABC, 1`)).toThrow(/^Line 2: .*address/);
  expect(() => parseClassList(`A, ${alice}, 1\nB, ${alice}, 1`)).toThrow(/^Line 2: .*already/);
  expect(() => parseClassList(`A, ${alice}, zero`)).toThrow(/^Line 1: /);
  expect(() => parseClassList("  \n")).toThrow(/at least one/);
});

test("contract errors become sentences", () => {
  const raw = (n: number) => `HostError: Error(Contract, #${n})\nEvent log: Error(Contract, #99)`;
  expect(explainContractError(config.payoutsId, raw(8))).toMatch(/already been paid/);
  expect(explainContractError(config.registryId, raw(8))).toMatch(/not in that batch/);
  expect(explainContractError(config.payoutsId, "boom")).toMatch(/boom/);
});

test("a transaction rejected on chain is prepared again, other errors are not", async () => {
  const failing = (error: Error, times: number) => {
    let calls = 0;
    const attempt = async () => {
      if (++calls <= times) throw error;
      return calls;
    };
    return { attempt, calls: () => calls };
  };

  expect(await retryFailed(failing(new TransactionFailed("clash"), 2).attempt, 3, 0)).toBe(3);

  const always = failing(new TransactionFailed("clash"), 99);
  await expect(retryFailed(always.attempt, 3, 0)).rejects.toThrow("clash");
  expect(always.calls()).toBe(3);

  const refused = failing(new Error("already paid"), 99);
  await expect(retryFailed(refused.attempt, 3, 0)).rejects.toThrow("already paid");
  expect(refused.calls()).toBe(1);
});
