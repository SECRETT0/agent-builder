import { PROVIDERS, lighterModel } from "../providers";
import { sep } from "node:path";
import { wrapLanguageModel, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import { pathsIn, type FolderGrants } from "./folder-grant";
import { claimsAction, mentionedFiles } from "../claims";
import { runAgent, type RunAgentOptions, type RunLogger } from "../agent-runtime";

/**
 * One chat turn in the terminal, through the shared agent loop (runAgent). Text streams as it
 * arrives, tool calls are shown on their own lines, and any tool that asks first stops the
 * loop until the person answers y/n. Approvals are signed with the local approval secret,
 * so a crafted history can't approve itself.
 */
export interface TerminalIO {
  write(s: string): void;
  /** A real terminal: the waiting line is redrawn in place instead of printed again. */
  live?: boolean;
  confirm(question: string): Promise<boolean>;
  /** Yes / no / yes for everything in this folder for the rest of the chat. */
  approve?(question: string, folder: string): Promise<"yes" | "no" | "folder">;
}

export interface ChatDeps {
  model: LanguageModel;
  agent: RunAgentOptions["agent"];
  skills: RunAgentOptions["skills"];
  tools: ToolSet;
  approvalRequired: string[];
  approvalSecret: string;
  isActionTool?: (name: string) => boolean;
  /** A logger per agent run (one turn can be several runs when approvals are needed). */
  newLogger: () => RunLogger;
  onDecision?: (d: { toolName: string; input: unknown; approved: boolean }) => void;
  abortSignal?: AbortSignal;
  /** Print "still waiting" after this long without output (default 15 s). */
  waitNoticeMs?: number;
  /** Give up after this long with nothing from the model (default 3 minutes). */
  stallMs?: number;
  /** Tries again after a busy or rate-limited answer this many times (default 3), waiting 2, 4, 8 s. */
  maxRetries?: number;
  retryDelayMs?: number;
  /** Spaces model requests out (free tiers allow only a few a minute) and counts them. Shared across turns. */
  pace?: { minIntervalMs: number; last: number; requests: number };
  /** Checks the finished work; problems go back to the agent (see chatTurn). */
  review?: ReviewFn;
  reviewRounds?: number;
  /** The message that sends problems back to the agent (default: a plain list). */
  reviewMessage?: (problems: ReviewProblem[]) => string;
  /** When this job began: files changed since then are checked (default: this message). */
  jobStartedMs?: number;
  /** Text files the agent created or changed since a time, for the self-check. */
  changedFiles?: (sinceMs: number) => { path: string; text: string }[];
  /** Filled with this turn's tool calls (set by chatTurn). */
  collect?: Map<string, ReviewCall>;
  /** Carry on from the messages already in history instead of sending userText. */
  resume?: boolean;
  /** Tried in order for the rest of the turn when the agent's model stays busy or rate-limited. */
  fallback?: Fallback | Fallback[];
  /** Whether a file the answer mentions exists (null: can't tell). Used to catch a false "saved". */
  fileExists?: (p: string) => boolean | null;
  /** Folders the person allowed changes in for this chat (see folder-grant.ts). */
  grants?: FolderGrants;
  /** Show tool inputs and results in full instead of plain words. */
  details?: boolean;
  /** Printed before the answer, e.g. "Website builder › ". */
  label?: string;
  /** Skills whose full instructions go in the system prompt, saving a load_skill round trip. */
  preload?: RunAgentOptions["preload"];
}

const MAX_APPROVAL_ROUNDS = 20;
/** Tool input for an approval question: long text (such as whole files) shortened, every field kept. */
export function approvalSummary(v: unknown, max = 600): string {
  const short = (x: unknown): unknown => {
    if (typeof x === "string") return x.length > 80 ? `${x.slice(0, 60).replace(/\s+/g, " ")}… (${x.split("\n").length} lines, ${x.length} characters)` : x;
    if (Array.isArray(x)) return x.map(short);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, short(y)]));
    return x;
  };
  return brief(short(v), max);
}
const brief = (v: unknown, n = 160) => {
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? "";
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

export const style = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  green: (s: string) => `\x1b[32m${s}\x1b[39m`,
};

