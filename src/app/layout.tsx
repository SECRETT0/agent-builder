import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { NavLink } from "@/components/nav-link";
import { providerStatus } from "@/lib/models";
import { getDb } from "@/lib/db";
import { isOffline } from "@/lib/offline-service";

export const metadata: Metadata = { title: "Agent Builder", description: "Compose local AI agents from a model, skills and MCP connections." };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const providers = providerStatus();
  const offline = isOffline(getDb());
  return (
    <html lang="en">
      <body className="min-h-screen md:grid md:grid-cols-[208px_1fr]">
        <aside className="border-b border-line md:border-b-0 md:border-r md:min-h-screen flex flex-wrap items-center md:items-stretch md:flex-col gap-x-6 gap-y-2 p-4 md:p-5 bg-surface">
          <Link href="/agents" className="font-mono text-[13px] font-semibold tracking-tight">
            agent<span className="text-accent">/</span>builder
          </Link>
          {offline && (
            <Link href="/privacy" className="self-start rounded border border-accent px-2 py-0.5 font-mono text-[12px] text-accent" title="Agents can't reach beyond this computer">
              offline mode
            </Link>
          )}
          <nav className="flex flex-wrap md:flex-col gap-1 text-[14px]" aria-label="Main">
            <NavLink href="/agents">Agents</NavLink>
            <NavLink href="/skills">Skills</NavLink>
            <NavLink href="/connections">Connections</NavLink>
            <NavLink href="/models">Models</NavLink>
            <NavLink href="/tests">Tests</NavLink>
            <NavLink href="/runs">Runs</NavLink>
            <NavLink href="/privacy">Privacy</NavLink>
          </nav>
          <div className="hidden md:block mt-auto">
            <p className="label mb-2">Providers</p>
            <ul className="space-y-1 text-[13px]">
              {providers.filter((p) => p.configured).map((p) => (
                <li key={p.id} className="flex items-center gap-2" title={p.local ? "Runs on this computer" : "Key found in .env.local"}>
                  <span aria-hidden className="inline-block size-2 rounded-full bg-ok" />
                  {p.label}
                </li>
              ))}
            </ul>
            {providers.some((p) => !p.configured) && (
              <Link href="/models" className="mt-2 inline-block text-[12px] text-muted underline">
                {providers.filter((p) => !p.configured).length} more need a key
              </Link>
            )}
          </div>
        </aside>
        <main className="min-w-0 p-4 md:p-8">{children}</main>
      </body>
    </html>
  );
}
