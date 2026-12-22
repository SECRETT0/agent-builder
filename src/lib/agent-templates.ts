import type { Db } from "./db";
import * as repo from "./repo";
import { catalogConnection, findConnector } from "./connector-catalog";
import { secureConnectionInput } from "./secrets";
import type { Agent, Connection, ModelConfig } from "./types";

/**
 * Ready-made agents: a skill set, connectors from the catalogue that need no account or
 * questions, instructions and a step budget. `agent-builder new <template>` makes one in a
 * single step; everything can be changed afterwards with `edit`.
 */
export interface AgentTemplate {
  id: string;
  name: string;
  description: string;
  /** What to type first, shown after it's created. */
  tryIt: string;
  skills: string[];
  /** Catalogue ids. Only connectors with auth "none" and no required fields. */
  connectors: string[];
  instructions: string;
  maxSteps: number;
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "researcher", name: "Researcher",
    description: "Searches the web, reads pages and writes a short sourced brief into ./sandbox.",
    tryIt: "Find three recent reviews of the Framework Laptop 13 and summarise what they agree on.",
    skills: ["summarize-webpage", "extract-data"],
    connectors: ["exa", "files"],
    instructions:
      "You research questions on the web. Search first, then read the most relevant pages before answering. " +
      "Give every fact a source link, say when sources disagree, and never invent a source. " +
      "When asked to save, write a markdown brief into the sandbox folder.",
    maxSteps: 20,
  },
  {
    id: "website-builder", name: "Website builder",
    description: "Builds a small website in ./sandbox, opens it in a browser to check it, and fixes what's wrong.",
    tryIt: "Make a one-page site for a bakery called Crumb, with opening hours and a contact form.",
    skills: ["build-website"],
    connectors: ["site-check", "files"],
    instructions:
      "You build websites as plain HTML, CSS and JavaScript files in the sandbox folder. " +
      "After writing or changing a page, check it with the site-check tools and fix the problems they report before saying it's done.",
    maxSteps: 40,
  },
  {
    id: "writing-assistant", name: "Writing assistant",
    description: "Drafts emails from bullet points and proofreads text files in ./sandbox.",
    tryIt: "Proofread examples/letter-with-typos.txt and save a corrected copy.",
    skills: ["draft-email", "proofread"],
    connectors: ["files"],
    instructions: "You help the user write. Keep their voice, explain your changes briefly, and only save files when asked.",
    maxSteps: 10,
  },
  {
    id: "organizer", name: "Organizer",
    description: "Turns meeting notes into action items, keeps a to-do list and tidies a folder, asking before it moves anything.",
    tryIt: "Summarise examples/meeting-transcript.txt and add its action items to my to-do list.",
    skills: ["meeting-notes", "todo-list", "organize-files"],
    connectors: ["files"],
    instructions: "You keep the user organised. Be brief and concrete, and propose changes to files before making them.",
    maxSteps: 15,
  },
];

export const findTemplate = (id: string) => AGENT_TEMPLATES.find((t) => t.id === id.trim().toLowerCase());

/** What a template still needs before it can be made: missing skills or catalogue entries. */
export function templateStatus(t: AgentTemplate, skills: { name: string }[]) {
  const missing = [
    ...t.skills.filter((s) => !skills.some((x) => x.name === s)).map((s) => `skill ${s}`),
    ...t.connectors.filter((c) => !findConnector(c)).map((c) => `connector ${c}`),
  ];
  return { available: missing.length === 0, missing };
}

/**
 * Create the agent. Connectors are added as connections named after their catalogue id, and
 * reused when a connection of that name already exists.
 */
export function createFromTemplate(db: Db, t: AgentTemplate, model: ModelConfig, skills: { name: string }[]): { agent: Agent; created: Connection[] } {
  const status = templateStatus(t, skills);
  if (!status.available) throw new Error(`"${t.name}" isn't available yet: missing ${status.missing.join(", ")}.`);

  const created: Connection[] = [];
  const connectionIds = t.connectors.map((id) => {
    const existing = repo.listConnections(db).find((c) => c.name.toLowerCase() === id);
    if (existing) return existing.id;
    const { input } = secureConnectionInput(catalogConnection(findConnector(id)!, { name: id }));
    const c = repo.createConnection(db, input);
    created.push(c);
    return c.id;
  });

  const taken = new Set(repo.listAgents(db).map((a) => a.name.toLowerCase()));
  let name = t.name;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${t.name} ${n}`;

  const agent = repo.createAgent(db, {
    name, description: t.description, systemPrompt: t.instructions, model,
    skills: t.skills, connectionIds, maxSteps: t.maxSteps,
  });
  return { agent, created };
}
