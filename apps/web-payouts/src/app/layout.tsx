import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { WalletProvider } from "../components/Wallet";
import "./globals.css";

export const metadata: Metadata = {
  title: "Asterism Payouts",
  description: "Certificates that pay their holders, on Stellar testnet.",
  // Certificate links carry personal data in the fragment; send no referrer at all.
  referrer: "no-referrer",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <Link className="brand" href="/">
            Asterism Payouts
          </Link>
          <nav>
            <Link href="/organise">Pay a class</Link>
            <Link href="/claim">Claim</Link>
          </nav>
        </header>
        <main>
          <WalletProvider>{children}</WalletProvider>
        </main>
        <footer>Testnet only, with test money. The contracts have not been audited.</footer>
      </body>
    </html>
  );
}
