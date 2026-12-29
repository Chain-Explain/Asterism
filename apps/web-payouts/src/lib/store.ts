import type { Certificate } from "./certificate";

// The organiser's own records. The chain stores only a Merkle root, so losing
// these means losing the certificates; the page also offers them as a file.

const PROGRAM = "asterism-payouts:program";
const ORGANISER = "asterism-payouts:organiser";
const CERTIFICATES = "asterism-payouts:certificates";

export const loadProgramId = () => localStorage.getItem(PROGRAM) ?? "";
export const saveProgramId = (id: string) => localStorage.setItem(PROGRAM, id);

/** Address of the test account last used to organise. Its key is kept by signer.ts. */
export const loadOrganiser = () => localStorage.getItem(ORGANISER) ?? "";
export const saveOrganiser = (address: string) => localStorage.setItem(ORGANISER, address);

export function loadCertificates(): Certificate[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CERTIFICATES) ?? "[]");
    return Array.isArray(value) ? (value as Certificate[]) : [];
  } catch {
    return [];
  }
}

export const saveCertificates = (certificates: Certificate[]) =>
  localStorage.setItem(CERTIFICATES, JSON.stringify(certificates));
