"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/accounts", label: "Accounts" },
  { href: "/transactions", label: "Transactions" },
  { href: "/budgets", label: "Budgets" },
  { href: "/recurring", label: "Recurring" },
  { href: "/reports", label: "Reports" },
  { href: "/scenarios", label: "Scenarios" },
  { href: "/categories", label: "Categories" },
  { href: "/rules", label: "Rules" },
  { href: "/import", label: "Import" },
  { href: "/activity", label: "Activity" },
  { href: "/settings", label: "Settings" },
] as const;

const base = "block rounded-md px-3 py-2 text-sm font-medium transition-colors";
const idle = "text-neutral-600 hover:bg-neutral-200/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100";
const active = "bg-neutral-200 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-50";

/** Sidebar links with the current section highlighted. */
export function NavLinks() {
  const pathname = usePathname();
  // "/" must match exactly, or every page would count as the overview.
  const current = NAV_ITEMS.find((i) => (i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`)));
  return <NavList activeHref={current?.href ?? null} />;
}

/**
 * The same list without reading the URL. Used as the Suspense fallback while
 * the pathname is not known yet (during prerendering of dynamic routes).
 */
export function NavList({ activeHref = null }: { activeHref?: string | null }) {
  return (
    <ul className="space-y-1">
      {NAV_ITEMS.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            className={`${base} ${item.href === activeHref ? active : idle}`}
            aria-current={item.href === activeHref ? "page" : undefined}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
