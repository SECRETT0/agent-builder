import { notFound } from "next/navigation";
import { defaultSkillsDir, readSkillMdRaw, listSkills, SKILL_NAME } from "@/lib/skills";
import { PageHeader } from "@/components/page-header";
import { SkillEditor } from "./skill-editor";
import { deleteSkillAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function SkillPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!SKILL_NAME.test(name)) notFound();
  const dir = defaultSkillsDir();
  const raw = readSkillMdRaw(dir, name);
  if (raw === null) notFound();
  const { skills } = listSkills(dir);
  const files = skills.find((s) => s.name === name)?.files ?? [];

  return (
    <>
      <PageHeader
        title={name}
        intro={<>Editing <code className="font-mono">skills/{name}/SKILL.md</code>. The frontmatter <code className="font-mono">name</code> must stay <code className="font-mono">{name}</code>.</>}
        actions={<form action={deleteSkillAction.bind(null, name)}><button className="btn btn-danger">Delete skill folder</button></form>}
      />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_220px]">
        <SkillEditor folder={name} initial={raw} />
        <aside>
          <p className="label mb-2">Other files</p>
          {files.length === 0 ? (
            <p className="text-muted text-[13px]">None. Add files to the folder on disk; the agent can read them with read_skill_file.</p>
          ) : (
            <ul className="font-mono text-[12px] space-y-1">{files.map((f) => <li key={f}>{f}</li>)}</ul>
          )}
        </aside>
      </div>
    </>
  );
}
