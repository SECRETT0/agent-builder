import Link from "next/link";
import { defaultSkillsDir, listSkills } from "@/lib/skills";
import { PageHeader, Empty } from "@/components/page-header";

export const dynamic = "force-dynamic";

export default function SkillsPage() {
  const { skills, invalid } = listSkills(defaultSkillsDir());
  return (
    <>
      <PageHeader
        title="Skills"
        intro={<>Each skill is a folder in <code className="font-mono">skills/</code> with a <code className="font-mono">SKILL.md</code>. Edit them here or on disk; the list reloads from disk on every visit.</>}
        actions={<Link href="/skills/new" className="btn btn-primary">New skill</Link>}
      />
      {invalid.length > 0 && (
        <div role="alert" className="mb-6 rounded border border-danger bg-danger-soft p-3 text-danger">
          <p className="font-semibold">{invalid.length} skill folder{invalid.length > 1 ? "s" : ""} could not be loaded</p>
          <ul className="mt-1 list-disc pl-5">
            {invalid.map((i) => (
              <li key={i.folder}>
                <Link href={`/skills/${i.folder}`} className="font-mono underline">{i.folder}</Link>: {i.error}
              </li>
            ))}
          </ul>
        </div>
      )}
      {skills.length === 0 ? (
        <Empty>No skills yet. <Link href="/skills/new" className="text-accent underline">Write your first skill</Link>.</Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line bg-surface">
          {skills.map((s) => (
            <li key={s.name}>
              <Link href={`/skills/${s.name}`} className="grid gap-1 p-4 hover:bg-paper md:grid-cols-[240px_1fr_auto] md:items-baseline">
                <span className="font-mono font-semibold">{s.name}</span>
                <span className="text-muted">{s.description}</span>
                <span className="font-mono text-[12px] text-muted tabular">{s.files.length ? `+${s.files.length} files` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
