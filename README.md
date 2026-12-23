# Proofhand

Build AI agents in your terminal from three parts:

- **A model** from Anthropic, OpenAI, Google Gemini, xAI Grok, Mistral, Groq, DeepSeek or OpenRouter, or a local one through Ollama or any OpenAI-compatible server (LM Studio, llama.cpp, vLLM, LocalAI, Jan), all through the [Vercel AI SDK](https://ai-sdk.dev).
- **Skills**: folders of markdown instructions the agent loads only when it needs them.
- **Connections**: [MCP](https://modelcontextprotocol.io) servers whose tools the agent can call, each tool set to run, ask first, or off.

There is no website or app. You clone this repository, and everything (creating agents, chatting, approving actions, checking logs) happens through plain commands. Data stays on your computer.

## Start

### 1. Install Node.js and Git (once)

Proofhand runs on [Node.js](https://nodejs.org) 24 or newer (22 works, with an npm warning about the bundled file server) and is downloaded with [Git](https://git-scm.com/downloads).

**Windows:** open **Command Prompt** (press the Windows key, type `cmd`, press Enter) and run:

```
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

No winget? Download the LTS installer from https://nodejs.org and Git from https://git-scm.com/download/win, and keep the default options.

**Mac:** install Node.js LTS from https://nodejs.org. Git comes with the Xcode command line tools: run `xcode-select --install` in Terminal.

**Linux:** install Node.js from https://nodejs.org/en/download (or your distribution's `nodejs` package, if it's 22 or newer) and `git` from your package manager.

**Then close the terminal and open a new one**, so it finds the new programs. Check with `node --version` (it should say v24 or higher) and `git --version`.

On Windows, use **Command Prompt** rather than PowerShell: PowerShell's default security setting can block `npx` with an error about running scripts. If you prefer PowerShell, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

### 2. Run it

In the new terminal:

```bash
npx github:SECRETT0/agent-builder
```

The first time, it asks which AI model you want, opens the page where you get a key, checks the key and saves it, then asks you to name your agent and pick its skills, and starts a chat. That's the whole setup. After that, the same one command opens a chat with your agent (it asks which if you have several). Other commands go after it, e.g. `npx github:SECRETT0/agent-builder doctor`.

To type just `proofhand`, install it once: `npm install -g github:SECRETT0/agent-builder` (if you installed it globally before the rename, first run `npm uninstall -g agent-builder`). The rest of this page writes commands that way.

Your agents, keys and files live in `~/.proofhand` (`C:\Users\<you>\.proofhand` on Windows), so updates never touch them. If you used it before it was called Proofhand, it keeps using your existing `~/.agent-builder` folder. Set `PROOFHAND_HOME` (or the older `AGENT_BUILDER_HOME`) to keep them somewhere else. Keys are in `.env.local` in that folder, never in the database.

You still need either an API key from a model provider (Google Gemini and Groq have free tiers) or a computer that can run a local model with [Ollama](https://ollama.com).

**Something wrong?** `proofhand doctor` checks Node, your keys, each agent and each connection, and says what to type or install to fix it.

**Working on Proofhand itself:** `git clone`, `npm install`, then `npm run cli -- <command>` in the folder. A clone that already has a `data/` folder keeps using it.

**Windows notes.** The OS sandbox for local servers isn't available on Windows, so `sandbox … on` makes a server refuse to start, and offline mode only accepts HTTP connections to this computer (stdio servers need the sandbox). Everything else works the same. If installing fails while building better-sqlite3, install the current Node.js LTS.

**Free tiers.** Free keys (Gemini, Groq) have per-minute and daily limits and leave out some models. When you hit one, the chat says which and what to do, usually wait a minute or `proofhand edit <agent> --model …` to another model.

## Quick start

```bash
proofhand                     # chat with your agent (setup on the first run)
proofhand new                 # another agent: name it and pick its skills
proofhand chat "My agent"     # chat with a particular one
```

**Main skills** are what you pick. Each brings the connectors it needs, so there's nothing else to set up:

| Main skill | What it does |
|---|---|
| `website-building` | Builds a small site in `./sandbox`, checks it in a browser and fixes it |
| `writing` | Writes and rewrites articles, blog posts, newsletters and web copy in your voice, then edits them |
| `marketing-campaigns` | Plans a campaign and writes everything it needs, in the order it goes out |
| `deep-research` | Researches a question across many sources and writes a cited report ending in a recommendation, as a PDF (Exa search, no account needed) |
| `data-analysis` | Analyses CSV, Excel or JSON files and writes a report, charts and an Excel file whose numbers can be rechecked |

**Microskills** are the small single-task skills (proofread, meeting-notes, todo-list, …); add any of them, or another main skill, with `proofhand edit "My agent" --add-skill <name>`. `proofhand skills` lists both. Without questions: `proofhand new deep-research,writing --name Helper`. To choose the model, microskills and connections yourself: `proofhand new --custom`.

In a chat, anything that changes files or data stops and asks `Allow Write file notes.txt? [files__write_file] [y/N]`. Tools are shown in plain words; `/details` (or `chat --details`) shows their inputs and results. Type `/save-test` to keep the conversation as a test, `/new` to start over, `/exit` to quit. Ctrl+C stops an answer.

To try all five main skills in one go: `proofhand try-skills` (or `--model google:gemini-3.1-flash-lite`, `--only writing,data-analysis`). It runs each skill's sample request once, using the sample files in `sandbox/examples`. Model requests are spaced 7 seconds apart (`--pace`), with at most 120 in all (`--max-requests`), to stay inside free limits. Changes inside `sandbox/` are allowed without asking, after you confirm once at the start. Two sets of jobs: each skill's sample request (`--set samples`, the default) and five fresh jobs the skills weren't written against (`--set fresh`, or `--set all` for both). `--only writing` runs one skill, `--only writing-fresh` one fresh job. If the key's limit is reached or the request budget runs out, the run stops and prints `proofhand try-skills --resume <date>`, which carries on with the jobs not yet finished (`--resume` alone picks the latest run). Each job works in its own folder, `sandbox/try-skills/<date>/<job>`. Results go to `try-skills/<date>/`: a summary, each transcript, what the self-check still flags, and copies of the files made. The "Try:" agents it makes are removed at the end (`--keep` to chat with them afterwards). If the provider says how long to wait after a rate limit, Proofhand waits that long, and spaces the remaining requests further apart.

**Self-check.** When the agent says it's done, Proofhand checks the work before you see it: the length you asked for, weekdays that don't match their dates, percentages and amounts no query produced, sources it cited without opening, prices and promises not in your notes, and files it says it saved. Anything found goes back to the agent to fix, at most twice. What's still flagged after that is shown as "Worth checking". The check can be wrong (a price used as an example, or a figure worked out in several steps, can be flagged), so read it as a pointer, not a verdict.

What you type while the agent is answering isn't sent: it waits on the next prompt for you to send or edit. When a model is busy or rate-limited, the chat says so, counts down and tries again, then carries on with the provider's lighter model (for example `gemini-3.5-flash-lite`) without losing what was already done. If that's busy too, it offers another provider you have a key for, asking first since that sends the chat to another company and may cost money, and Enter tries again from where it stopped.

Change an agent with options instead of menus:

```bash
proofhand edit "My agent" --model ollama:qwen3 --add-skill proofread --max-steps 20
proofhand edit "My agent" --instructions "Answer in French."
proofhand tool "My agent" filesystem/write_file run     # run | ask | off
proofhand show "My agent"                               # model, skills and every tool's setting
```

`proofhand help` lists every command:

| Area | Commands |
|---|---|
| Start | `setup`, `doctor` |
| Agents | `new`, `chat`, `agents`, `show`, `edit`, `tool`, `delete`, `export`, `import`, `serve` |
| Skills | `skills`, `skills new <name>` |
| Connections | `connect`, `connections`, `test`, `review`, `sandbox`, `disconnect` |
| Models | `models`, `probe`, `price` |
| Tests | `tests`, `replay`, `delete-test` |
| Logs and privacy | `runs`, `log`, `approvals`, `offline`, `network` |

Names can be shortened to any unique start (`chat page` finds "Page Summarizer"). `delete` and `disconnect` take `--yes` to skip the question, for scripts.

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

The model lists shown by `proofhand new` are suggestions taken from each provider's docs and the AI SDK's model catalog in December 2026; you can type any model id the provider accepts. Installed Ollama models and the models an OpenAI-compatible server reports appear in `proofhand models` and in `new` automatically. Offline mode accepts the two local providers when their address is on this computer.

What's tested: every provider builds a model when its key is set and names the missing key otherwise, and the OpenAI-compatible path ran a full tool call against a local stand-in server. No real call was made to any cloud provider, so a model id that a provider has since renamed will only show up as an error in chat. Run `proofhand probe <provider:model>` once your key is in to see if it works.

To add another provider: install its AI SDK package, add an entry to `PROVIDERS` in `src/lib/providers.ts`, and add its id to `ProviderId` in `src/lib/types.ts`, and add a `case` to `getModel()` in `src/lib/models.ts`. `new`, `edit --model` and `models` pick it up from the catalog.

## Skills

### Main skills

Website building, deep research, writing, data analysis and marketing campaigns. Each comes with tools that check the work: in a browser, against your notes, or by recomputing the numbers. What they do, how they were tested and where they fall short: [docs/main-skills.md](docs/main-skills.md).

### Microskills

Small single-task skills. Attach any of these with `proofhand edit <agent> --add-skill <name>`, or pick them in `new --custom`. They work with the filesystem connection, and `sandbox/examples/` has a file to try each one on.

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

Make your own with `proofhand skills new weekly-report`, which writes `skills/weekly-report/SKILL.md` in your Proofhand folder for you to fill in. A skill folder looks like:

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

Only `name` and `description` go into the system prompt. The agent calls `load_skill` to get the full instructions, and `read_skill_file` to read extra files. `proofhand skills` lists broken skills with their error instead of skipping them silently.

## Connections (MCP servers)

`proofhand connect` asks for either:

- **a command** (stdio), e.g. `npx -y @modelcontextprotocol/server-everything`, then optional `NAME=value` environment lines, or
- **a URL** (Streamable HTTP), then optional `Name: value` header lines.

It starts the server, lists its tools (`!` marks tools that ask before running) and saves it. Give it to an agent with `proofhand edit <agent> --add-connection <name>`. Tools are prefixed with the connection name, e.g. `filesystem__write_file`. `proofhand test <name>` checks it again; a failure prints the error and the server's stderr.

Put secrets in `.env.local` and reference them as `${VAR}`. A token typed into `connect` is moved to `.env.local` automatically (see Security).

## Connectors

`proofhand connectors` lists ready-made MCP connectors (kept as plain data in `src/lib/connector-catalog.ts`), and `proofhand connect <id>` adds one: it shows the setup steps, asks only for what that connector needs, signs you in if needed, then tests it. Each entry says what it does, who maintains it, and where its documentation is. `proofhand connectors <word>` searches, and `proofhand signin <connection>` signs in again when a sign-in expired or was revoked.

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

## Tests and replay

Type `/save-test [name]` in a chat to keep it as a test: your turns, every tool call with its result, the token count and a hash of each attached skill. Then:

```bash
proofhand tests
proofhand replay <test> --model groq:openai/gpt-oss-120b
```

Each turn runs again through the normal agent loop, and the output lines up the recorded tool calls against the new ones (same, changed input, missing, extra) with tokens and estimated cost. Set prices with `proofhand price <provider:model> <$ per M input> <$ per M output>`; nothing is priced by default.

Replay doesn't change anything. A call that matches the recording (same tool, same input) gets the recorded result. Other calls to read-only tools run live. Calls to tools that ask first are never run; the model gets an error saying so. Skill reads always run live, so if you edit a skill and replay, the new version is used.

Limits: matching is exact, so a model that writes the same path differently shows as "changed" and gets no recorded result. Live read-only calls can see files that changed since recording. Replay has been tested with a scripted model and a stand-in for Ollama, not with real models.

## Reliability with local models

Small and local models fail in a few predictable ways. Proofhand handles four of them:

- **Loops.** If the model calls the same tool with the same arguments 3 times in one turn, the next step is forced to answer in text, and the run log records `loop-detected`.
- **Tool calls written as text.** Some models print `<tool_call>{...}</tool_call>`, a bare JSON object, or `[TOOL_CALLS]` instead of using the tool-calling API. These are parsed back into real tool calls (still subject to approval) and logged as `tool-call-repaired`.
- **Claimed success.** If the final answer says it saved, wrote or created something, but no writing tool succeeded in that turn, the chat shows an "unverified" note and the run log records `unverified-claim`. This is a keyword check, so it can miss claims and occasionally flag honest ones.
- **Which model can drive which agent.** `proofhand models` lists your installed local models and the configured cloud ones. `proofhand probe <provider:model>` gives a model four short scripted tasks with fake tools (one call, no call needed, a two-step chain, typed arguments) and records the score, which `models` then shows. Four tasks is a smoke test, not a benchmark. **The probes have only been checked against a scripted stand-in for Ollama, not against real models.**

## Take an agent elsewhere

**Export as an Agent Plugin.** `proofhand export <agent> [--zip]` writes `exports/<name>/` in the [Agent Plugins 1.1](https://agent-plugins.org/specification) layout: `plugin.json`, the agent's skills under `skills/`, and its connections in `mcp.json`. Other plugin-aware clients load the skills and MCP servers. The spec has no place for a system prompt, model or per-tool settings, so those go in `plugin.json` under `extensions["io.github.secrett0.agent-builder"]`, which other clients ignore. Secrets are never exported: env values and headers that refer to `.env.local` are left out, with a warning.

**Import a plugin.** `proofhand import <folder>` takes an unzipped plugin folder. Skills are copied into `skills/` (an existing skill with different content is not overwritten), MCP servers become connections (renamed if the name is taken), and if the plugin came from Proofhand the agent is recreated. `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` are expanded. Legacy SSE servers, a stdio `cwd`, and hooks are skipped and reported. Imported servers don't run until you test or use them, and they're pinned on first use like any other connection.

**Call an agent from another MCP client.** `proofhand serve <agent> --config` prints a block for Claude Code, Cursor or any client that runs stdio servers; `proofhand serve <agent>` is the server itself. The agent appears as one tool, `ask_<agent_name>`, that takes a task and returns the final answer. Each call is a fresh one-turn conversation, logged in `proofhand runs`. Tools that ask first are never run this way, because there's nobody to approve them; the model is told so. Offline mode applies here too.

Tested: export, import and the zip with unit tests and from the terminal; the MCP server over real stdio (initialize handshake through `bin/proofhand.mjs`) and with an in-memory client. Not tested: importing plugins made by other tools, and the config inside Claude Code or Cursor themselves.

## How it works

```
bin/proofhand.mjs       The `proofhand` command: runs scripts/cli.ts with tsx
scripts/bootstrap.ts    Finds your folder (~/.proofhand, or ~/.agent-builder from before the rename), copies in bundled skills, loads .env.local
scripts/cli.ts          Every command
scripts/mcp-serve.ts    Serves one agent over MCP (stdio)
src/lib/
  cli/chat-session.ts   One chat turn in the terminal: streaming, y/n approvals
  cli/wizard.ts         `new` and `connect` questions, `edit` options, tool permissions
  cli/setup.ts          First-run setup: pick a provider, check and save its key
  main-skills.ts        Main skills: skill folders plus the connectors they need
  doctor.ts             Setup checks and fixes
  home.ts               Where your data lives; bundled skills copied in and updated if you haven't edited them
  types.ts              Agent, Connection, Run shapes
  db.ts, repo.ts        SQLite schema (better-sqlite3) and plain query functions
  skills.ts             SKILL.md parsing, validation, list/read/write on disk
  mcp.ts                MCP client: connect (stdio | HTTP), list tools, test, process-wide pool
  connector-catalog.ts  Ready-made connectors as data, and catalogConnection() to turn one into a connection
  oauth.ts              Browser sign-in for hosted servers; oauth-provider.ts and oauth-store.ts keep and refresh tokens
  mcp-tools.ts          MCP tools -> AI SDK dynamic tools, per-agent settings, approval list
  tool-policy.ts        Default policy: tools not annotated read-only ask first
  agent-runtime.ts      System prompt, skill tools, and the agent loop (runAgent)
  agent-tools.ts        Assembles an agent's skills and trusted MCP tools (chat, replay, serve)
  models.ts, providers.ts   Provider -> AI SDK model
  text-tool-calls.ts    Recovers tool calls a model wrote as text
  claims.ts             Flags "done" claims no successful tool call backs
  probe.ts              Model check (`probe`)
  replay.ts             Test cases from chats, replay with recorded tool results, call diff, cost
  offline.ts, egress.ts Offline-mode rules and the outbound-request guard
  approval-log.ts       HMAC hash chain of allow/deny decisions
  plugin.ts, zip.ts     Agent Plugins export/import and .zip
  agent-mcp-server.ts   Serves one agent as an MCP server
```

A chat turn: the agent's skills and connections are loaded, each MCP server is connected (and kept alive for the whole chat), and one tool set is built: `load_skill`, `read_skill_file` and the enabled MCP tools. `runAgent` makes a single `streamText` call; the AI SDK runs the tool loop, capped at the agent's max steps. Tools set to "ask" use the AI SDK's `toolApproval`: the call pauses, the terminal asks y/N, and the answer is sent back as a signed approval (`TOOL_APPROVAL_SECRET`, or a generated `data/.approval-secret`). Every step, tool call, result, error and token count goes to the `runs` and `run_events` tables (`proofhand runs`, `proofhand log <run>`).

`npm test` runs the test suite, `npm run typecheck` the type check, and `npm run seed` re-creates the example connection and agent if you deleted them.

## Security

- **Nothing listens on the network.** The terminal app opens no port. `serve` talks to the MCP client over stdin/stdout only.
- **stdio MCP servers run as you, unless you sandbox them.** A connection is a command your machine will execute. `proofhand sandbox <connection> on [--network] [--write path,...]` contains it. On Linux this uses [bubblewrap](https://github.com/containers/bubblewrap) (`sudo apt install bubblewrap`): the filesystem is read-only, your home folder is hidden except this project, `.env.local` and `data/` are hidden, only the listed paths are writable, and the network is cut unless you allow it. This is covered by tests on Linux, including a server that is configured to allow `/` but still cannot write outside its writable path. On macOS it uses `sandbox-exec` with an equivalent profile; Apple has deprecated `sandbox-exec` and **this profile has not been tested on a Mac**. Windows is not supported: a sandboxed connection refuses to start there rather than run unprotected. Without the sandbox, only add servers you trust.
- **Approval depends on how a server labels its tools, so the labels are pinned.** Tools that a server marks `readOnlyHint: true` run without asking. The first time Proofhand sees a connection's tools it records a SHA-256 fingerprint of each one (name, description, input schema, annotations). If a server later changes any of that, or adds a tool, the tool is withheld from every agent, and the chat says so, until you run `proofhand review <connection>`, read the before/after, and accept it. This stops a server from quietly relabelling a writing tool as read-only or slipping instructions into a description. Pinning can't catch a server that lies from the start, so for servers you don't fully trust, set every tool to `ask`. The one exception is Proofhand's own check servers (site, text, data, campaign and report tools): when a connection starts one exactly as the catalogue does (same command and arguments apart from its folder, no extra environment), its tools are re-accepted on each start, because they change with the version of Proofhand you're running. Every other server, including the third-party ones that ship with it, is still pinned.
- **Asking before changes.** A tool that writes or deletes asks `Allow …? [y/N]` every time. For tools working in `./sandbox`, you can also answer `a`: yes for that one folder for the rest of the chat. Files that were already there before the chat still ask. One "no" declines the rest of that answer's changes without asking again, and the agent is told not to try another way.
- **No telemetry, and an offline mode you can check.** Proofhand sends no telemetry. `proofhand network` lists every host the program has sent a request to (model providers and HTTP connections go through `fetch`, which is wrapped at startup). With `proofhand offline on`, agents refuse to run unless the model is a local server on this computer, HTTP connections point at this computer, and every stdio connection runs in the sandbox with network off; any other outbound `fetch` is refused. Limits: the guard can't see child processes (that's what the sandbox is for) or code using `node:http` directly.
- **Approvals are logged in a tamper-evident chain.** Each allow or deny is stored with an HMAC over the entry and the previous entry's hash, keyed by the approval secret. `proofhand approvals` verifies the chain and names the first broken entry if anything was edited, removed or reordered. Someone who can read `data/.approval-secret` (or `TOOL_APPROVAL_SECRET`) can rebuild the whole chain, so this detects tampering by anyone else, not by you or by malware running as you.
- **Secrets stay out of the database.** Provider keys live in `.env.local`. If you type a token into `connect` (anything named like `*_TOKEN`, `*_KEY`, `Authorization`, or shaped like `sk-…`, `ghp_…`, `Bearer …`), it is moved to `.env.local` as `AB_<CONNECTION>_<KIND>_<NAME>` and the connection stores only the `${VAR}` reference. Older databases are cleaned the same way at startup. Keys you paste during setup aren't shown on screen. `.env.local` is still a plaintext file (mode 600 on Linux and macOS; on Windows it relies on your user folder's permissions), not an OS keychain. Sign-in tokens for hosted servers are in `data/oauth/`, also plaintext with mode 600, one file per connection and only ever sent to the address they were issued for. `data/` and `.env*.local` are git-ignored.

## Known limitations

- **Live model calls are not covered by tests.** The loop is tested with a scripted model, and the terminal was driven against stand-ins for Gemini's and Ollama's APIs. Real models were tried by hand only with Google Gemini on Windows. `proofhand try-skills` runs every main skill once on your model and saves the results, so you can check for yourself.
- **Small local models are unreliable at tool calling.** Run `proofhand probe` before relying on one; if it ignores tools, try a larger one.
- **Chats aren't saved.** A chat lasts until you `/exit`; its runs and approvals stay in the log, and `/save-test` keeps it as a test, but there is no way to reopen an old conversation yet.
- **Answers are plain text,** without markdown rendering.
- **Platforms.** Tested on Linux, and used on Windows 11 with Gemini. macOS should work (no native code beyond better-sqlite3) but hasn't been tried. The connection sandbox doesn't run on Windows.

## License

MIT
