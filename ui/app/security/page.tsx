import type { Metadata } from "next";
import { LegalPage } from "@/components/ui/LegalPage";

export const metadata: Metadata = {
  title: "Security — Auspex",
  description:
    "How Auspex protects you. No custody, no signing keys held server-side, your wallet authorizes every transaction directly.",
};

export default function SecurityPage() {
  return (
    <LegalPage title="Security" updated="December 2026">
      <p>
        Auspex is a non-custodial client. Every trade you place is signed by
        your wallet and submitted to the Polymarket CLOB; we never hold your
        funds and never hold the keys that authorize a transfer.
      </p>

      <h2>What this means in practice</h2>
      <ul>
        <li>
          <strong>You sign every order.</strong>{" "}
          Each buy and sell goes through your wallet&apos;s signature prompt.
          Reading your orders and cancelling them uses an API key that your
          wallet authorizes once.
        </li>
        <li>
          <strong>That API key stays in your browser tab.</strong>{" "}
          Auspex gets
          it from Polymarket with your wallet&apos;s signature and keeps it in{" "}
          <code>sessionStorage</code>, which the browser clears when you close
          the tab. It is never sent to our servers.
        </li>
        <li>
          <strong>Your money stays in your Polymarket account</strong>, a
          smart contract on Polygon that your wallet controls. Auspex can read
          the balance but can&apos;t move it without your signature.
        </li>
      </ul>

      <h2>Adding funds</h2>
      <p>
        Add funds shows deposit addresses that{" "}
        <a
          href="https://docs.polymarket.com/trading/bridge/deposit"
          target="_blank"
          rel="noopener noreferrer"
        >
          Polymarket&apos;s own deposit service
        </a>{" "}
        creates for your account. Whatever you send there arrives in that
        account as pUSD, the token orders are paid with. The transfer goes from
        your wallet to Polymarket; Auspex isn&apos;t part of it and takes
        nothing.
      </p>

      <h2>What can still go wrong</h2>
      <p>This is crypto. There are real failure modes worth knowing about:</p>
      <ul>
        <li>
          <strong>Smart-contract risk.</strong>{" "}
          Polymarket&apos;s exchange, account and deposit contracts are other
          people&apos;s code. Audits don&apos;t rule out bugs.
        </li>
        <li>
          <strong>Phishing.</strong>{" "}
          The connect-wallet flow goes through Privy. If you see a popup from a
          different provider, that&apos;s a phishing site, not us.
        </li>
        <li>
          <strong>Market resolution.</strong>{" "}
          Polymarket&apos;s oracles decide each market&apos;s outcome. Disputes
          are rare but do happen. We don&apos;t control the outcome and
          don&apos;t make up for bad ones.
        </li>
        <li>
          <strong>Bugs in Auspex.</strong>{" "}
          We test, but we&apos;re a small team. If you find an issue that puts
          user funds at risk, please email us before disclosing it publicly
          (address below).
        </li>
      </ul>

      <h2>Reporting a vulnerability</h2>
      <p>
        If you find a security issue that could affect users, please send a
        description to <code>security [at] auspex.to</code>. We&apos;ll
        respond within 48 hours and credit you (with your permission) in
        the changelog.
      </p>
    </LegalPage>
  );
}
