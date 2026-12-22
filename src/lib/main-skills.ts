import type { Db } from "./db";
import * as repo from "./repo";
import { catalogConnection, findConnector } from "./connector-catalog";
import { secureConnectionInput } from "./secrets";
import type { Agent, Connection, ModelConfig } from "./types";

/**
 * Main skills: what you pick for an agent in `setup` and `new`. Each one is a skill folder (or
 * a few small ones, "microskills"), the catalogue connectors it needs, a line of instructions
 * and a step budget. Picking several merges them into one agent; `edit --add-skill <id>`
 * adds one later, connectors included.
 */
export interface MainSkill {
  id: string;
  name: string;
  description: string;
  /** An example first message, shown after the agent is made. */
  tryIt: string;
  /** Skill folders in skills/. */
  skills: string[];
  /** Catalogue ids. Only connectors with auth "none" and no required fields. */
  connectors: string[];
  instructions: string;
  maxSteps: number;
}

export const MAIN_SKILLS: MainSkill[] = [
  {
    id: "website-building", name: "Website building",
    description: "Builds a small website in ./sandbox, opens it in a browser to check it, and fixes what's wrong.",
    tryIt: "Make a one-page site for a bakery called Crumb, with opening hours and a contact form.",
    skills: ["build-website"],
    connectors: ["site-check", "files"],
    instructions: "", // the build-website skill says how to use save_site
    maxSteps: 40,
  },
  {
    id: "research", name: "Research",
    description: "Searches the web, reads pages and writes a short sourced brief.",
    tryIt: "Find three recent reviews of the Framework Laptop 13 and summarise what they agree on.",
    skills: ["summarize-webpage", "extract-data"],
    connectors: ["exa", "files"],
    instructions:
      "When researching, search first, then read the most relevant pages before answering. " +
      "Give every fact a source link, say when sources disagree, and never invent a source.",
    maxSteps: 20,
  },
  {
    id: "deep-research", name: "Deep research",
    description: "Researches a question across many sources and writes a cited report that ends in a recommendation.",
    tryIt: "Should we replace our 14 year old gas boiler or get a heat pump? 1930s semi in Leeds. Report with sources, please.",
    skills: ["deep-research"],
    connectors: ["exa", "files"],
    instructions: "",
    maxSteps: 100, // reports took 74 to 84 tool calls in testing
  },
  {
    id: "data-analysis", name: "Data analysis",
    description: "Cleans and analyses spreadsheets and data files, then writes a short report, charts and an Excel file whose numbers can be rechecked.",
    tryIt: "orders.csv is our order export. How are we doing, and which channel should we focus on? A report and an Excel file, please.",
    skills: ["analyze-data"],
    connectors: ["data-check", "files"],
    instructions: "",
    maxSteps: 40,
  },
  {
    id: "writing", name: "Writing",
    description: "Writes and rewrites articles, blog posts, newsletters and web copy in your voice, then edits them.",
    tryIt: "Turn my notes in notes.txt into a 700-word blog post.",
    skills: ["write-content"],
    connectors: ["text-check", "files"],
    instructions: "",
    maxSteps: 20,
  },
  {
    id: "marketing-campaigns", name: "Marketing campaigns",
    description: "Plans a campaign and writes everything it needs (emails, posts, ads, landing page), in the order it goes out.",
    tryIt: "Plan a campaign to fill 20 places on my January pottery course. Budget £400.",
    skills: ["plan-campaign"],
    connectors: ["campaign-check", "files"],
    instructions: "",
    maxSteps: 40,
  },
];

/** Skill folders that will become main skills but aren't offered yet; not listed as microskills. */
export const UPCOMING_MAIN_SKILL_FOLDERS: string[] = [];

export const findMainSkill = (id: string) => MAIN_SKILLS.find((m) => m.id === id.trim().toLowerCase());

/** What a main skill still needs before it can be picked: missing skill folders or catalogue entries. */
export function mainSkillStatus(m: MainSkill, folders: { name: string }[]) {
  const missing = [
    ...m.skills.filter((s) => !folders.some((x) => x.name === s)).map((s) => `skill ${s}`),
    ...m.connectors.filter((c) => !findConnector(c)).map((c) => `connector ${c}`),
  ];
  return { available: missing.length === 0, missing };
}

const BASE = "You are a helpful assistant. Use your skills and tools when they fit the request, and say plainly when you can't do something.";

/** Connections for these catalogue ids, reusing ones of the same name. */
function connectorsFor(db: Db, ids: string[]) {
  const created: Connection[] = [];
  const connectionIds = [...new Set(ids)].map((id) => {
    const existing = repo.listConnections(db).find((c) => c.name.toLowerCase() === id);
    if (existing) return existing.id;
    const { input } = secureConnectionInput(catalogConnection(findConnector(id)!, { name: id }));
    const c = repo.createConnection(db, input);
    created.push(c);
    return c.id;
  });
  return { connectionIds, created };
}

function assertAvailable(picks: MainSkill[], folders: { name: string }[]) {
  for (const m of picks) {
    const s = mainSkillStatus(m, folders);
    if (!s.available) throw new Error(`"${m.name}" isn't available yet: missing ${s.missing.join(", ")}.`);
  }
}

export function createAgentWithSkills(db: Db, o: { name: string; model: ModelConfig; picks: MainSkill[]; folders: { name: string }[] }): { agent: Agent; created: Connection[] } {
  assertAvailable(o.picks, o.folders);
  const { connectionIds, created } = connectorsFor(db, o.picks.flatMap((m) => m.connectors));
  const taken = new Set(repo.listAgents(db).map((a) => a.name.toLowerCase()));
  const base = o.name.trim() || "My agent";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  const agent = repo.createAgent(db, {
    name,
    description: o.picks.map((m) => m.name).join(", "),
    systemPrompt: [BASE, ...o.picks.map((m) => m.instructions)].filter(Boolean).join("\n\n"),
    model: o.model,
    skills: [...new Set(o.picks.flatMap((m) => m.skills))],
    connectionIds,
    maxSteps: Math.max(10, ...o.picks.map((m) => m.maxSteps)),
  });
  return { agent, created };
}

/** Add a main skill to an agent: its skill folders, connectors, instructions and step budget. */
export function attachMainSkill(db: Db, agent: Agent, m: MainSkill, folders: { name: string }[]): { agent: Agent; created: Connection[] } {
  assertAvailable([m], folders);
  const { connectionIds, created } = connectorsFor(db, m.connectors);
  const saved = repo.updateAgent(db, agent.id, {
    ...agent,
    skills: [...new Set([...agent.skills, ...m.skills])],
    connectionIds: [...new Set([...agent.connectionIds, ...connectionIds])],
    systemPrompt: !m.instructions || agent.systemPrompt.includes(m.instructions) ? agent.systemPrompt : `${agent.systemPrompt}\n\n${m.instructions}`,
    maxSteps: Math.max(agent.maxSteps, m.maxSteps),
  });
  return { agent: saved, created };
}

/**
 * Skills whose full instructions go in the system prompt: those of the agent's main skills, when
 * it has one or two of them. Saves the load_skill round trip (and wrong guesses about how to
 * open skill files). Microskills, and agents with many main skills, keep load_skill.
 */
export function skillsToPreload(agentSkills: string[]): string[] {
  const mains = MAIN_SKILLS.filter((m) => m.skills.some((s) => agentSkills.includes(s)));
  if (mains.length === 0 || mains.length > 2) return [];
  return [...new Set(mains.flatMap((m) => m.skills))].filter((s) => agentSkills.includes(s));
}
