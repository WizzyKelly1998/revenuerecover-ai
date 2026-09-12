import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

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

export const viewport: Viewport = { themeColor: "#070a12", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Per-request CSP nonces (src/proxy.ts) require every page to render per request rather than
  // from a build-time snapshot; reading headers() opts the whole tree into dynamic rendering.
  await headers();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
