"use client";

type Attestation = {
  name: string;
  issuer: string;
  status: string;
};

type Contribution = {
  repository: string;
  title: string;
  kind: string;
  score: number;
};

const attestation: Attestation[] = [
  { name: "University degree", issuer: "Example University", status: "verified" },
  { name: "Open-source activity", issuer: "Asterism GitHub App", status: "verified" },
];

const contributions: Contribution[] = [
  {
    repository: "Chain-Explain/Asterism",
    title: "Add credential verification page",
    kind: "pull_request",
    score: 42,
  },
  { repository: "Chain-Explain/Asterism", title: "Review scoring RFC", kind: "review", score: 18 },
  {
    repository: "Chain-Explain/Asterism",
    title: "Publish v0.1 testnet build",
    kind: "release",
    score: 30,
  },
];

const score = contributions.reduce((total, item) => total + item.score, 0);

export default function Page() {
  return (
    <main>
      <h1>Contributor profile</h1>
      <p className="muted">
        Reputation summary built from verified attestations and merged contributions.
      </p>
      <section className="card">
        <h2>Score</h2>
        <p>{score}</p>
      </section>
      <section className="card">
        <h2>Attestations</h2>
        <ul>
          {attestation.map((item) => (
            <li key={item.name}>
              <strong>{item.name}</strong> — {item.issuer} ({item.status})
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Contributions</h2>
        <ul>
          {contributions.map((item) => (
            <li key={`${item.repository}-${item.title}`}>
              <strong>{item.title}</strong> — {item.repository} · {item.kind} · {item.score}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
