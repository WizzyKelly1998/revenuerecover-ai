import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";

// Inter carries every non-code surface; the serif is reserved for hero statements; the
// monospace face is the identifier/code voice (numbers, ids, keys).
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const editorial = Instrument_Serif({ variable: "--font-editorial", subsets: ["latin"], weight: "400", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: { default: "RevenueRecover AI — Turn missed calls into booked customers", template: "%s · RevenueRecover AI" },
  description: "Missed-call text-back, two-way AI follow-up and estimate chasing for HVAC, plumbing, roofing, electrical and other home-service businesses.",
  applicationName: "RevenueRecover AI",
  openGraph: { type: "website", siteName: "RevenueRecover AI", locale: "en_US", images: [{ url: "/og.png", width: 1200, height: 630, alt: "RevenueRecover AI" }] },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true },
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = { themeColor: "#000000", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Per-request CSP nonces (src/proxy.ts) require every page to render per request rather than
  // from a build-time snapshot; reading headers() opts the whole tree into dynamic rendering.
  await headers();
  return (
    <html lang="en" className={`${inter.variable} ${editorial.variable} ${jetbrainsMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
