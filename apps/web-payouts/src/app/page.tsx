import Link from "next/link";
import { CertificateCard } from "../components/CertificateCard";
import type { Certificate } from "../lib/certificate";

const EXAMPLE: Certificate = {
  v: 1,
  payouts: "",
  program: "1",
  batch: "1",
  recipient: "GBWYE65DQSIPYRDVMB46KXZHNCXVVTZOSCCK3O65OKFDYIJDJYRCHX47",
  period: 1,
  amount: "100000000",
  holder: { name: "Amina Yusuf", course: "Web development, January intake", salt: "" },
  proof: [],
};

export default function Home() {
  return (
    <>
      <h1>A certificate that pays its holder</h1>
      <p className="lead">
        Certify a whole class in one transaction. Each student collects their own stipend, and a
        revoked certificate stops paying.
      </p>
      <CertificateCard certificate={EXAMPLE} status={null} />
      <p className="muted">Example certificate</p>
      <div className="actions">
        <Link className="button" href="/organise">
          Pay a class
        </Link>
        <Link className="button quiet" href="/claim">
          Claim a stipend
        </Link>
      </div>
      <p>
        You do not need a wallet to try it. Choose <strong>Use a test account</strong> and the page
        makes one for you, with free test money.
      </p>
    </>
  );
}
