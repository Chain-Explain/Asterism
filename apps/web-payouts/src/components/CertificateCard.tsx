import { formatAmount, shortAddress } from "../lib/format";
import type { Certificate } from "../lib/certificate";
import type { Status } from "../lib/payouts";

const STAMP: Partial<Record<Status, string>> = {
  paid: "Paid",
  revoked: "Revoked",
  ended: "Ended",
  invalid: "Not genuine",
};

/** The certificate, with a payment stub that is stamped once it can no longer be claimed. */
export function CertificateCard({
  certificate: c,
  status,
}: {
  certificate: Certificate;
  status: Status | null;
}) {
  const stamp = status ? STAMP[status] : undefined;
  return (
    <article className="certificate">
      <div className="certificate-body">
        <p className="certificate-course">{c.holder.course}</p>
        <h2>{c.holder.name}</h2>
        <p className="muted">
          Certificate held by <code title={c.recipient}>{shortAddress(c.recipient)}</code>
        </p>
      </div>
      <div className="stub">
        <p className="muted">Stipend, payment {c.period}</p>
        <p className="stub-amount">{formatAmount(BigInt(c.amount))}</p>
        <p>test USDC</p>
        {stamp && <span className={`stamp stamp-${status}`}>{stamp}</span>}
      </div>
    </article>
  );
}
