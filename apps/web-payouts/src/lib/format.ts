/** Stellar assets have seven decimals; contracts work in the smallest unit. */
const DECIMALS = 7;
const UNIT = 10n ** BigInt(DECIMALS);

/** Parses a positive decimal such as "12.5" into the smallest unit. */
export function parseAmount(text: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match) throw new Error(`"${text.trim()}" is not an amount. Use a number like 25 or 12.50.`);
  const value = BigInt(match[1]!) * UNIT + BigInt((match[2] ?? "").padEnd(DECIMALS, "0"));
  if (value === 0n) throw new Error("The amount must be more than zero.");
  return value;
}

/** Formats the smallest unit for display, with at least two decimals. */
export function formatAmount(value: bigint): string {
  const fraction = (value % UNIT).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return `${(value / UNIT).toLocaleString("en-US")}.${fraction.padEnd(2, "0")}`;
}

/** An address short enough to read, with both ends kept. */
export const shortAddress = (a: string) => `${a.slice(0, 5)}…${a.slice(-5)}`;
