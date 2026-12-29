"use client";

import { useCallback, useEffect, useState } from "react";
import { certificateLink, isAddress, type Certificate } from "../lib/certificate";
import { parseClassList } from "../lib/class-list";
import { config, explorerTx } from "../lib/config";
import { messageOf } from "../lib/errors";
import { formatAmount, parseAmount, shortAddress } from "../lib/format";
import {
  certifyClass,
  fundProgram,
  getProgram,
  hasEnded,
  openProgram,
  refundProgram,
  revokeCertificate,
  statusOf,
  type Program,
  type Status,
} from "../lib/payouts";
import { createTestAccount, type Signer } from "../lib/signer";
import { loadCertificates, loadProgramId, saveCertificates, saveProgramId } from "../lib/store";
import { WalletPanel, useWallet } from "./Wallet";

const STATUS_LABEL: Record<Status, string> = {
  ready: "Not claimed",
  paid: "Paid",
  revoked: "Revoked",
  ended: "Ended",
  unfunded: "Needs funds",
  invalid: "Not genuine",
};

const TEST_NAMES = ["Amina Yusuf", "Bello Musa", "Chidi Okafor", "Dayo Adeyemi", "Esther Audu"];

const keyOf = (c: Certificate) => `${c.batch}:${c.recipient}`;

