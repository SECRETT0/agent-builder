import { notFound } from "next/navigation";
import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { defaultSkillsDir, listSkills } from "@/lib/skills";
import { providerStatus } from "@/lib/models";
import { AgentForm } from "../agent-form";
import { PageHeader } from "@/components/page-header";
import { deleteAgentAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function EditAgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const agent = repo.getAgent(db, id);
  if (!agent) notFound();
  return (
    <>
      <PageHeader
        title={`Edit ${agent.name}`}
        actions={
          <>
            <form action={deleteAgentAction.bind(null, agent.id)}>
              <button className="btn btn-danger">Delete agent</button>
            </form>
            <Link href={`/agents/${agent.id}/chat`} className="btn">Open chat</Link>
          </>
        }
      />
      <AgentForm
        agent={agent}
        skills={listSkills(defaultSkillsDir()).skills.map(({ name, description }) => ({ name, description }))}
        connections={repo.listConnections(db)}
        providers={providerStatus()}
        probes={repo.listProbes(getDb())}
      />
    </>
  );
}