/** Runs one user turn. `history` is extended in place with everything the turn produced. */
/**
 * Turn the errors beginners hit most into what to do next: a used-up free quota or rate
 * limit, a model the key can't use, a refused key. Anything else is shown as the provider said it.
 */
export type ModelErrorKind = "busy" | "limit" | "key" | "model" | "stopped" | "empty" | "steps" | "other";

export function modelErrorKind(e: unknown): ModelErrorKind {
  const err = e as { message?: string; statusCode?: number; lastError?: unknown };
  if (err?.lastError && !err.statusCode) return modelErrorKind(err.lastError);
  const msg = err?.message ?? String(e);
  const status = err?.statusCode;
  if (status === 429 || /quota|rate.?limit|resource has been exhausted|too many requests/i.test(msg)) return "limit";
  if ((status !== undefined && status >= 500) || status === 529 || /overloaded|high demand|unavailable|try again later/i.test(msg)) return "busy";
  if (status === 401 || status === 403 || /api key not valid|invalid.{0,10}api.?key|incorrect api key|unauthori[sz]ed/i.test(msg)) return "key";
  if (status === 404 || /model.*(not found|does not exist|not supported|no access)|not found for api version|unknown model/i.test(msg)) return "model";
  return "other";
}

export function explainModelError(e: unknown, agent: { name?: string; model: { provider?: string; modelId?: string } }): string {
  const err = e as { message?: string; statusCode?: number; lastError?: unknown };
  if (err?.lastError && !err.statusCode) return explainModelError(err.lastError, agent); // retries exhausted
  const msg = err?.message ?? String(e);
  const status = err?.statusCode;
  const { provider = "", modelId = "" } = agent.model;
  const label = PROVIDERS.find((p) => p.id === provider)?.label ?? provider;
  const others = PROVIDERS.find((p) => p.id === provider)?.models.filter((m) => m !== modelId) ?? [];
  if (modelErrorKind(e) === "busy") {
    return `${label} says ${modelId || "the model"} is busy right now (${status ? `${status}: ` : ""}${msg.split("\n")[0]}). This is on their side and usually passes in a few minutes.${lighterModel(provider, modelId) ? ` A lighter model often still answers: ${BIN_EDIT(agent.name)} --model ${provider}:${lighterModel(provider, modelId)}` : " Press Enter in a minute to try again from where it stopped."}`;
  }
  if (status === 429 || /quota|rate.?limit|resource has been exhausted|too many requests/i.test(msg)) {
    return `${label} says you've reached a usage limit (${msg.split("\n")[0]}). Free tiers allow only a few requests a minute and a daily total: wait a minute and try again, or use another model with ${BIN_EDIT(agent.name)} --model <provider:model>.`;
  }
  if (status === 401 || status === 403 || /api key not valid|invalid.{0,10}api.?key|incorrect api key|unauthori[sz]ed/i.test(msg)) {
    return `${label} refused your key (${msg.split("\n")[0]}). Save a new one with: proofhand setup`;
  }
  if (status === 404 || /model.*(not found|does not exist|not supported|no access)|not found for api version|unknown model/i.test(msg)) {
    const alt = others[0] ? ` Try: ${BIN_EDIT(agent.name)} --model ${provider}:${others[0]}` : "";
    return `Your ${label} key can't use the model "${modelId}" (${msg.split("\n")[0]}). It may be misspelled, retired, or not included in your plan; free tiers often leave out "pro" and preview models.${alt}`;
  }
  return msg;
}
const BIN_EDIT = (name?: string) => `proofhand edit "${name ?? "<agent>"}"`;

export interface TurnResult {
  text: string; error: string | null; errorKind?: ModelErrorKind; usage: { input: number; output: number };
  /** Self-check problems still open after the rounds of fixes. */
  openProblems?: ReviewProblem[];
  /** The turn failed after finishing some steps; those are kept in history and it can carry on. */
  resumable?: boolean;
}

