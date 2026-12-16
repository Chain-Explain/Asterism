"use client";

type Proposal = {
  id: number;
  title: string;
  status: string;
  forVotes: number;
  againstVotes: number;
  endsIn: string;
};

const proposals: Proposal[] = [
  {
    id: 1,
    title: "Increase the matching pool",
    status: "active",
    forVotes: 1240,
    againstVotes: 310,
    endsIn: "2d 4h",
  },
  {
    id: 2,
    title: "Fund the security review",
    status: "active",
    forVotes: 980,
    againstVotes: 95,
    endsIn: "4d 9h",
  },
  {
    id: 3,
    title: "Update contribution weights",
    status: "queued",
    forVotes: 1520,
    againstVotes: 220,
    endsIn: "timelock",
  },
];

export default function Page() {
  return (
    <main>
      <h1>Asterism DAO</h1>
      <p className="muted">Phase 4 governance: proposals, vote totals and the timelock queue.</p>
      <section className="card">
        <h2>Proposals</h2>
        <ul>
          {proposals.map((proposal) => (
            <li key={proposal.id}>
              <strong>
                #{proposal.id} {proposal.title}
              </strong>
              <br />
              {proposal.status} · {proposal.forVotes} for · {proposal.againstVotes} against ·{" "}
              {proposal.endsIn}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Timelock queue</h2>
        <p>Accepted proposals become executable after their timelock window ends.</p>
      </section>
    </main>
  );
}
