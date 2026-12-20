import Link from "next/link";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";

export const dynamic = "force-dynamic";

export default async function PrivacyPolicyPage() {
  const { biz } = await getDefaultBusinessAndSettings();

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 text-sm leading-relaxed text-brand-text">
      <Link href="/" className="text-xs font-bold text-brand-brown underline">
        ← Back to Loyalty Card
      </Link>
      <h1 className="mt-4 font-serif text-3xl font-bold text-brand-brown">
        Privacy Policy — {biz.name}
      </h1>
      <div className="mt-6 space-y-4 rounded-2xl border border-brand-line bg-brand-cream p-6">
        <p>
          <strong>Data Collected:</strong> Your name, mobile number, hashed PIN, stamp history, and reward redemptions. IP addresses are stored only in one-way cryptographic hashes for security rate-limiting and audit compliance.
        </p>
        <p>
          <strong>Purpose &amp; Retention:</strong> Used strictly to operate your digital stamp card and prevent abuse. Inactive accounts are retained for up to <strong>{biz.dataRetentionMonths} months</strong>.
        </p>
        <p>
          <strong>Your Rights:</strong> You may export your personal data in JSON format or permanently anonymize and delete your account anytime from the Account menu on your loyalty card.
        </p>
      </div>
    </main>
  );
}
