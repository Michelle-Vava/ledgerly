import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { AccountMenu } from "@/components/account-menu";
import { NavLinks, NavList } from "@/components/nav-links";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Ledgerly", template: "%s · Ledgerly" },
  description: "Personal finance tracker: accounts, transactions, budgets and reports.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      {/* Browser extensions (Grammarly, password managers) add attributes to
          <body> before React hydrates. This ignores attribute differences on
          this one element only; mismatches inside the app still report. */}
      <body className="min-h-full md:flex" suppressHydrationWarning>
        <aside className="border-b border-neutral-200 bg-neutral-50 px-4 py-4 md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0 dark:border-neutral-800 dark:bg-neutral-900">
          <Link href="/" className="mb-6 block px-3 text-lg font-semibold tracking-tight">
            Ledgerly
          </Link>
          <nav aria-label="Main">
            <Suspense fallback={<NavList />}>
              <NavLinks />
            </Suspense>
          </nav>
          <Suspense fallback={null}>
            <AccountMenu />
          </Suspense>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-8">{children}</main>
      </body>
    </html>
  );
}
