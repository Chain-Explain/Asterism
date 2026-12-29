"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseCertificate, type Certificate } from "../lib/certificate";
import { USDC, explorerTx } from "../lib/config";
import { messageOf } from "../lib/errors";
import { shortAddress } from "../lib/format";
import { claim, statusOf, type Status } from "../lib/payouts";
import { findTestAccount } from "../lib/signer";
import { CertificateCard } from "./CertificateCard";
import { WalletPanel, useWallet } from "./Wallet";

const EXPLANATION: Record<Exclude<Status, "ready">, string> = {
  paid: "This stipend has been paid. Each certificate pays once.",
  revoked: "The organiser revoked this certificate, so it no longer pays.",
  ended: "The deadline for claiming has passed.",
  unfunded: "This programme does not have enough money right now. Ask the organiser to add funds.",
  invalid:
    "This certificate does not match the organiser's records. It was changed or was never issued.",
};

export function ClaimView() {
  const { signer, setSigner, refresh } = useWallet();
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);

  // Only the most recently opened link may update the page.
  const latest = useRef(0);

  const open = useCallback(async (link: string) => {
    const request = ++latest.current;
    setError(null);
    setStatus(null);
    setReceipt(null);
    setCertificate(null);
    try {
      const parsed = parseCertificate(link);
      setBusy("Checking the certificate…");
      const found = await statusOf(parsed);
      if (request !== latest.current) return;
      if (found.program.token !== USDC.contract) {
        throw new Error("This programme does not pay in test USDC, so this page cannot show it.");
      }
      setCertificate(parsed);
      setStatus(found.status);
    } catch (e) {
      if (request === latest.current) setError(messageOf(e));
    } finally {
      if (request === latest.current) setBusy(null);
    }
  }, []);

  useEffect(() => {
    const load = () => {
      if (window.location.hash.length > 1) void open(window.location.hash);
    };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [open]);

  const testHolder = certificate ? findTestAccount(certificate.recipient) : null;
  const canConnect = status === "ready" || status === "paid" || status === "unfunded";
  const isHolder = signer !== null && signer.address === certificate?.recipient;

  async function submit() {
    if (!signer || !certificate) return;
    const request = latest.current;
    setBusy(
      signer.kind === "freighter"
        ? "Approve the claim in Freighter, then wait a few seconds…"
        : "Claiming on testnet…",
    );
    setError(null);
    try {
      const { hash } = await claim(signer, certificate);
      if (request !== latest.current) return;
      setReceipt(hash);
      setStatus("paid");
      await refresh().catch(() => undefined);
    } catch (e) {
      if (request === latest.current) setError(messageOf(e));
    } finally {
      if (request === latest.current) setBusy(null);
    }
  }

  return (
    <>
      <h1>Claim your stipend</h1>
      {certificate ? (
        <>
          <CertificateCard certificate={certificate} status={status} />
          {receipt ? (
            <p className="success" role="status">
              The stipend is in your account.{" "}
              <a href={explorerTx(receipt)} target="_blank" rel="noreferrer">
                See the payment
              </a>
            </p>
          ) : (
            status && status !== "ready" && <p role="status">{EXPLANATION[status]}</p>
          )}
          {canConnect && <WalletPanel />}
          {canConnect && !isHolder && testHolder && (
            <button className="quiet" onClick={() => setSigner(testHolder)}>
              Continue as this test student
            </button>
          )}
          {canConnect && signer && !isHolder && (
            <p className="error">
              This certificate belongs to {shortAddress(certificate.recipient)}. Switch to that
              account to claim it.
            </p>
          )}
          {status === "ready" && (
            <button disabled={!isHolder || busy !== null} onClick={() => void submit()}>
              Claim stipend
            </button>
          )}
          {status === "paid" && isHolder && (
            <button className="quiet" disabled={busy !== null} onClick={() => void submit()}>
              Try to claim again
            </button>
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open(pasted);
          }}
        >
          <label htmlFor="link">Certificate link from your organiser</label>
          <input
            id="link"
            type="text"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="https://…/claim#…"
          />
          <button disabled={!pasted.trim() || busy !== null}>Open certificate</button>
        </form>
      )}
      <p className="status" role="status">
        {busy}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
