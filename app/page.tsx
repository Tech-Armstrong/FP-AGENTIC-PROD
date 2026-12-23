"use client";

import { CopilotSidebar } from "@copilotkit/react-ui";
import { ClientsDashboard } from "../components/ClientsDashboard";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { CustomAssistantMessage } from "../components/AssistantMessage";
import { prompt } from "../lib/prompt";
import { PolicyDocumentHitl } from "../components/PolicyDocumentHitl";
import { ChartTools } from "../components/ChartTools";

import { Suspense } from "react";

function HomeContent() {
  return (
    <>
      <PolicyDocumentHitl />
      <ChartTools />
      <CopilotSidebar
        defaultOpen={false}
        instructions={prompt}
        AssistantMessage={CustomAssistantMessage}
        labels={{
          title: "FP Assistant",
          initial:
            "Hello, I'm here to help you understand your data. How can I help?",
          placeholder: "Ask any questions about client's data..",
        }}
      >
        <div className="page-wash flex min-h-screen flex-col">
          <Header />
          {/* Same width and side padding as the Header row, so content lines up with the logo. */}
          <main className="mx-auto w-full max-w-[90rem] flex-grow px-5 py-8 sm:px-8 lg:px-10">
            <ClientsDashboard />
          </main>
          <Footer />
        </div>
      </CopilotSidebar>
    </>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gray-50 flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