export interface Fallback { model: LanguageModel; modelId: string; onSwitch?: () => void }
const fallbacksOf = (d: ChatDeps): Fallback[] => (d.fallback ? (Array.isArray(d.fallback) ? d.fallback : [d.fallback]) : []);

/**
 * How long the provider asks us to wait: a Retry-After header, or Gemini's RetryInfo
 * ("retryDelay": "17s") in the error body. Null when it doesn't say.
 */
export function suggestedWaitMs(e: unknown): number | null {
  const err = e as { responseHeaders?: Record<string, string>; responseBody?: string; message?: string };
  const h = err?.responseHeaders ? Object.entries(err.responseHeaders).find(([k]) => k.toLowerCase() === "retry-after")?.[1] : undefined;
  if (h && /^\d+(\.\d+)?$/.test(h.trim())) return Math.round(Number(h) * 1000);
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(err?.responseBody ?? "") ?? /retry in (\d+(?:\.\d+)?)\s*s/i.exec(err?.message ?? "");
  return m ? Math.round(Number(m[1]) * 1000) : null;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

type StreamingModel = { doStream: (p: unknown) => PromiseLike<unknown> };

/**
 * Wraps the model so a busy (5xx, "high demand") or rate-limited answer is retried where it
 * happened, with a line saying so, and then handed to the lighter fallback model. Because this
 * is one model request inside the agent loop, the tool results already gathered are kept.
 */
function retryingModel(
  d: ChatDeps, state: { level: number; lastError?: unknown },
  notify: { retry: (e: unknown, n: number, of: number, waitMs: number, first: boolean) => void; switched: (from: string, to: Fallback) => void },
): LanguageModel {
  const tries = d.maxRetries ?? 5;
  const chain = fallbacksOf(d);
  const primaryId = (d.agent as { model: { modelId?: string } }).model.modelId ?? "the model";
  const base = d.retryDelayMs ?? 2_000;
  return wrapLanguageModel({
    model: d.model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream, params }) => {
        for (let attempt = 0; ; attempt++) {
          if (d.pace) {
            const wait = d.pace.last + d.pace.minIntervalMs - Date.now();
            if (wait > 0) await sleep(wait, params.abortSignal);
            d.pace.last = Date.now();
            d.pace.requests++;
          }
          try {
            return state.level > 0
              ? await (chain[state.level - 1].model as unknown as StreamingModel).doStream(params) as Awaited<ReturnType<typeof doStream>>
              : await doStream();
          } catch (e) {
            const kind = modelErrorKind(e);
            const fromServer = (e as { statusCode?: number; isRetryable?: boolean })?.statusCode !== undefined || (e as { isRetryable?: boolean })?.isRetryable;
            if ((kind !== "busy" && kind !== "limit") || !fromServer || params.abortSignal?.aborted) throw e;
            // With a lighter model to fall back on, don't keep someone waiting on a busy one.
            const limit = state.level < chain.length ? Math.min(tries, 2) : tries;
            if (kind === "limit" && d.pace) d.pace.minIntervalMs = Math.min(30_000, Math.round(d.pace.minIntervalMs * 1.5)); // slow down for the rest of the run
            if (attempt < limit) {
              const asked = suggestedWaitMs(e);
              const wait = asked !== null ? Math.min(asked + 500, 90_000) : Math.min(base * 2 ** attempt, d.maxRetries !== undefined && d.maxRetries > 5 ? 60_000 : 30_000);
              for (let left = wait; left > 0; left -= 1_000) {
                notify.retry(e, attempt + 1, tries, left, left === wait);
                await sleep(Math.min(1_000, left), params.abortSignal);
              }
              continue;
            }
            if (state.level < chain.length) {
              const from = state.level === 0 ? primaryId : chain[state.level - 1].modelId;
              state.level++;
              attempt = -1;
              notify.switched(from, chain[state.level - 1]);
              continue;
            }
            state.lastError = e;
            throw e;
          }
        }
      },
    },
  });
}

