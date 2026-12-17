"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const active = usePathname().startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-md px-2.5 py-1.5 ${active ? "bg-accent-soft text-accent font-semibold" : "hover:bg-paper"}`}
    >
      {children}
    </Link>
  );
}
