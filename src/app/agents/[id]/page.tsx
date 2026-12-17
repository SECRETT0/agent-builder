import { notFound } from "next/navigation";
import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { defaultSkillsDir, listSkills } from "@/lib/skills";
import { providerStatus } from "@/lib/models";
import { AgentForm } from "../agent-form";
import { PageHeader } from "@/components/page-header";
import { deleteAgentAction } from "@/app/actions";
import { SharePanel } from "./share-panel";
import { askToolName } from "@/lib/agent-mcp-server";
import path from "node:path";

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
      <SharePanel agentId={agent.id} mcpConfig={mcpConfig(agent.name, askToolName(agent.name))} />
    </>
  );
}

function mcpConfig(agentName: string, toolName: string) {
  const root = process.cwd();
  const tsx = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  const key = toolName.replace(/^ask_/, "").replace(/_/g, "-");
  return JSON.stringify({ mcpServers: { [key]: { command: tsx, args: ["--conditions=react-server", path.join(root, "scripts", "mcp-serve.ts"), agentName] } } }, null, 2);
}
