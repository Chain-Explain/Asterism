"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { formatAmount, shortAddress } from "../lib/format";
import { messageOf } from "../lib/errors";
import {
  connectFreighter,
  createTestAccount,
  findTestAccount,
  fundWithTestXlm,
  type Signer,
} from "../lib/signer";
import { balancesOf, buyTestUsdc, type Balances } from "../lib/stellar";
import { loadOrganiser, saveOrganiser } from "../lib/store";

interface WalletState {
  signer: Signer | null;
  balances: Balances | null;
  setSigner(signer: Signer | null): void;
  refresh(): Promise<void>;
}

const WalletContext = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [signer, setSignerState] = useState<Signer | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);

  const refresh = useCallback(async () => {
    if (signer) setBalances(await balancesOf(signer.address));
  }, [signer]);

  const setSigner = useCallback((next: Signer | null) => {
    setBalances(null);
    setSignerState(next);
  }, []);

  useEffect(() => {
    let current = true;
    if (signer) {
      balancesOf(signer.address)
        .then((b) => current && setBalances(b))
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [signer]);

  const value = useMemo(
    () => ({ signer, balances, setSigner, refresh }),
    [signer, balances, setSigner, refresh],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const state = useContext(WalletContext);
  if (!state) throw new Error("useWallet needs a WalletProvider");
  return state;
}

/** Connect, or show the connected account and what it still needs. */
export function WalletPanel({ organiser = false }: { organiser?: boolean }) {
  const { signer, balances, setSigner, refresh } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Signer | null>(null);

  // Lets an organiser return to their test account after a reload.
  useEffect(() => {
    if (organiser) setSaved(findTestAccount(loadOrganiser()));
  }, [organiser]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="wallet" aria-label="Your account">
      {signer ? (
        <>
          <p>
            <strong>{signer.kind === "test" ? "Test account" : "Freighter"}</strong>{" "}
            <code title={signer.address}>{shortAddress(signer.address)}</code>
            {balances?.exists && (
              <span className="muted"> · {formatAmount(balances.usdc)} USDC</span>
            )}
          </p>
          <div className="actions">
            {balances && !balances.exists && (
              <button
                disabled={busy !== null}
                onClick={() =>
                  void run("Adding test XLM…", async () => {
                    await fundWithTestXlm(signer.address);
                    await refresh();
                  })
                }
              >
                Add free test XLM
              </button>
            )}
            {organiser && balances?.exists && (
              <button
                className="quiet"
                disabled={busy !== null}
                onClick={() =>
                  void run("Getting test USDC…", async () => {
                    await buyTestUsdc(signer, "50");
                    await refresh();
                  })
                }
              >
                Get 50 test USDC
              </button>
            )}
            <button className="quiet" disabled={busy !== null} onClick={() => setSigner(null)}>
              Disconnect
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Connect the account you want to use.</p>
          <div className="actions">
            <button
              disabled={busy !== null}
              onClick={() =>
                void run("Waiting for Freighter…", async () => setSigner(await connectFreighter()))
              }
            >
              Connect Freighter
            </button>
            {organiser && (
              <button
                className="quiet"
                disabled={busy !== null}
                onClick={() =>
                  void run("Creating a test account…", async () => {
                    const account = saved ?? (await createTestAccount());
                    saveOrganiser(account.address);
                    setSaved(account);
                    setSigner(account);
                  })
                }
              >
                {saved ? "Continue with your test account" : "Use a test account"}
              </button>
            )}
          </div>
        </>
      )}
      <p className="status" role="status">
        {busy}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
