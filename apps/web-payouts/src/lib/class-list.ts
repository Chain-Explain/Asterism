import { parseAmount } from "./format";
import { isAddress } from "./certificate";

export interface Student {
  name: string;
  address: string;
  amount: bigint;
}

export const MAX_CLASS_SIZE = 1_000;

/** Parses one student per line: `name, address, amount`. Errors name the line. */
export function parseClassList(text: string): Student[] {
  const students: Student[] = [];
  const seen = new Set<string>();
  text.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    const fail = (why: string) => new Error(`Line ${index + 1}: ${why}`);
    const parts = line.split(",").map((p) => p.trim());
    if (parts.length < 3) throw fail("write it as name, address, amount.");
    const amountText = parts.pop()!;
    const address = parts.pop()!;
    const name = parts.join(", ");
    if (!name) throw fail("the name is missing.");
    if (!isAddress(address)) throw fail("the address is not a valid Stellar address.");
    if (seen.has(address)) throw fail("this address is already in the list.");
    seen.add(address);
    let amount: bigint;
    try {
      amount = parseAmount(amountText);
    } catch (e) {
      throw fail(e instanceof Error ? e.message : String(e));
    }
    students.push({ name, address, amount });
  });
  if (students.length === 0) throw new Error("Add at least one student.");
  if (students.length > MAX_CLASS_SIZE) {
    throw new Error(`One batch can hold up to ${MAX_CLASS_SIZE} students here.`);
  }
  return students;
}