export function OrganiseView() {
  const { signer, refresh } = useWallet();
  const [programId, setProgramId] = useState("");
  const [program, setProgram] = useState<Program | null>(null);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ text: string; hash?: string } | null>(null);

  const [issuer, setIssuer] = useState("");
  const [days, setDays] = useState("30");
  const [lookup, setLookup] = useState("");
  const [amount, setAmount] = useState("30");
  const [course, setCourse] = useState("");
  const [period, setPeriod] = useState("1");
  const [classText, setClassText] = useState("");

  const load = useCallback(async (id: string) => {
    const found = await getProgram(id);
    setProgram(found);
    setProgramId(id);
    saveProgramId(id);
    const mine = loadCertificates().filter(
      (c) => c.program === id && c.payouts === config.payoutsId,
    );
    setCertificates(mine);
    const next: Record<string, Status> = {};
    // A few at a time, to stay within the public RPC's limits.
    for (let i = 0; i < mine.length; i += 5) {
      await Promise.all(
        mine.slice(i, i + 5).map(async (c) => {
          next[keyOf(c)] = (await statusOf(c)).status;
        }),
      );
    }
    setStatuses(next);
  }, []);

  async function run(label: string, action: () => Promise<{ text: string; hash?: string } | void>) {
    setBusy(label);
    setError(null);
    setDone(null);
    try {
      const result = await action();
      if (result) setDone(result);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    const saved = loadProgramId();
    if (saved) load(saved).catch((e: unknown) => setError(messageOf(e)));
  }, [load]);

  /** Runs a transaction, then reloads balances and statuses. */
  const send = (
    label: string,
    action: (signer: Signer) => Promise<{ text: string; hash?: string; id?: string }>,
  ) =>
    run(label, async () => {
      if (!signer) throw new Error("Connect an account first.");
      const result = await action(signer);
      await Promise.all([load(result.id ?? programId), refresh()]).catch(() => undefined);
      return result;
    });

  const createProgram = () =>
    send("Opening the programme (two approvals)…", async (s) => {
      const length = Number(days);
      if (!Number.isInteger(length) || length < 1 || length > 730) {
        throw new Error("Choose between 1 and 730 days.");
      }
      const issuedBy = issuer.trim() || s.address;
      if (!isAddress(issuedBy)) throw new Error("The issuer is not a valid Stellar address.");
      const deadline = Math.floor(Date.now() / 1000) + length * 86_400;
      const id = await openProgram(s, issuedBy, deadline);
      saveProgramId(id);
      return { text: `Programme ${id} is open. Add money to it next.`, id };
    });

  const addFunds = () =>
    send("Adding funds…", async (s) => {
      const { hash } = await fundProgram(s, programId, parseAmount(amount));
      return { text: `Added ${amount} USDC.`, hash };
    });

  const certify = () =>
    send("Certifying the class…", async (s) => {
      if (!program) throw new Error("Open a programme first.");
      if (!course.trim()) throw new Error("Enter the course name.");
      const number = Number(period);
      if (!Number.isInteger(number) || number < 1 || number > 1200) {
        throw new Error("The payment number must be a whole number from 1.");
      }
      const students = parseClassList(classText);
      const total = students.reduce((sum, x) => sum + x.amount, 0n);
      if (total > program.balance) {
        throw new Error(
          `This class needs ${formatAmount(total)} USDC but the programme holds ${formatAmount(program.balance)}. Add funds first.`,
        );
      }
      const { value, hash } = await certifyClass(
        s,
        programId,
        program,
        course.trim(),
        number,
        students,
      );
      saveCertificates([...loadCertificates(), ...value]);
      setClassText("");
      return {
        text: `Certified ${value.length} ${value.length === 1 ? "student" : "students"} in one transaction. Send each one their link.`,
        hash,
      };
    });

  const addTestStudent = () =>
    run("Creating a test student…", async () => {
      const student = await createTestAccount();
      const lines = classText.split("\n").filter((l) => l.trim());
      const name = TEST_NAMES[lines.length % TEST_NAMES.length]!;
      setClassText([...lines, `${name}, ${student.address}, 10`].join("\n"));
    });

  const revoke = (c: Certificate) => {
    if (!window.confirm(`Revoke ${c.holder.name}'s certificate? This cannot be undone.`)) return;
    void send(`Revoking ${c.holder.name}'s certificate…`, async (s) => {
      const { hash } = await revokeCertificate(s, c);
      return { text: `${c.holder.name}'s certificate no longer pays.`, hash };
    });
  };

  const refund = () =>
    send("Returning the money…", async (s) => {
      const { value, hash } = await refundProgram(s, programId);
      return { text: `Returned ${formatAmount(value)} USDC to the sponsor.`, hash };
    });

  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(certificates, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `programme-${programId}-certificates.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const idle = busy === null;
  const ended = program !== null && hasEnded(program);
  const isIssuer = signer !== null && program?.issuer === signer.address;

  return (
    <>
      <h1>Pay a class</h1>
      <p className="lead">
        Put the stipends aside, certify the class once, and let each student collect their own.
      </p>
      <WalletPanel organiser />

      <section>
        <h2>Programme</h2>
        {program ? (
          <>
            <dl className="facts">
              <div>
                <dt>Number</dt>
                <dd>{programId}</dd>
              </div>
              <div>
                <dt>Left to claim</dt>
                <dd>{formatAmount(program.balance)} USDC</dd>
              </div>
              <div>
                <dt>{ended ? "Ended" : "Claims close"}</dt>
                <dd>{new Date(Number(program.deadline) * 1000).toLocaleDateString("en-GB")}</dd>
              </div>
              <div>
                <dt>Certificates from</dt>
                <dd title={program.issuer}>{shortAddress(program.issuer)}</dd>
              </div>
            </dl>
            {ended ? (
              <button
                disabled={!idle || !signer || program.balance === 0n}
                onClick={() => void refund()}
              >
                Return unclaimed money to the sponsor
              </button>
            ) : (
              <div className="row">
                <div>
                  <label htmlFor="amount">Amount in USDC</label>
                  <input
                    id="amount"
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
                <button disabled={!idle || !signer} onClick={() => void addFunds()}>
                  Add funds
                </button>
              </div>
            )}
            <button
              className="link"
              disabled={!idle}
              onClick={() => {
                setProgram(null);
                setDone(null);
                setError(null);
              }}
            >
              Use a different programme
            </button>
          </>
        ) : (
          <>
            <div className="row">
              <div>
                <label htmlFor="days">Days students have to claim</label>
                <input
                  id="days"
                  type="number"
                  min="1"
                  max="730"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
              <div className="grow">
                <label htmlFor="issuer">Who certifies students (optional)</label>
                <input
                  id="issuer"
                  type="text"
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                  placeholder="Your own account"
                />
              </div>
            </div>
            <button disabled={!idle || !signer} onClick={() => void createProgram()}>
              Open a programme
            </button>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void run("Looking up the programme…", async () => {
                  if (!/^\d{1,18}$/.test(lookup.trim()))
                    throw new Error("Enter a programme number.");
                  await load(lookup.trim());
                });
              }}
            >
              <div>
                <label htmlFor="lookup">Or continue with number</label>
                <input
                  id="lookup"
                  type="text"
                  inputMode="numeric"
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                />
              </div>
              <button className="quiet" disabled={!idle || !lookup.trim()}>
                Open it
              </button>
            </form>
          </>
        )}
      </section>

      {program && !ended && (
        <section>
          <h2>Certify a class</h2>
          <div className="row">
            <div className="grow">
              <label htmlFor="course">Course</label>
              <input
                id="course"
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="Web development, January intake"
              />
            </div>
            <div>
              <label htmlFor="period">Payment number</label>
              <input
                id="period"
                type="number"
                min="1"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </div>
          </div>
          <p className="muted">
            Each student is paid once per payment number. For a monthly stipend, use 1, then 2, and
            so on.
          </p>
          <label htmlFor="class">Students, one per line: name, address, amount</label>
          <textarea
            id="class"
            value={classText}
            onChange={(e) => setClassText(e.target.value)}
            placeholder="Amina Yusuf, GABC…, 10"
          />
          {signer && !isIssuer && (
            <p className="error">
              Only {shortAddress(program.issuer)} can certify students for this programme.
            </p>
          )}
          <div className="actions">
            <button
              disabled={!idle || !isIssuer || !classText.trim()}
              onClick={() => void certify()}
            >
              Certify class
            </button>
            <button className="quiet" disabled={!idle} onClick={() => void addTestStudent()}>
              Add a test student
            </button>
          </div>
        </section>
      )}

      <p className="status" role="status">
        {busy && signer?.kind === "freighter" ? `${busy} Check Freighter for a request.` : busy}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="success" role="status">
          {done.text}{" "}
          {done.hash && (
            <a href={explorerTx(done.hash)} target="_blank" rel="noreferrer">
              See the transaction
            </a>
          )}
        </p>
      )}

      {program && certificates.length > 0 && (
        <section>
          <h2>Certificates</h2>
          <p className="muted">
            Names are kept only in this browser and in the links. Download a copy: they cannot be
            recovered from the blockchain.
          </p>
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Payment</th>
                  <th>USDC</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {certificates.map((c) => {
                  const status = statuses[keyOf(c)];
                  return (
                    <tr key={keyOf(c)}>
                      <td>{c.holder.name}</td>
                      <td>{c.period}</td>
                      <td>{formatAmount(BigInt(c.amount))}</td>
                      <td className={status ? `is-${status}` : "muted"}>
                        {status ? STATUS_LABEL[status] : "Checking…"}
                      </td>
                      <td className="cell-actions">
                        <a href={certificateLink("", c)} target="_blank" rel="noreferrer">
                          Open
                        </a>
                        <button
                          className="link"
                          onClick={() =>
                            void run("", async () => {
                              await navigator.clipboard.writeText(
                                certificateLink(window.location.origin, c),
                              );
                              return { text: `Copied ${c.holder.name}'s link.` };
                            })
                          }
                        >
                          Copy link
                        </button>
                        {(status === "ready" || status === "unfunded") && (
                          <button
                            className="link danger"
                            disabled={!idle || !isIssuer}
                            onClick={() => revoke(c)}
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button className="quiet" onClick={download}>
              Download certificates
            </button>
            <button
              className="quiet"
              disabled={!idle}
              onClick={() => void run("Refreshing…", () => load(programId))}
            >
              Refresh
            </button>
          </div>
        </section>
      )}
    </>
  );
}