/** Plain words for a tool call, so people see what's happening rather than JSON. */
export function describeToolCall(toolName: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const here = process.cwd();
  const shown = (p: string) => (p.startsWith(here + sep) ? p.slice(here.length + 1) : p);
  const bare = toolName.includes("__") ? toolName.slice(toolName.indexOf("__") + 2) : toolName;
  if (toolName === "load_skill") return `Reading the ${String(i.name ?? "")} skill`;
  if (toolName === "read_skill_file") return `Reading ${String(i.path ?? "a skill file")}`;
  if (bare === "save_site") {
    const list = Array.isArray(i.files) ? i.files : Array.isArray((i.site as { files?: unknown })?.files) ? (i.site as { files: unknown[] }).files : null;
    const files = list ? list.map((f) => (f as { path?: string }).path).filter((p): p is string => Boolean(p)).map(shown) : [];
    return `Saving and checking the site${files.length ? ` (${files.join(", ")})` : ""}`;
  }
  if (bare === "check_page") return "Checking the page";
  if (bare === "view_page") return "Looking at the page";
  const words = bare.replace(/[_-]+/g, " ").trim();
  const target = ["path", "url", "query", "name", "title"].map((k) => i[k]).find((v) => typeof v === "string") as string | undefined;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${target ? ` ${brief(shown(target), 100)}` : ""}`;
}

/** A line from a tool result worth showing right away, such as where to open a saved page. */
export function resultHighlight(output: unknown): string | null {
  const texts: string[] = [];
  const walk = (v: unknown, depth = 0) => {
    if (depth > 4 || texts.length > 20) return;
    if (typeof v === "string") texts.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  walk(output);
  for (const t of texts) {
    const m = /To see it, open this file in a browser: (.+)/.exec(t);
    if (m) return `Open it: ${m[1].trim()}`;
  }
  return null;
}

/**
 * The runtime's claim check looks at one request; this looks at the whole turn and at the disk:
 * a "saved" answer whose files aren't there, or whose last change failed or was declined.
 */
function falseSaveWarning(text: string, outcomes: { toolName: string; ok: boolean }[], d: ChatDeps): string | null {
  if (!text || !claimsAction(text)) return null;
  const missing = d.fileExists ? mentionedFiles(text).filter((f) => d.fileExists!(f) === false) : [];
  if (missing.length) return `The agent says it saved ${missing.slice(0, 3).join(", ")}, but ${missing.length === 1 ? "that file isn't" : "those files aren't"} there.`;
  const actions = outcomes.filter((o) => !o.toolName.startsWith("load_skill") && o.toolName !== "read_skill_file" && (d.isActionTool?.(o.toolName) ?? true));
  const last = actions.at(-1);
  if (last && !last.ok) return `The agent says it saved something, but the last change (${last.toolName}) failed.`;
  return null;
}

const DECLINED = "The user declined this. Don't try to make the change another way (another tool, folder or file). Say what you would have done and ask the user what they want.";
const announcedByGrants = new WeakMap<object, Set<string>>();
const announcedFor = (g: object) => { let s = announcedByGrants.get(g); if (!s) announcedByGrants.set(g, (s = new Set())); return s; };

/** A tool call of this turn, for the self-check. */
export interface ReviewCall { name: string; input: unknown; output: string | null; error: string | null }
export interface ReviewProblem { id?: string; kind?: string; message: string }
export type ReviewFn = (work: {
  request: string[]; calls: ReviewCall[]; files: { path: string; text: string }[]; reply: string; today: string;
}) => ReviewProblem[] | Promise<ReviewProblem[]>;

/** Tool output as text for the self-check: text parts joined, images left out. */
function outputText(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string") return v;
  const parts = Array.isArray(v) ? v : Array.isArray((v as { content?: unknown }).content) ? (v as { content: unknown[] }).content : null;
  if (parts) return parts.map((p) => (p as { type?: string; text?: string }).type === "text" ? (p as { text: string }).text : "").filter(Boolean).join("\n");
  return JSON.stringify(v);
}

const SELF_CHECK = "Self-check";
const localDate = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;

/**
 * One message from the person, then the self-check: when the agent stops, its work is reviewed
 * (see ChatDeps.review). Problems go back to it as one message to fix, at most `reviewRounds`
 * times (default 2), and whatever is still wrong after that is shown to the person.
 */
export async function chatTurn(d: ChatDeps, history: ModelMessage[], userText: string, io: TerminalIO): Promise<TurnResult> {
  if (!d.review) return turnOnce(d, history, userText, io);
  const started = d.jobStartedMs ?? Date.now();
  const collect = d.collect ?? new Map<string, ReviewCall>(); // the CLI keeps one for the whole conversation
  const dd = { ...d, collect };
  let r = await turnOnce(dd, history, userText, io);
  const usage = { ...r.usage };
  const rounds = d.reviewRounds ?? 2;
  for (let round = 0; ; round++) {
    if (r.error || r.errorKind) break; // stopped, paused at the step limit, or failed: nothing finished to check
    const request = history.filter((m) => m.role === "user" && typeof m.content === "string" && !m.content.startsWith(`[${SELF_CHECK}]`)).map((m) => m.content as string);
    let problems: ReviewProblem[] = [];
    try {
      problems = await d.review({ request, calls: [...collect.values()], files: d.changedFiles?.(started) ?? [], reply: r.text, today: localDate(new Date()) });
    } catch (e) { io.write(style.dim(`  (self-check skipped: ${(e as Error).message})\n`)); break; }
    if (problems.length || round > 0) { // a clean first check isn't worth a run in the log
      const log = d.newLogger();
      log.event("self-check", { round, problems });
      log.finish({ status: "completed", steps: 0, inputTokens: 0, outputTokens: 0 });
    }
    if (!problems.length) { if (round > 0) io.write(style.green("  ✓ Self-check passed.\n")); break; }
    if (round >= rounds) {
      io.write(style.yellow(`  Worth checking (the self-check still flags these after ${rounds} rounds of fixes; it can be wrong):\n${problems.map((p) => `   - ${p.message}`).join("\n")}\n`));
      r = { ...r, openProblems: problems };
      break;
    }
    io.write(style.dim(`  Self-check: ${problems.length === 1 ? "1 thing" : `${problems.length} things`} to fix (round ${round + 1} of ${rounds}):\n${problems.map((p) => `   - ${p.message}`).join("\n")}\n`));
    const note = `[${SELF_CHECK}] ${d.reviewMessage ? d.reviewMessage(problems) : `A check of your work found:\n${problems.map((p, i) => `${i + 1}. ${p.message}`).join("\n")}\nFix these in the files themselves, then reply with what you changed.`}`;
    r = await turnOnce(dd, history, note, io);
    usage.input += r.usage.input; usage.output += r.usage.output;
  }
  return { ...r, usage };
}

async function turnOnce(d: ChatDeps & { collect?: Map<string, ReviewCall> }, history: ModelMessage[], userText: string, io: TerminalIO): Promise<TurnResult> {
  if (!d.resume) history.push({ role: "user", content: userText });
  let text = "";
  const usage = { input: 0, output: 0 };
  let shownAnything = false;
  const primaryName = (d.agent as { model: { modelId?: string } }).model.modelId ?? "the model";
  const state: { level: number; lastError?: unknown } = { level: 0 };
  const chain = fallbacksOf(d);
  const modelName = () => (state.level > 0 ? chain[state.level - 1].modelId : primaryName);
  const label = d.label ?? "";
  const shown = new Set<string>();
  if (label) io.write(label);
  let declined = false;
  const turnOutcomes: { toolName: string; ok: boolean }[] = [];
  let stillToWrite: string | null = null; // pages the last save_site said are missing
  const announced = d.grants ? announcedFor(d.grants) : new Set<string>();
  let atLabel = !!label; // only the label is on the current line
  for (let round = 0; round < MAX_APPROVAL_ROUNDS; round++) {
    let error: string | null = null;
    state.lastError = undefined;
    const roundStart = history.length;
    let errorKind: ModelErrorKind | undefined;
    const base = d.newLogger();
    const warnings: string[] = [];
    const logger: RunLogger = {
      event: (type, payload) => {
        const pl = payload as { toolCallId?: string; toolName?: string; input?: unknown; output?: unknown; error?: unknown };
        if (d.collect && pl?.toolCallId && (type === "tool-call" || type === "tool-result" || type === "tool-error")) {
          const c = d.collect.get(pl.toolCallId) ?? { name: pl.toolName ?? "", input: undefined as unknown, output: null as string | null, error: null as string | null };
          if (type === "tool-call") c.input = pl.input;
          if (type === "tool-result") c.output = outputText(pl.output);
          if (type === "tool-error") c.error = String(pl.error);
          d.collect.set(pl.toolCallId, c);
        }
        if (type === "unverified-claim") warnings.push((payload as { message?: string })?.message ?? "The agent claims something it didn't do.");
        if (type === "tool-result" || type === "tool-error") {
          turnOutcomes.push({ toolName: (payload as { toolName: string }).toolName, ok: type === "tool-result" });
          const left = type === "tool-result" ? /STILL TO WRITE: (.+?)\.(?:\s|\\n|"|$)/.exec(JSON.stringify((payload as { output?: unknown }).output ?? ""))?.[1] : undefined;
          if (type === "tool-result" && /save_site$/.test((payload as { toolName: string }).toolName)) stillToWrite = left ?? null;
        }
        base.event(type, payload);
      },
      finish: (p) => base.finish(p),
    };
    const stall = new AbortController();
    const signal = d.abortSignal ? AbortSignal.any([d.abortSignal, stall.signal]) : stall.signal;
    let lineOpen = atLabel;
    // The waiting line: redrawn in place in a terminal, printed now and then otherwise.
    let status = "";
    const clearStatus = () => {
      if (!status) return;
      io.write(`\r\x1b[2K${atLabel ? label : ""}`);
      status = "";
    };
    const showStatus = (s: string) => {
      if (io.live) {
        if (lineOpen && !atLabel && !status) { io.write("\n"); lineOpen = false; }
        io.write(`\r\x1b[2K${atLabel ? label : ""}${style.dim(s)}`);
        status = s;
      } else {
        newline();
        io.write(style.dim(`  (${s})\n`));
      }
    };
    const newline = () => { clearStatus(); if (lineOpen) { io.write("\n"); lineOpen = false; atLabel = false; } };
    const say = (s: string) => { newline(); io.write(s); };
    const model = retryingModel(d, state, {
      retry: (e, n, of, wait, first) => {
        const kind = modelErrorKind(e);
        const why = kind === "limit" ? "hit a rate limit" : "is busy";
        if (first) logger.event("model-retry", { model: modelName(), attempt: n, of, waitMs: wait, error: (e as Error)?.message?.split("\n")[0] ?? String(e) });
        const msg = `${modelName()} ${why}. Trying again (${n} of ${of}) in ${Math.ceil(wait / 1000)}s… Ctrl+C stops`;
        if (io.live) showStatus(msg); else if (first) say(style.dim(`  (${msg})\n`));
        lastOutput = lastPart = Date.now();
      },
      switched: (from, to) => {
        logger.event("model-retry", { model: to.modelId, switchedFrom: from });
        say(style.yellow(`  ${from} is still busy, so this answer continues on ${to.modelId}.`) + style.dim(" (Type /wait to stay on the stronger model next time.)\n"));
        to.onSwitch?.();
      },
    });
    let stepMessages: ModelMessage[] = [];
    const r = runAgent({
      model, agent: d.agent, skills: d.skills, preload: d.preload, tools: d.tools, approvalRequired: d.approvalRequired,
      messages: [...history], logger, approvalSecret: d.approvalSecret, isActionTool: d.isActionTool, abortSignal: signal,
      maxRetries: 0,
      onStepMessages: (m) => { stepMessages = m; },
    });
    const requests: { approvalId: string; toolName: string; input: unknown }[] = [];
    // Never wait in silence: say so while the model takes long.
    const started = Date.now();
    let lastOutput = Date.now();
    let lastPart = Date.now();
    const waitMs = d.waitNoticeMs ?? 15_000;
    const stallMs = d.stallMs ?? 180_000;
    let thinking = false;
    const timer = setInterval(() => {
      if (Date.now() - lastPart >= stallMs && !stall.signal.aborted) stall.abort();
      const quiet = Date.now() - lastOutput;
      if (io.live) {
        if (quiet < 1_500 || (status && !status.startsWith("working") && !status.startsWith("thinking") && quiet < waitMs)) return;
        showStatus(`${thinking ? "thinking" : "working"}… ${Math.round((Date.now() - lastPart) / 1000)}s${quiet >= waitMs ? ` (waiting for ${modelName()}, Ctrl+C stops)` : ""}`);
        return;
      }
      if (quiet < waitMs) return;
      showStatus(`still waiting for ${modelName()}… Ctrl+C stops`);
      lastOutput = Date.now();
    }, Math.min(waitMs, 1_000));
    const stalledMessage = () => `No answer from ${modelName()} for ${Math.round(stallMs / 1000)} seconds, so this message was stopped. The service may be overloaded or your free quota used up: try again in a minute, or another model with proofhand edit <agent> --model provider:model`;
    let finishReason = "";
    try {
      for await (const part of r.stream) {
        lastPart = Date.now();
        switch (part.type) {
          case "text-delta":
            if (!part.text) break;
            clearStatus();
            io.write(part.text);
            lastOutput = Date.now();
            shownAnything = true;
            thinking = false;
            lineOpen = !part.text.endsWith("\n");
            atLabel = false;
            break;
          case "reasoning-start":
            thinking = true;
            if (!io.live && !shown.has("thinking")) { say(style.dim("  (thinking…)\n")); shown.add("thinking"); }
            break;
          case "finish-step":
            finishReason = part.finishReason;
            break;
          case "abort":
            error = stall.signal.aborted ? stalledMessage() : "Stopped.";
            break;
          case "tool-call":
            shownAnything = true;
            say(style.dim(d.details ? `  → ${part.toolName} ${brief(part.input)}\n` : `  · ${describeToolCall(part.toolName, part.input)}\n`));
            lastOutput = Date.now();
            break;
          case "tool-result": {
            if (d.details) say(style.dim(`  ✓ ${part.toolName}: ${brief(part.output, 120)}\n`));
            const h = resultHighlight(part.output);
            if (h && !shown.has(h)) { shown.add(h); say(style.green(`  ${h}\n`)); }
            lastOutput = Date.now();
            break;
          }
          case "tool-error":
            say(style.yellow(`  ✗ ${d.details ? part.toolName : describeToolCall(part.toolName, part.input)}: ${brief(String(part.error), 200)}\n`));
            lastOutput = Date.now();
            break;
          case "tool-approval-request":
            if (!part.isAutomatic) requests.push({ approvalId: part.approvalId, toolName: part.toolCall.toolName, input: part.toolCall.input });
            break;
          case "error":
            error = explainModelError(state.lastError ?? part.error, d.agent as never);
            errorKind = modelErrorKind(state.lastError ?? part.error);
            break;
        }
      }
      newline();
      text = await r.text;
      history.push(...(await r.responseMessages));
      const u = await r.totalUsage;
      usage.input += u.inputTokens ?? 0;
      usage.output += u.outputTokens ?? 0;
    } catch (e) {
      if (!error) { // keep the provider's own error over the SDK's follow-up one
        if (state.lastError) e = state.lastError;
        error = stall.signal.aborted ? stalledMessage() : d.abortSignal?.aborted ? "Stopped." : explainModelError(e, d.agent as never);
        errorKind = stall.signal.aborted || d.abortSignal?.aborted ? "stopped" : modelErrorKind(e);
      }
    } finally {
      clearInterval(timer);
      clearStatus();
    }
    void started;
    if (!error && requests.length === 0 && !shownAnything && !text.trim()) {
      errorKind = "empty";
      error = finishReason === "content-filter" ? `${modelName()} blocked this answer (a safety filter). Try rewording the message.`
        : finishReason === "length" ? `${modelName()} hit its output limit before answering. Try a shorter request, or another model.`
        : `${modelName()} sent back an empty answer${finishReason ? ` (finish reason: ${finishReason})` : ""}. Try again, or try another model with: proofhand edit <agent> --model provider:model`;
    }
    if (error) {
      logger.finish({ status: "error", steps: 0, inputTokens: usage.input, outputTokens: usage.output, error }); // no-op if the run already finished
      newline();
      if (error === "Stopped.") errorKind = "stopped";
      io.write(error === "Stopped." ? style.yellow("Stopped.\n") : style.red(`Error: ${error}\n`));
      // Keep what was already done (tool results included) so the next try carries on from there.
      const done = stepMessages.filter((m) => !history.includes(m));
      const resumable = (done.length > 0 || history.length > roundStart) && (errorKind === "busy" || errorKind === "limit" || errorKind === "stopped" || errorKind === "other");
      if (resumable) history.push(...done);
      return { text, error, errorKind, usage, resumable };
    }
    if (requests.length === 0 && finishReason === "tool-calls") {
      // The loop stopped at the agent's step limit while the model still wanted tools.
      const max = (d.agent as { maxSteps?: number }).maxSteps;
      newline();
      io.write(style.yellow(`Paused after ${max ?? "the"} steps, this agent's limit for one message. Press Enter to carry on, or raise it with: proofhand edit <agent> --max-steps 100\n`));
      return { text, error: null, errorKind: "steps", usage, resumable: true };
    }
    if (requests.length === 0) {
      const w = falseSaveWarning(text, turnOutcomes, d)
        ?? (stillToWrite && /\b(done|finished|complete|ready|all (?:the |five |four |six )?pages)\b/i.test(text) ? `The agent says the site is done, but the last site check still lists pages to write: ${stillToWrite}. Press Enter or ask it to carry on.` : null);
      // Missing files are the most useful thing to say, so they replace the runtime's general warning.
      if (w && (!warnings.length || w.includes("isn't there") || w.includes("aren't there"))) { warnings.length = 0; warnings.push(w); base.event("unverified-claim", { message: w }); }
    }
    for (const w of warnings) { newline(); io.write(style.yellow(`  Check this: ${w}${/isn't there|aren't there/.test(w) ? "" : " Nothing may have been saved."}\n`)); }
    if (requests.length === 0) return { text, error: null, usage };

    const responses = [];
    for (const q of requests) {
      const what = describeToolCall(q.toolName, q.input);
      const extra = d.details ? ` ${brief(q.input, 4000)}` : pathsIn(q.input) ? "" : ` ${approvalSummary(q.input)}`;
      const question = `${style.bold("Allow")} ${what}?${extra} ${style.dim(`[${q.toolName}]`)}`;
      let approved: boolean;
      let reason: string | undefined;
      const already = declined ? null : d.grants?.allowed(q.toolName, q.input);
      const folder = already || declined ? null : d.grants?.offer(q.toolName, q.input);
      if (declined) {
        // One "no" covers the rest of this answer: the agent shouldn't go on asking in other ways.
        approved = false;
        reason = DECLINED;
        io.write(style.dim(`  · Not asked: ${what} (you said no in this answer)\n`));
      } else if (already) {
        approved = true;
        if (!announced.has(already)) { announced.add(already); io.write(style.dim(`  · Allowed without asking from now on in ${already}/ (this chat only)\n`)); }
      } else if (folder && io.approve) {
        const a = await io.approve(question, folder);
        approved = a !== "no";
        if (a === "folder") { d.grants!.grant(q.toolName, q.input); announced.add(folder); }
      } else {
        approved = await io.confirm(question);
      }
      if (!approved && !declined) { declined = true; reason = DECLINED; }
      d.onDecision?.({ toolName: q.toolName, input: q.input, approved });
      responses.push({ type: "tool-approval-response" as const, approvalId: q.approvalId, approved, ...(reason ? { reason } : {}) });
    }
    history.push({ role: "tool", content: responses });
    atLabel = false;
  }
  io.write(style.yellow("Stopped: too many approval rounds in one turn.\n"));
  return { text, error: "too many approval rounds", usage };
}
