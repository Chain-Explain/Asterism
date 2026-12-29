import { config } from "./config";

const PAYOUTS: Record<number, string> = {
  1: "That programme does not exist.",
  2: "The certificate type does not exist in the registry.",
  3: "This certificate type cannot be revoked, so it cannot be used for payouts.",
  4: "The deadline must be in the future and at most two years away.",
  5: "The amount must be more than zero.",
  6: "This programme has ended.",
  7: "The deadline has not passed yet, so the money cannot be returned.",
  8: "This certificate has already been paid.",
  9: "The programme does not have enough money left. Ask the organiser to add funds.",
  10: "The certificate batch does not exist.",
  11: "This certificate was not issued by the programme's issuer.",
  12: "This certificate does not belong to this account, or it was changed.",
  13: "This certificate was revoked or has expired.",
  14: "There is no money left to return.",
  15: "The payment could not be delivered. The account may need more XLM to hold USDC.",
  16: "The certificate registry did not respond as expected.",
};

const REGISTRY: Record<number, string> = {
  2: "The certificate batch does not exist.",
  5: "This certificate type cannot be revoked.",
  6: "This certificate is already revoked.",
  7: "Only the account that issued this certificate can revoke it.",
  8: "This certificate is not in that batch.",
};

/** Turns a failed contract call into a sentence. The outermost error comes first in the text. */
export function explainContractError(contractId: string, raw: string): string {
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(raw)?.[1]);
  const known =
    contractId === config.payoutsId
      ? PAYOUTS[code]
      : contractId === config.registryId
        ? REGISTRY[code]
        : undefined;
  return known ?? `The contract refused the request: ${raw.split("\n")[0]}`;
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
