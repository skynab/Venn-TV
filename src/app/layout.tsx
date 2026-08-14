import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Venn-TV",
  description:
    "Two people rate what they'd watch. Venn-TV finds the overlap and ranks it.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-neutral-950 font-sans text-white">
        <SiteHeader />
        <div className="flex-1">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}

function SiteHeader() {
  return (
    <header className="border-b border-white/10">
      <div className="mx-auto flex w-full max-w-7xl items-center gap-6 px-5 py-4 lg:px-8">
        <Link href="/" className="text-lg font-bold tracking-tight">
          Venn<span className="text-white/40">·</span>TV
        </Link>
        <p className="hidden text-sm text-white/40 sm:block">
          Find the overlap.
        </p>
      </div>
    </header>
  );
}

/**
 * Attribution is a hard requirement, not a courtesy — TMDB's terms state they
 * revoke API access for non-compliance, and the JustWatch credit is required
 * specifically wherever streaming availability is shown.
 */
function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-white/10">
      <div className="mx-auto w-full max-w-7xl space-y-2 px-5 py-8 text-xs text-white/40 lg:px-8">
        <p>
          This product uses the TMDB API but is not endorsed or certified by
          TMDB.
        </p>
        <p>Streaming availability data provided by JustWatch.</p>
      </div>
    </footer>
  );
}
