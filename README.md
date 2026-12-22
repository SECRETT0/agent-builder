# Agent Builder

A local-first, single-user prototype for building AI agents from three parts:

- **A model** from Anthropic, OpenAI, Google Gemini, xAI Grok, Mistral, Groq, DeepSeek or OpenRouter, or a local one through Ollama or any OpenAI-compatible server (LM Studio, llama.cpp, vLLM, LocalAI, Jan), all through the [Vercel AI SDK](https://ai-sdk.dev).
- **Skills**: folders of markdown instructions the agent loads only when it needs them.
- **Connections**: [MCP](https://modelcontextprotocol.io) servers whose tools the agent can call, switched on or off per tool, with approval required for anything that writes.

Everything runs on your machine. There is no auth and no deployment story: it is meant for one person tinkering locally.

## Setup

Requires Node.js 20.9 or newer.

```bash
npm install
cp .env.example .env.local   # add the keys for the providers you use
npm run dev                  # http://127.0.0.1:3000
```

On first start the app creates `data/agent-builder.db` and seeds an example:

- the **summarize-webpage** skill (`skills/summarize-webpage/`)
- a **filesystem** connection: the official MCP filesystem server, limited to `./sandbox`
- a **Page Summarizer** agent that uses both (Claude Sonnet 5.5 by default; switch it to any provider in its edit form)

Try: *"Summarize example-article.html, then save the summary."* Saving asks for your approval in the chat.

### Bundled skills

Attach any of these to an agent in its edit form. They work with the filesystem connection, and `sandbox/examples/` has a file to try each one on.

| Skill | What it does | Try it on |
|---|---|---|
| summarize-webpage | Short brief with key points from a page or saved HTML/text | `example-article.html` |
| meeting-notes | Summary, decisions, action items with owners, open questions | `examples/meeting-transcript.txt` |
| proofread | Fixes spelling and grammar, keeps the author's voice, lists changes | `examples/letter-with-typos.txt` |
| draft-email | Email with subject line from bullet points, in the tone you ask for | any bullet points |
| todo-list | Keeps `todo.md`: add, complete, remove and list tasks | "add: renew passport by 2027-02-01" |
| organize-files | Proposes a tidier folder layout, moves files only after you agree | `examples/inbox/` |
| extract-data | Pulls records out of messy text into a table, CSV or JSON | `examples/contacts-messy.txt` |
| explain-code | Explains a source file top down and flags likely bugs | any file in the sandbox |
| compare-files | Explains what changed in meaning between two versions | `examples/contract-v1.md` and `contract-v2.md` |

They are written for small local models: short numbered steps, exact tool names, and explicit rules against inventing facts. They have been checked for valid format, not run against real models.

`npm test` runs the test suite. `npm run seed` re-creates the example connection and agent if you deleted them.

API keys live only in `.env.local`. They are read on the server and never stored in the database or sent to the browser; the UI only learns whether each provider has a key.

## Providers

| Provider | Key in `.env.local` | Notes |
|---|---|---|
| Anthropic | `ANTHROPIC_API_KEY` | |
| OpenAI | `OPENAI_API_KEY` | |
| Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` | |
| xAI Grok | `XAI_API_KEY` | |
| Mistral | `MISTRAL_API_KEY` | |
| Groq | `GROQ_API_KEY` | Hosts open models (gpt-oss, Llama, Qwen, Kimi) |
| DeepSeek | `DEEPSEEK_API_KEY` | |
| OpenRouter | `OPENROUTER_API_KEY` | One key, hundreds of models; type any id from openrouter.ai/models |
| Ollama | none | `OLLAMA_BASE_URL`, default `http://localhost:11434/api` |
| OpenAI-compatible | optional `OPENAI_COMPATIBLE_API_KEY` | `OPENAI_COMPATIBLE_BASE_URL`, default `http://localhost:1234/v1` (LM Studio) |

The model lists in the agent form are suggestions taken from each provider's docs and the AI SDK's model catalog in December 2026; you can type any model id the provider accepts. Installed Ollama models and the models an OpenAI-compatible server reports appear on the Models page automatically. Offline mode accepts the two local providers when their address is on this computer.

What's tested: every provider builds a model when its key is set and names the missing key otherwise, and the OpenAI-compatible path ran a full tool call against a local stand-in server. No real call was made to any cloud provider, so a model id that a provider has since renamed will only show up as an error in chat.

To add another provider: install its AI SDK package, add an entry to `PROVIDERS` in `src/lib/providers.ts`, and add its id to `ProviderId` in `src/lib/types.ts`, and add a `case` to `getModel()` in `src/lib/models.ts`. Form validation and the UI pick it up from the catalog.

## Add a skill

In the UI: **Skills → New skill**. Or on disk:

```
skills/
  my-skill/
    SKILL.md        # required
    templates/…     # optional extra files
```

`SKILL.md` starts with YAML frontmatter:

```markdown
---
name: my-skill            # lowercase-kebab-case, must equal the folder name
description: When to use this skill. This line is all the agent sees up front.
---
# Instructions
…
```

Only `name` and `description` go into the system prompt. The agent calls `load_skill` to get the full instructions, and `read_skill_file` to read extra files. Broken skills are listed with their error on the Skills page instead of being silently skipped.

## Add an MCP server

**Connections → Add an MCP server**, then **Test**. Test starts the server, lists its tools and caches them for the agent form. If it fails, the error and the server's stderr are shown.

- **stdio**: a command and arguments, run from the project folder. Example: `npx` with args `-y`, `@modelcontextprotocol/server-everything`.
- **Streamable HTTP**: a URL, plus optional headers.

Put secrets in `.env.local` and reference them as `${VAR}` in env values or headers. A literal token typed into the form is moved to `.env.local` automatically (see Security).

Then open an agent, tick the connection and set each tool's **Enabled** and **Ask first** toggles. Tools are prefixed with the connection name, e.g. `filesystem__write_file`.

## Connectors

`src/lib/connector-catalog.ts` is a list of ready-made MCP connectors, kept as plain data. Each entry says what it does, who maintains it, what it needs from you, and where its documentation is.

| Category | Connector (what it needs) |
|---|---|
| Google | `google-sheets` (your own app, then sign in), `google-docs` (your own app, then sign in), `google-slides` (your own app, then sign in), `google-drive` (your own app, then sign in), `gmail` (your own app, then sign in), `google-calendar` (your own app, then sign in), `google-tasks` (your own app, then sign in), `google-contacts` (your own app, then sign in) |
| Microsoft | `outlook` (Microsoft sign-in), `outlook-calendar` (Microsoft sign-in), `excel` (Microsoft sign-in), `onedrive` (Microsoft sign-in), `microsoft-todo` (Microsoft sign-in), `microsoft-teams` (Microsoft sign-in), `microsoft-learn` (nothing) |
| Websites | `webflow` (sign in), `wix` (sign in), `framer` (sign in), `wordpress-com` (sign in), `squarespace` (sign in), `lovable` (sign in), `duda` (sign in), `hostinger` (sign in), `netlify` (sign in), `godaddy` (nothing), `shopify-dev` (nothing) |
| Work | `notion` (sign in), `linear` (sign in), `atlassian` (sign in), `clickup` (sign in), `todoist` (sign in), `airtable` (sign in), `miro` (sign in), `calendly` (sign in), `monday` (key), `asana` (your own app, then sign in), `slack` (your own app, then sign in), `dropbox` (your own app, then sign in), `box` (your own app, then sign in), `zapier` (key) |
| Marketing | `hubspot` (your own app, then sign in), `intercom` (sign in), `intercom-eu` (sign in), `canva` (your own app, then sign in), `typeform` (sign in), `jotform` (sign in), `buffer` (sign in), `resend` (sign in), `ahrefs` (sign in) |
| Payments | `stripe` (sign in), `square` (sign in) |
| Developer | `github` (key), `gitlab` (sign in), `sentry` (sign in), `cloudflare` (sign in), `posthog` (sign in), `huggingface` (nothing), `context7` (nothing), `deepwiki` (nothing), `playwright` (nothing), `chrome-devtools` (nothing) |
| Data | `supabase` (sign in), `neon` (sign in), `prisma` (sign in), `sql-database` (key), `mongodb` (key) |
| Search | `exa` (nothing), `tavily` (key), `firecrawl` (nothing), `brave-search` (key) |
| Local | `files` (nothing), `memory` (nothing) |

- **Sign in**: a login page opens in your browser and returns to `http://localhost:41733/oauth/callback`. Nothing else to set up.
- **Your own app, then sign in**: the service only accepts registered apps, so you create one there first (its steps are in the entry) and enter its client ID and secret. Google works this way; one Google app covers all eight Google connectors.
- **Microsoft sign-in**: the Microsoft 365 connectors use a community server by Softeria. Run the `--login` command in the entry's steps once. Microsoft's own mail server needs a company tenant, an administrator and Copilot billing, so it isn't listed.
- **Key**: paste a key or token; it is moved to `.env.local`.

A connector becomes an ordinary connection, so tool pinning, approvals and offline mode apply to it. Servers started with `npx` are pinned to an exact version and run without the OS sandbox unless you turn it on.

**What's tested.** All the connectors that run on your computer were started and listed their tools, without a real account. The sign-in was tested against a local stand-in: registration, your own app, refresh, revocation, timeouts and forged callbacks. The real Notion and Linear servers accepted the app and offered their login page, and GitHub's server answered. **No hosted service was signed in to with a real account.** Their addresses and rules come from the official MCP registry and vendor documentation, December 2026, and a service may still refuse an app it doesn't know.

**Left out on purpose.** Figma and Vercel only let in apps they have approved or that publish an identity document online, which this project doesn't yet. Shopify's store server is available on request only. PayPal's published addresses disagree with each other.

## Architecture

```
src/lib/
  types.ts          Agent, Connection, Run shapes
  db.ts, repo.ts    SQLite schema (better-sqlite3) and plain query functions
  skills.ts         SKILL.md parsing, validation, list/read/write on disk
  mcp.ts            MCP client: connect (stdio | HTTP), list tools, test, process-wide pool
  connector-catalog.ts  Ready-made connectors as data, and catalogConnection() to turn one into a connection
  oauth.ts          Browser sign-in for hosted servers; oauth-provider.ts and oauth-store.ts keep and refresh tokens
  mcp-tools.ts      MCP tools -> AI SDK dynamic tools, per-agent toggles, approval list
  tool-policy.ts    Default policy: tools not annotated read-only ask first
  agent-runtime.ts  System prompt, skill tools, and the agent loop (runAgent)
  models.ts         Provider -> AI SDK model (server only)
  text-tool-calls.ts  Recovers tool calls a model wrote as text
  claims.ts         Flags "done" claims no successful tool call backs
  probe.ts          Model capability probe (Models page)
  replay.ts         Test cases from chats, replay with recorded tool results, call diff, cost
  offline.ts, egress.ts   Offline-mode rules and the outbound-request guard (src/instrumentation.ts)
  approval-log.ts   HMAC hash chain of approve/deny decisions
  plugin.ts, zip.ts Agent Plugins export/import (agent-plugins.org 1.1) and .zip download
  agent-mcp-server.ts  Serves one agent as an MCP server (scripts/mcp-serve.ts)
  agent-tools.ts    Assembles an agent's skills and trusted MCP tools (chat and replay)
src/app/
  api/agents/[id]/chat/route.ts   One chat turn = one run
  actions.ts                      Server actions for the forms
  agents/ skills/ connections/ runs/   Pages
```

A chat turn works like this. The browser (`useChat`) posts the conversation to the chat route. The route loads the agent, its skills and connections, connects to each MCP server (kept alive between turns), and builds one tool set: `load_skill`, `read_skill_file` and the enabled MCP tools. `runAgent` makes a single `streamText` call. The AI SDK runs the tool loop, and `stopWhen: isStepCount(maxSteps)` caps the steps. Tools marked "ask first" use the AI SDK's `toolApproval`. The call pauses, the UI shows Approve and Deny, and the decision is sent back as the next request. Approvals are HMAC-signed (`TOOL_APPROVAL_SECRET`, or a generated `data/.approval-secret`), so a crafted chat history can't approve its own write. Every step, tool call, result, error and token count is written to the `runs` and `run_events` tables, which the Runs page reads. The conversation is saved so a reload keeps it.

## Take an agent elsewhere

**Export as an Agent Plugin.** On an agent's edit page, "Export to folder" writes `exports/<name>/` in the [Agent Plugins 1.1](https://agent-plugins.org/specification) layout, and "Download .zip" gives the same folder zipped. It contains `plugin.json`, the agent's skills under `skills/`, and its connections in `mcp.json`. Other plugin-aware clients load the skills and MCP servers. The spec has no place for a system prompt, model or per-tool settings, so those go in `plugin.json` under `extensions["io.github.secrett0.agent-builder"]`, which other clients ignore. Secrets are never exported: env values and headers that refer to `.env.local` are left out, with a warning.

**Import a plugin.** On the Agents page, "Import plugin" takes the path of an unzipped plugin folder. Skills are copied into `skills/` (an existing skill with different content is not overwritten), MCP servers become connections, and if the plugin came from Agent Builder the agent is recreated. `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` are expanded. Unsupported parts are reported rather than guessed at: legacy SSE servers, a stdio `cwd`, and hooks are skipped. Imported servers don't run until you test or use them, and they're pinned on first use like any other connection.

**Call an agent from another MCP client.** The edit page also shows a config block for Claude Code, Cursor or any client that runs stdio servers:

```json
{ "mcpServers": { "page-summarizer": {
  "command": "/path/to/agent-builder/node_modules/.bin/tsx",
  "args": ["--conditions=react-server", "/path/to/agent-builder/scripts/mcp-serve.ts", "Page Summarizer"] } } }
```

The agent appears as one tool, `ask_page_summarizer`, that takes a task and returns the final answer. Each call is a fresh one-turn conversation, logged on the Runs page. Tools that ask first are never run this way, because there's nobody to approve them; the model is told so. Offline mode applies here too.

Tested: export, import and the zip with unit tests and in the browser; the MCP server with an in-memory client and over real stdio against the sandboxed filesystem server and a stand-in for Ollama. Not tested: importing plugins made by other tools, and the config inside Claude Code or Cursor themselves.

## Reliability with local models

Small and local models fail in a few predictable ways. Agent Builder handles four of them:

- **Loops.** If the model calls the same tool with the same arguments 3 times in one turn, the next step is forced to answer in text, and the run log records `loop-detected`.
- **Tool calls written as text.** Some models print `<tool_call>{...}</tool_call>`, a bare JSON object, or `[TOOL_CALLS]` instead of using the tool-calling API. These are parsed back into real tool calls (still subject to approval) and logged as `tool-call-repaired`.
- **Claimed success.** If the final answer says it saved, wrote or created something, but no writing tool succeeded in that turn, the chat shows an "Unverified" note and the run log records `unverified-claim`. This is a keyword check, so it can miss claims and occasionally flag honest ones.
- **Which model can drive which agent.** The Models page lists your installed Ollama models and the configured cloud models. "Run probe" gives a model four short scripted tasks with fake tools (one call, no call needed, a two-step chain, typed arguments) and records the score. The agent form shows the score for the selected model. Four tasks is a smoke test, not a benchmark. **The probes have only been checked against a scripted stand-in for Ollama, not against real models.**

## Tests and replay

Press **Save as test** in a chat to keep it as a test case: the user's turns, every tool call with its result, the token count and a hash of each attached skill. On the Tests page, pick a model and press **Replay**. Each turn runs again through the normal agent loop, then the page lines up the recorded tool calls against the new ones (same, different input, not called, new call) and shows tokens and estimated cost. Enter prices per million tokens on the Models page to see costs; nothing is priced by default.

Replay doesn't change anything. A call that matches the recording (same tool, same input) gets the recorded result. Other calls to read-only tools run live. Calls to tools that ask first are never run; the model gets an error saying so. Skill reads always run live, so if you edit a skill and replay, the new version is used and the result says the skill changed since recording.

Limits: matching is exact, so a model that writes the same path differently gets a "different input" row and no recorded result. Live read-only calls can see files that changed since recording. Replay has been tested with a scripted model and a stand-in for Ollama, not with real models.

## Security

Agent Builder has no login. Anyone who can reach it can run your agents with your API keys and your MCP servers. So:

- **It only listens on your own computer.** `npm run dev` and `npm start` bind to `127.0.0.1`, so other devices on your network can't connect. Don't change this with `-H 0.0.0.0`, or put it behind a tunnel or reverse proxy, unless you add authentication first.
- **The chat API refuses requests from other websites.** It rejects requests whose `Host` isn't a loopback name (this blocks DNS rebinding) and requests whose `Origin` isn't the app's own page. Next.js applies its own origin check to the form actions.
- **stdio MCP servers run as you, unless you sandbox them.** A connection is a command your machine will execute. Tick "Run this server in an OS sandbox" on a connection to contain it. On Linux this uses [bubblewrap](https://github.com/containers/bubblewrap) (`sudo apt install bubblewrap`): the filesystem is read-only, your home folder is hidden except this project, `.env.local` and `data/` are hidden, only the listed paths are writable, and the network is cut unless you allow it. This is covered by tests on Linux, including a server that is configured to allow `/` but still cannot write outside its writable path. On macOS it uses `sandbox-exec` with an equivalent profile; Apple has deprecated `sandbox-exec` and **this profile has not been tested on a Mac**. Windows is not supported: a sandboxed connection refuses to start there rather than run unprotected. Without the sandbox, only add servers you trust.
- **Approval depends on how a server labels its tools, so the labels are pinned.** Tools that a server marks `readOnlyHint: true` run without asking. The first time Agent Builder sees a connection's tools it records a SHA-256 fingerprint of each one (name, description, input schema, annotations). If a server later changes any of that, or adds a tool, the tool is withheld from every agent until you review the before/after on the Connections page and accept it. This stops a server from quietly relabelling a writing tool as read-only or slipping instructions into a description. Pinning can't catch a server that lies from the start, so for servers you don't fully trust, tick "Ask first" on every tool.
- **No telemetry, and an offline mode you can check.** Agent Builder sends no telemetry, and the npm scripts set `NEXT_TELEMETRY_DISABLED=1` for Next.js. The Privacy page lists every host the server has sent a request to (model providers and HTTP connections go through `fetch`, which is wrapped at startup). Turn on **offline mode** there and agents refuse to run unless the model is Ollama on this computer, HTTP connections point at this computer, and every stdio connection runs in the sandbox with network off; any other outbound `fetch` from the server is refused. Limits: the guard can't see child processes (that's what the sandbox is for) or code using `node:http` directly, and `next dev` itself asks registry.npmjs.org for newer Next.js versions (you'll see it in the list; `npm run build && npm start` doesn't do this).
- **Approvals are logged in a tamper-evident chain.** Each approve or deny is stored with an HMAC over the entry and the previous entry's hash, keyed by the approval secret. The Privacy page verifies the chain and shows the first broken entry if anything was edited, removed or reordered. Someone who can read `data/.approval-secret` (or `TOOL_APPROVAL_SECRET`) can rebuild the whole chain, so this detects tampering by anyone else, not by you or by malware running as you.
- **Secrets stay out of the database.** Provider keys live in `.env.local`. If you paste a token into a connection's env or headers (anything named like `*_TOKEN`, `*_KEY`, `Authorization`, or shaped like `sk-…`, `ghp_…`, `Bearer …`), it is moved to `.env.local` on save as `AB_<CONNECTION>_<KIND>_<NAME>` and the connection stores only the `${VAR}` reference. Older databases are cleaned the same way at startup. `.env.local` is still a plaintext file (mode 600), not an OS keychain. Sign-in tokens for hosted servers are in `data/oauth/`, also plaintext with mode 600, one file per connection and only ever sent to the address they were issued for. `data/` and `.env*.local` are git-ignored.

## Known limitations

- **Live model calls are not covered by tests.** The loop is tested with a mocked model, and the full UI flow was checked against a scripted stand-in for Ollama's API. Real Anthropic, OpenAI and Ollama calls depend on your keys and models.
- **Small local models are unreliable at tool calling.** If an Ollama model ignores tools, try a larger one.
- **Tool lists are refreshed from the server at the start of each chat turn.** Toggles for tools that disappear are ignored, and new tools follow the default policy.
- **Assistant text is shown as plain text,** without markdown rendering.
- **One conversation per agent at a time.** "New chat" starts a fresh one; older ones stay in the database but there is no history browser.

## License

MIT
