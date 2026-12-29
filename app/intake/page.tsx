"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, LinkSimple } from "@phosphor-icons/react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { IntakeForm } from "@/components/intake/IntakeForm";
import { BTN_SECONDARY } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

/**
 * Client intake form, replacing the Airtable form.
 *   /intake              advisor: a new client
 *   /intake?client=<id>  advisor: an existing client, read from the client record
 *   /intake?for=client   the link sent to a client (no advisor-only fields, no record lookup)
 */
function IntakePage() {
  const params = useSearchParams();
  const mode = params.get("for") === "client" ? "client" : "advisor";
  const recordId = mode === "advisor" ? params.get("client") : null;
  const [copied, setCopied] = useState(false);

  const copyLink = () => {
    const url = `${window.location.origin}/intake?for=client`;
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const actions =
    mode === "advisor" ? (
      <>
        <button type="button" onClick={copyLink} className={cn(BTN_SECONDARY, "hidden sm:inline-flex")}>
          <LinkSimple className="h-4 w-4" aria-hidden />
          {copied ? "Link copied" : "Copy client link"}
        </button>
        <Link href="/" className={BTN_SECONDARY}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Dashboard
        </Link>
      </>
    ) : null;

  return (
    <div className="page-wash flex min-h-screen flex-col">
      <Header
        eyebrow={mode === "client" ? "Financial plan" : "Investor workspace"}
        title={mode === "client" ? "Your details" : recordId ? "Edit client details" : "New client"}
        actions={actions}
      />
      <main className="mx-auto w-full max-w-6xl flex-grow px-5 py-8 sm:px-8 lg:px-10">
        <IntakeForm key={`${mode}:${recordId ?? ""}`} mode={mode} recordId={recordId} />
      </main>
      <Footer />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <IntakePage />
    </Suspense>
  );
}
