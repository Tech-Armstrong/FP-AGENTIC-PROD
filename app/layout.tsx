import type { Metadata } from "next";
import { DM_Sans, Geist_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { CopilotKit } from "@copilotkit/react-core";
import "@copilotkit/react-ui/styles.css";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { NumberInputWheelGuard } from "@/components/providers/NumberInputWheelGuard";

/** When LANGGRAPH_AGENT_URL is set, chat goes through the LangGraph agent (see agent/main.py). */
const langGraphAgentId = process.env.LANGGRAPH_AGENT_URL
  ? (process.env.NEXT_PUBLIC_LANGGRAPH_AGENT_ID ?? "dashboard_agent")
  : undefined;

/** Interface text: labels, tables, section titles, inputs. Sturdy at small sizes. */
const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** Display: page headlines, client names and headline figures. */
const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
});

/** Code only (chat markdown). */
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Armstrong Invest - Client Dashboard",
  description:
    "Financial planning dashboard with AI-assisted client insights",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Font variables live on <html> because the theme's --font-* tokens are defined on :root
    // and must be able to resolve them there.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plexSans.variable} ${dmSans.variable} ${geistMono.variable}`}
    >
      <body className="font-sans antialiased">
        <NumberInputWheelGuard />
        <ThemeProvider>
          <CopilotKit
            runtimeUrl="/api/copilotkit"
            agent={langGraphAgentId}
            showDevConsole={false}
            enableInspector={false}
          >
            {children}
          </CopilotKit>
        </ThemeProvider>
      </body>
    </html>
  );
}
