import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { defaultSkillsDir, listSkills } from "@/lib/skills";
import { providerStatus } from "@/lib/models";
import { AgentForm } from "../agent-form";
import { PageHeader } from "@/components/page-header";

export const dynamic = "force-dynamic";

export default function NewAgentPage() {
  return (
    <>
      <PageHeader title="New agent" />
      <AgentForm
        agent={null}
        skills={listSkills(defaultSkillsDir()).skills.map(({ name, description }) => ({ name, description }))}
        connections={repo.listConnections(getDb())}
        providers={providerStatus()}
        probes={repo.listProbes(getDb())}
      />
    </>
  );
}
