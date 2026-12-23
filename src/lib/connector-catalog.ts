import { CALLBACK_URL } from "./oauth-callback";
import type { SandboxOptions } from "./sandbox";
import type { ConnectionInput } from "./types";

/**
 * Ready-made MCP connectors, picked by name. This file is plain data plus catalogConnection(),
 * which turns an entry and the user's answers into an ordinary connection, so tool pinning,
 * approvals, the sandbox and offline mode apply to it like to any other.
 *
 * Addresses, packages and sign-in rules were checked against the official MCP registry and each
 * vendor's documentation in December 2026. To add one: prefer a server its vendor runs, link the
 * documentation, and pin the exact version of anything started with npx.
 */
export interface CatalogField {
  name: string;
  label: string;
  secret?: boolean;
  required?: boolean;
  help?: string;
  /** How the answer is sent, e.g. "Bearer {value}". */
  format?: string;
}

export interface CatalogEntry {
  /** Stable kebab-case id, what the user types. */
  id: string;
  name: string;
  category: "Google" | "Microsoft" | "Websites" | "Work" | "Marketing" | "Payments" | "Developer" | "Data" | "Search" | "Local";
  description: string;
  /** "vendor": run or published by the company behind the service (or the MCP project). "community": by someone else. */
  maintainer: "vendor" | "community";
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
  /** Fill {key} placeholders in args and url. Never use one for the host name of a url. */
  params?: { key: string; label: string; default?: string }[];
  env?: CatalogField[];
  headers?: CatalogField[];
  auth: "none" | "api-key" | "oauth";
  /**
   * "automatic": just sign in. "own-app": first register an app with the service and enter its
   * client ID, plus its client secret unless clientSecret is false.
   */
  oauth?: { client: "automatic" | "own-app"; clientSecret?: false; scope?: string };
  /** Steps to show before asking anything. */
  setup?: string[];
  /** Limits and risks worth knowing first. */
  note?: string;
  docs: string;
  suggestedSandbox?: Pick<SandboxOptions, "network"> & Partial<Pick<SandboxOptions, "writablePaths">>;
}

// ---------- Agent Builder's own tools for its main skills: one program, a different set of tools each ----------
const workbench = (set: string, fonts = false) => ({
  category: "Developer" as const, maintainer: "vendor" as const, transport: "stdio" as const, auth: "none" as const, command: "node",
  args: ["${module:tsx}/dist/cli.mjs", "${AGENT_BUILDER_PACKAGE}/scripts/workbench.ts", "{path}", "--for", set, ...(fonts ? ["--allow-network"] : [])],
  params: [{ key: "path", label: "Folder", default: "./sandbox" }],
  docs: "https://github.com/SECRETT0/agent-builder/blob/main/docs/main-skills.md",
});

// ---------- Google: official servers, one per product, all set up the same way ----------
const G = "https://www.googleapis.com/auth/";
const google = (id: string, name: string, api: string, scopes: string[], description: string, productApi: string | null): CatalogEntry => ({
  id, name, category: "Google", description, maintainer: "vendor",
  transport: "http",
  url: api === "people" ? "https://people.googleapis.com/mcp/v1" : `https://${api}mcp.googleapis.com/mcp/v1`,
  auth: "oauth",
  oauth: { client: "own-app", scope: scopes.map((s) => G + s).join(" ") },
  setup: [
    "Create or pick a project at https://console.cloud.google.com. One project and one OAuth client work for all the Google connectors.",
    `Enable these APIs in it: ${[productApi, api === "people" ? null : `${api}mcp.googleapis.com`].filter(Boolean).join(" and ")}.`,
    "Set up the OAuth consent screen and add your own Google account as a test user.",
    `Create an OAuth client of type "Web application" with the redirect URI ${CALLBACK_URL}, and select "Use this client for an AI-powered agent".`,
    "Copy the client ID and client secret.",
  ],
  note: "While the consent screen is in testing, Google may end the sign-in after 7 days; sign in again when that happens.",
  docs: "https://developers.google.com/workspace/guides/configure-mcp-servers",
});

// ---------- Microsoft 365: Microsoft's own mail server needs a tenant admin and Copilot billing ----------
const MS365 = "@softeria/ms-365-mcp-server@0.207.2";
const microsoft = (id: string, name: string, description: string, flags: string[], work = false): CatalogEntry => ({
  id, name, category: "Microsoft", description, maintainer: "community",
  transport: "stdio", command: "npx", args: ["-y", MS365, ...flags],
  auth: "none",
  setup: [
    `Sign in to Microsoft once by running: npx -y ${MS365} ${flags.join(" ")} --login`,
    "Open the address it prints, enter the code and approve. The server keeps the sign-in in your system's credential store, or in a file if there is none.",
  ],
  note: `Made by Softeria, not Microsoft (open source, MIT). ${work ? "Work or school accounts only; your organization may require an administrator to approve it." : "Works with personal Outlook.com accounts; for a work account your organization may have to approve it."}`,
  docs: "https://github.com/Softeria/ms-365-mcp-server",
});

/** A server its vendor hosts, where you only have to sign in. */
const hosted = (
  id: string, name: string, category: CatalogEntry["category"], url: string, description: string, docs: string,
  extra: Partial<CatalogEntry> = {},
): CatalogEntry => ({
  id, name, category, description, maintainer: "vendor", transport: "http", url,
  auth: "oauth", oauth: { client: "automatic" }, docs, ...extra,
});

const bearer = (label: string, help: string, required = true): CatalogField[] =>
  [{ name: "Authorization", label, secret: true, required, help, format: "Bearer {value}" }];

export const CONNECTOR_CATALOG: CatalogEntry[] = [
  google("google-sheets", "Google Sheets", "sheets", ["drive.readonly", "drive.file", "spreadsheets"], "Read, create and edit spreadsheets, values and formulas.", "sheets.googleapis.com"),
  google("google-docs", "Google Docs", "docs", ["drive.readonly", "drive.file", "documents"], "Read, create and edit documents.", "docs.googleapis.com"),
  google("google-slides", "Google Slides", "slides", ["drive.readonly", "drive.file", "presentations"], "Read, create and edit presentations.", "slides.googleapis.com"),
  google("google-drive", "Google Drive", "drive", ["drive.readonly", "drive.file"], "Search and read files, and create new ones.", "drive.googleapis.com"),
  google("gmail", "Gmail", "gmail", ["gmail.readonly", "gmail.compose", "gmail.modify"], "Search and read mail, write drafts and manage labels.", "gmail.googleapis.com"),
  google("google-calendar", "Google Calendar", "calendar", ["calendar.calendarlist.readonly", "calendar.events.freebusy", "calendar.events.readonly", "calendar.events"], "Read your calendars, find free time and manage events.", "calendar-json.googleapis.com"),
  google("google-tasks", "Google Tasks", "tasks", ["tasks"], "Read and manage your task lists.", null),
  google("google-contacts", "Google Contacts", "people", ["contacts.readonly", "directory.readonly", "userinfo.profile"], "Look up your contacts.", "people.googleapis.com"),

  microsoft("outlook", "Microsoft Outlook", "Read, search, draft and send mail.", ["--preset", "mail"]),
  microsoft("outlook-calendar", "Outlook Calendar", "Read and manage calendars and events.", ["--preset", "calendar"]),
  microsoft("excel", "Microsoft Excel", "Read and edit workbooks stored in OneDrive.", ["--preset", "excel"]),
  microsoft("onedrive", "Microsoft OneDrive", "Find, read and manage files.", ["--preset", "onedrive"]),
  microsoft("microsoft-todo", "Microsoft To Do", "Read and manage tasks and lists.", ["--preset", "tasks"]),
  microsoft("microsoft-teams", "Microsoft Teams", "Read and send chat and channel messages.", ["--org-mode", "--preset", "teams"], true),
  {
    id: "microsoft-learn", name: "Microsoft Learn", category: "Microsoft", maintainer: "vendor",
    description: "Search Microsoft's documentation and code samples.",
    transport: "http", url: "https://learn.microsoft.com/api/mcp", auth: "none",
    docs: "https://github.com/MicrosoftDocs/mcp",
  },

  hosted("webflow", "Webflow", "Websites", "https://mcp.webflow.com/mcp", "Design sites, edit pages and manage CMS content.", "https://developers.webflow.com/mcp/reference/overview"),
  hosted("wix", "Wix", "Websites", "https://mcp.wix.com/mcp", "Create sites from templates, manage and publish them, and search the Wix docs.", "https://dev.wix.com/docs/api-reference/articles/ai-tools/wix-mcp/about-the-wix-mcp"),
  hosted("framer", "Framer", "Websites", "https://mcp.framer.com/mcp", "Build and edit Framer projects.", "https://www.framer.com/help/articles/getting-started-with-framer-mcp/", {
    note: "It can reach every project your Framer account can.",
  }),
  hosted("wordpress-com", "WordPress.com", "Websites", "https://public-api.wordpress.com/wpcom/v2/mcp/v1", "Write posts and pages and manage WordPress.com sites.", "https://developer.wordpress.com/docs/mcp/", {
    note: "For sites hosted on WordPress.com, not self-hosted WordPress. The login page lets you choose read-only access.",
  }),
  hosted("squarespace", "Squarespace", "Websites", "https://mcp.squarespace.com/mcp", "Manage store products, orders and contacts, list pages and search domains.", "https://claude.com/connectors/squarespace", {
    note: "It can't design pages. We only found it documented for Claude, so Squarespace may refuse other apps.",
  }),
  hosted("lovable", "Lovable", "Websites", "https://mcp.lovable.dev", "Build and publish web apps by describing them.", "https://docs.lovable.dev/integrations/lovable-mcp-server", {
    note: "Creating projects and sending messages uses your Lovable credits.",
  }),
  hosted("duda", "Duda", "Websites", "https://mcp.duda.co/mcp", "Build and manage Duda sites.", "https://developer.duda.co/docs/duda-mcp-server", { note: "Duda calls this a beta." }),
  hosted("hostinger", "Hostinger", "Websites", "https://mcp.hostinger.com", "Manage websites, domains, DNS and servers.", "https://github.com/hostinger/api-mcp-server", {
    note: "It can change live hosting and domains. Keep approvals on.",
  }),
  hosted("netlify", "Netlify", "Websites", "https://netlify-mcp.netlify.app/mcp", "Create, deploy and manage Netlify sites.", "https://docs.netlify.com/build/build-with-ai/netlify-mcp-server/"),
  {
    id: "godaddy", name: "GoDaddy domains", category: "Websites", maintainer: "vendor",
    description: "Suggest domain names and check whether they are available.",
    transport: "http", url: "https://mcp.godaddy.com", auth: "none",
    note: "Connects without an account, so tools that need one (your domains, checkout, store) will fail.",
    docs: "https://developer.godaddy.com/docs/api-users/mcp",
  },
  {
    id: "shopify-dev", name: "Shopify developer docs", category: "Websites", maintainer: "vendor",
    description: "Search Shopify's developer docs and check theme and API code.",
    transport: "stdio", command: "npx", args: ["-y", "@shopify/dev-mcp@1.19.8"], auth: "none",
    note: "It doesn't connect to a store. Shopify's store server is available only on request.",
    docs: "https://shopify.dev/docs/apps/build/ai-toolkit",
  },

  hosted("notion", "Notion", "Work", "https://mcp.notion.com/mcp", "Search, read and edit your workspace.", "https://developers.notion.com/docs/mcp"),
  hosted("linear", "Linear", "Work", "https://mcp.linear.app/mcp", "Find and manage issues, projects and documents.", "https://linear.app/docs/mcp"),
  hosted("atlassian", "Jira and Confluence", "Work", "https://mcp.atlassian.com/v2/mcp", "Search and manage Jira issues and Confluence pages.", "https://github.com/atlassian/atlassian-mcp-server", {
    note: "Your Atlassian administrator may have to allow it.",
  }),
  hosted("clickup", "ClickUp", "Work", "https://mcp.clickup.com/mcp", "Manage tasks, lists and docs.", "https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server"),
  hosted("todoist", "Todoist", "Work", "https://ai.todoist.net/mcp", "Manage tasks and projects.", "https://github.com/Doist/todoist-mcp"),
  hosted("airtable", "Airtable", "Work", "https://mcp.airtable.com/mcp", "Read and edit bases, tables and records.", "https://support.airtable.com/docs/using-the-airtable-mcp-server"),
  hosted("miro", "Miro", "Work", "https://mcp.miro.com/", "Read and create content on boards.", "https://developers.miro.com/docs/miro-mcp", {
    note: "On Enterprise plans an administrator has to turn it on.",
  }),
  hosted("calendly", "Calendly", "Work", "https://mcp.calendly.com", "Manage event types and scheduled meetings.", "https://developer.calendly.com/calendly-mcp-server", {
    note: "Calendly says it may refuse sign-ins that return to localhost, which this one does.",
  }),
  {
    id: "monday", name: "monday.com", category: "Work", maintainer: "vendor",
    description: "Read and update boards, items and docs.",
    transport: "http", url: "https://mcp.monday.com/mcp", auth: "api-key",
    headers: bearer("monday.com API token", "In monday.com, open your avatar menu, then Developers, then API token."),
    docs: "https://developer.monday.com/api-reference/docs/integrate-with-monday-mcp",
  },
  hosted("asana", "Asana", "Work", "https://mcp.asana.com/v2/mcp", "Find, create and update tasks and projects.", "https://developers.asana.com/docs/integrating-with-asanas-mcp-server", {
    // Asana rejects any login request that carries a scope.
    oauth: { client: "own-app", scope: "" },
    setup: [`Create an "MCP app" at https://app.asana.com/0/my-apps with the redirect URL ${CALLBACK_URL}.`, "Copy its client ID and client secret."],
  }),
  hosted("slack", "Slack", "Work", "https://mcp.slack.com/mcp", "Search and read messages, and send them as you.", "https://docs.slack.dev/ai/slack-mcp-server/", {
    oauth: {
      client: "own-app", clientSecret: false,
      scope: "search:read.public search:read.private search:read.im search:read.mpim search:read.files search:read.users channels:history groups:history im:history mpim:history channels:read groups:read im:read mpim:read users:read chat:write",
    },
    setup: [
      "Create an app for your own workspace at https://api.slack.com/apps.",
      `Under "OAuth & Permissions", turn on PKCE and add the redirect URL ${CALLBACK_URL}.`,
      "Add these user token scopes: search:read.public, search:read.private, search:read.im, search:read.mpim, search:read.files, search:read.users, channels:history, groups:history, im:history, mpim:history, channels:read, groups:read, im:read, mpim:read, users:read, chat:write.",
      "Copy the client ID. No client secret is needed.",
    ],
    note: "Your workspace may need an administrator to approve the app. Slack can end the sign-in after 30 days.",
  }),
  hosted("dropbox", "Dropbox", "Work", "https://mcp.dropbox.com/mcp", "Search, read and organize files.", "https://help.dropbox.com/integrations/connect-dropbox-mcp-server", {
    oauth: { client: "own-app" },
    setup: [
      "Create a scoped app with full Dropbox access at https://www.dropbox.com/developers/apps.",
      "Enable the permissions files.metadata.read, files.content.read, files.content.write, sharing.read, sharing.write, file_requests.read, file_requests.write and account_info.read.",
      `Add the redirect URI ${CALLBACK_URL}, then copy the app key (client ID) and app secret (client secret).`,
    ],
  }),
  hosted("box", "Box", "Work", "https://mcp.box.com", "Search, read and manage files.", "https://developer.box.com/guides/box-mcp/setup", {
    oauth: { client: "own-app", scope: "root_readwrite ai.readwrite" },
    setup: [
      'In the Box Admin Console, open Integrations, find "Box MCP server" and choose Configure, then "Add Integration Credentials".',
      `Enter the redirect URI ${CALLBACK_URL}, save, and copy the client ID and client secret.`,
    ],
    note: "Needs a Box administrator.",
  }),
  {
    id: "zapier", name: "Zapier", category: "Work", maintainer: "vendor",
    description: "Use thousands of apps through the actions you enable in Zapier.",
    transport: "http", url: "https://mcp.zapier.com/api/v1/connect", auth: "api-key",
    headers: bearer("Zapier connection token", 'At https://mcp.zapier.com choose "Add MCP server", then "Other", then Settings, then "Generate token".'),
    note: "A way to reach apps that aren't in this list. Calls may use up your Zapier task allowance.",
    docs: "https://docs.zapier.com/mcp/get-started/connect/other",
  },

  hosted("hubspot", "HubSpot", "Marketing", "https://mcp.hubspot.com", "Read and update CRM contacts, companies and deals.", "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server", {
    oauth: { client: "own-app" },
    setup: [
      "In HubSpot open Development, then MCP Connectors, then Create MCP connector.",
      `Add the redirect URL ${CALLBACK_URL}, then copy the client ID and client secret.`,
    ],
  }),
  hosted("intercom", "Intercom", "Marketing", "https://mcp.intercom.com/mcp", "Search conversations, contacts and help articles.", "https://developers.intercom.com/docs/guides/mcp", {
    note: "For workspaces hosted in the US. Use intercom-eu for European ones.",
  }),
  hosted("intercom-eu", "Intercom (EU)", "Marketing", "https://mcp.eu.intercom.com/mcp", "Search conversations, contacts and help articles.", "https://developers.intercom.com/docs/guides/mcp", {
    note: "For workspaces hosted in the EU.",
  }),
  hosted("canva", "Canva", "Marketing", "https://mcp.canva.com/mcp", "Create, find, edit and export designs.", "https://www.canva.dev/docs/apps/mcp/access/", {
    oauth: { client: "own-app" },
    setup: [
      "Create an app in the Canva Developer Portal (https://www.canva.com/developers) and turn on Canva MCP for it.",
      `Add the redirect URL ${CALLBACK_URL}, then copy the client ID and client secret from Credentials.`,
    ],
  }),
  hosted("typeform", "Typeform", "Marketing", "https://api.typeform.com/mcp", "Build forms and analyze responses.", "https://www.typeform.com/developers/get-started/mcp/", {
    note: "For accounts in Typeform's US data center.",
  }),
  hosted("jotform", "Jotform", "Marketing", "https://mcp.jotform.com/", "Create forms and read submissions.", "https://github.com/jotform/mcp-server"),
  hosted("buffer", "Buffer", "Marketing", "https://mcp.buffer.com/mcp", "Plan and schedule social media posts.", "https://developers.buffer.com/guides/integrations/mcp.html"),
  hosted("resend", "Resend", "Marketing", "https://mcp.resend.com/mcp", "Send email and manage contacts and broadcasts.", "https://resend.com/docs/mcp-server"),
  hosted("ahrefs", "Ahrefs", "Marketing", "https://api.ahrefs.com/mcp/mcp", "Look up backlinks, keywords and competitors.", "https://ahrefs.com/mcp"),

  hosted("stripe", "Stripe", "Payments", "https://mcp.stripe.com", "Manage customers, products, invoices and payments.", "https://docs.stripe.com/mcp", {
    note: "It can act on real money. Sign in to a sandbox first and keep approvals on.",
  }),
  hosted("square", "Square", "Payments", "https://mcp.squareup.com/mcp", "Manage catalog, orders, customers and payments.", "https://developer.squareup.com/docs/mcp", {
    note: "Works on your live Square account only. Keep approvals on.",
  }),

  {
    id: "github", name: "GitHub", category: "Developer", maintainer: "vendor",
    description: "Work with repositories, issues, pull requests and Actions.",
    transport: "http", url: "https://api.githubcopilot.com/mcp/", auth: "api-key",
    headers: bearer("GitHub personal access token", "Create a fine-grained token at https://github.com/settings/personal-access-tokens, limited to the repositories you need."),
    docs: "https://github.com/github/github-mcp-server",
  },
  hosted("gitlab", "GitLab", "Developer", "https://gitlab.com/api/v4/mcp", "Work with projects, issues and merge requests.", "https://gitlab.com/gitlab-org/gitlab"),
  hosted("sentry", "Sentry", "Developer", "https://mcp.sentry.dev/mcp", "Investigate errors and performance issues.", "https://mcp.sentry.dev"),
  hosted("cloudflare", "Cloudflare", "Developer", "https://mcp.cloudflare.com/mcp", "Manage Workers, DNS, storage and the rest of the Cloudflare API.", "https://github.com/cloudflare/mcp", {
    note: "Broad access to your account. Grant only what you need on the login page.",
  }),
  hosted("posthog", "PostHog", "Developer", "https://mcp.posthog.com/mcp", "Query analytics and manage feature flags and experiments.", "https://posthog.com/docs/model-context-protocol"),
  {
    id: "huggingface", name: "Hugging Face", category: "Developer", maintainer: "vendor",
    description: "Search models, datasets, Spaces and papers.",
    transport: "http", url: "https://huggingface.co/mcp", auth: "none",
    headers: bearer("Hugging Face token (optional)", "Raises limits and uses your settings. Create one at https://huggingface.co/settings/tokens.", false),
    docs: "https://huggingface.co/mcp",
  },
  {
    id: "context7", name: "Context7", category: "Developer", maintainer: "vendor",
    description: "Current documentation for programming libraries.",
    transport: "http", url: "https://mcp.context7.com/mcp", auth: "none",
    headers: bearer("Context7 API key (optional)", "Raises rate limits. Get one at https://context7.com/dashboard.", false),
    docs: "https://github.com/upstash/context7",
  },
  {
    id: "deepwiki", name: "DeepWiki", category: "Developer", maintainer: "vendor",
    description: "Ask questions about any public GitHub repository.",
    transport: "http", url: "https://mcp.deepwiki.com/mcp", auth: "none",
    docs: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
  },
  {
    id: "playwright", name: "Playwright browser", category: "Developer", maintainer: "vendor",
    description: "Drive a web browser: open pages, click, type and take screenshots.",
    transport: "stdio", command: "npx", args: ["-y", "@playwright/mcp@0.0.88", "--isolated"], auth: "none",
    note: "Uses the Chrome installed on this computer, in a fresh profile. Pages it reads can contain text that tries to steer the agent.",
    docs: "https://github.com/microsoft/playwright-mcp",
  },
  {
    id: "chrome-devtools", name: "Chrome DevTools", category: "Developer", maintainer: "vendor",
    description: "Debug web pages: console, network, performance and screenshots.",
    transport: "stdio", command: "npx", args: ["-y", "chrome-devtools-mcp@1.17.0", "--isolated"], auth: "none",
    note: "Needs Chrome installed. Pages it reads can contain text that tries to steer the agent.",
    docs: "https://github.com/ChromeDevTools/chrome-devtools-mcp",
  },

  hosted("supabase", "Supabase", "Data", "https://mcp.supabase.com/mcp?project_ref={projectRef}&read_only={readOnly}", "Query and manage a Supabase project.", "https://supabase.com/mcp", {
    params: [
      { key: "projectRef", label: "Project reference, from the project's settings" },
      { key: "readOnly", label: "Read-only database access (true or false)", default: "true" },
    ],
  }),
  hosted("neon", "Neon", "Data", "https://mcp.neon.tech/mcp", "Manage Neon projects and query Postgres databases.", "https://neon.com/docs/ai/neon-mcp-server"),
  hosted("prisma", "Prisma Postgres", "Data", "https://mcp.prisma.io/mcp", "Manage Prisma Postgres databases.", "https://www.prisma.io/docs/ai/tools/mcp-server"),
  {
    id: "sql-database", name: "SQL database", category: "Data", maintainer: "community",
    description: "Query PostgreSQL, MySQL, MariaDB, SQL Server or SQLite.",
    transport: "stdio", command: "npx", args: ["-y", "@bytebase/dbhub@2.4.0", "--transport", "stdio"], auth: "api-key",
    env: [{ name: "DSN", label: "Connection string", secret: true, required: true, help: "Like postgres://user:password@host:5432/dbname or sqlite:///path/to/file.db. Use a database user that can only read." }],
    note: "Made by Bytebase. It can also run SQL that changes data, if the database user is allowed to.",
    docs: "https://github.com/bytebase/dbhub",
  },
  {
    id: "mongodb", name: "MongoDB", category: "Data", maintainer: "vendor",
    description: "Explore and query MongoDB databases, read-only.",
    transport: "stdio", command: "npx", args: ["-y", "mongodb-mcp-server@3.6.0", "--readOnly"], auth: "api-key",
    env: [{ name: "MDB_MCP_CONNECTION_STRING", label: "Connection string", secret: true, required: true, help: "Like mongodb+srv://user:password@cluster.example.net/dbname." }],
    docs: "https://github.com/mongodb-js/mongodb-mcp-server",
  },

  {
    id: "exa", name: "Exa web search", category: "Search", maintainer: "vendor",
    description: "Search the web and read pages. Works without an account.",
    transport: "http", url: "https://mcp.exa.ai/mcp", auth: "none",
    headers: bearer("Exa API key (optional)", "Raises limits. Get one at https://dashboard.exa.ai/api-keys.", false),
    docs: "https://github.com/exa-labs/exa-mcp-server",
  },
  {
    id: "tavily", name: "Tavily web search", category: "Search", maintainer: "vendor",
    description: "Search the web, extract pages and crawl sites.",
    transport: "http", url: "https://mcp.tavily.com/mcp/", auth: "api-key",
    headers: bearer("Tavily API key", "Get one at https://www.tavily.com."),
    docs: "https://github.com/tavily-ai/tavily-mcp",
  },
  {
    id: "firecrawl", name: "Firecrawl", category: "Search", maintainer: "vendor",
    description: "Scrape, search and crawl websites. The basics work without an account.",
    transport: "http", url: "https://mcp.firecrawl.dev/v2/mcp", auth: "none",
    headers: bearer("Firecrawl API key (optional)", "Unlocks crawling and higher limits. Get one at https://www.firecrawl.dev.", false),
    docs: "https://github.com/firecrawl/firecrawl-mcp-server",
  },
  {
    id: "brave-search", name: "Brave Search", category: "Search", maintainer: "vendor",
    description: "Search the web, news, images and places.",
    transport: "stdio", command: "npx", args: ["-y", "@brave/brave-search-mcp-server@2.2.0"], auth: "api-key",
    env: [{ name: "BRAVE_API_KEY", label: "Brave Search API key", secret: true, required: true, help: "Get one at https://brave.com/search/api/." }],
    docs: "https://github.com/brave/brave-search-mcp-server",
  },

  {
    id: "files", name: "Files", category: "Local", maintainer: "vendor",
    description: "Read and write files in one folder.",
    transport: "stdio", command: "node", args: ["${module:@modelcontextprotocol/server-filesystem}/dist/index.js", "{path}"], auth: "none",
    params: [{ key: "path", label: "Folder", default: "./sandbox" }],
    docs: "https://github.com/modelcontextprotocol/servers",
  },
  {
    ...workbench("website", true), id: "site-check", name: "Site check",
    description: "Saves a website you're building, opens it in Chrome or Edge on this computer, and reports faults with screenshots.",
    note: "Part of Agent Builder. Needs Google Chrome, Microsoft Edge or Chromium installed; without one, sites are saved but not checked. The only thing it fetches is Google Fonts, when a page uses them.",
  },
  {
    ...workbench("writing"), id: "text-check", name: "Text check",
    description: "Checks a draft for length, stock phrases, repetition, and numbers or quotes that aren't in your notes.",
    note: "Part of Agent Builder. Works offline.",
  },
  {
    ...workbench("research"), id: "report-maker", name: "Report maker",
    description: "Turns a report into one finished PDF with its tables, pictures and links.",
    note: "Part of Agent Builder. Works offline. PDFs need Google Chrome, Microsoft Edge or Chromium installed; without one, it saves a web page you can print.",
  },
  {
    ...workbench("data"), id: "data-check", name: "Data tools",
    description: "Profiles and queries spreadsheets and data files exactly, draws charts, writes Excel files and PDF reports, and rechecks a report's numbers.",
    note: "Part of Agent Builder. Works offline.",
  },
  {
    ...workbench("campaign", true), id: "campaign-check", name: "Campaign tools",
    description: "Measures ads and emails against each platform's length limits, and turns layouts into pictures and posters.",
    note: "Part of Agent Builder. Pictures need Google Chrome, Microsoft Edge or Chromium installed. The only thing it fetches is Google Fonts, when a picture uses them.",
  },
  {
    id: "memory", name: "Memory", category: "Local", maintainer: "vendor",
    description: "Remember facts between chats, in a file on this computer.",
    transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-memory@2.2.4"], auth: "none",
    env: [{ name: "MEMORY_FILE_PATH", label: "Memory file", required: true, help: "Full path of a file to keep the memory in, like /home/you/agent-memory.jsonl." }],
    docs: "https://github.com/modelcontextprotocol/servers",
  },
];

export interface CatalogAnswers {
  /** Connection name; tools are prefixed with it. Defaults to the entry's id. */
  name?: string;
  params?: Record<string, string>;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  clientId?: string;
  clientSecret?: string;
}

export const findConnector = (id: string) => CONNECTOR_CATALOG.find((e) => e.id === id.trim().toLowerCase());

/**
 * Turn an entry and the user's answers into a connection to save. Literal secrets are still in
 * the result: pass it through secureConnectionInput() before storing it.
 */
export function catalogConnection(entry: CatalogEntry, answers: CatalogAnswers = {}): ConnectionInput {
  const missing = (label: string) => new Error(`${entry.name} needs a value for "${label}".`);

  const params: Record<string, string> = {};
  for (const p of entry.params ?? []) {
    const value = answers.params?.[p.key]?.trim() || p.default;
    if (!value) throw missing(p.label);
    params[p.key] = value;
  }
  const fill = (template: string, encode: (v: string) => string = (v) => v) =>
    template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in params ? encode(params[key]) : whole));

  const fields = (list: CatalogField[] | undefined, given: Record<string, string> | undefined) => {
    const out: Record<string, string> = {};
    for (const f of list ?? []) {
      const value = given?.[f.name]?.trim();
      if (!value) {
        if (f.required) throw missing(f.label);
        continue;
      }
      out[f.name] = (f.format ?? "{value}").replace("{value}", () => value);
    }
    return out;
  };

  let oauth: ConnectionInput["oauth"] = null;
  if (entry.oauth) {
    const own = entry.oauth.client === "own-app";
    const clientId = answers.clientId?.trim(), clientSecret = answers.clientSecret?.trim();
    if (own && !clientId) throw missing("Client ID");
    if (own && entry.oauth.clientSecret !== false && !clientSecret) throw missing("Client secret");
    oauth = {
      ...(own ? { clientId } : {}),
      ...(own && clientSecret ? { clientSecret } : {}),
      ...(entry.oauth.scope !== undefined ? { scope: entry.oauth.scope } : {}),
    };
  }

  return {
    name: answers.name?.trim() || entry.id,
    transport: entry.transport,
    command: entry.command ?? "",
    args: (entry.args ?? []).map((a) => fill(a)),
    env: fields(entry.env, answers.env),
    // Answers go into a web address as text, so they can't point it at another server.
    url: fill(entry.url ?? "", encodeURIComponent),
    headers: fields(entry.headers, answers.headers),
    oauth,
    sandbox: {
      enabled: Boolean(entry.suggestedSandbox),
      network: entry.suggestedSandbox?.network ?? false,
      writablePaths: entry.suggestedSandbox?.writablePaths ?? [],
    },
  };
}

/**
 * A connection that runs one of this package's own servers (the site, text, data and campaign
 * checks) exactly as the catalogue starts it: same command and arguments, apart from the folder
 * it works in, and no extra environment. Its tool descriptions come from the code the person is
 * already running, so a change after an update needs no review. Anything edited, and every
 * server from elsewhere (bundled third-party ones included), is still reviewed.
 */
export function isOwnBundledServer(c: { transport: string; command?: string | null; args?: string[] | null; env?: Record<string, string> | null; url?: string | null }): boolean {
  if (c.transport !== "stdio" || Object.keys(c.env ?? {}).length) return false;
  return CONNECTOR_CATALOG.some((e) => {
    const t = e.args ?? [];
    if (e.transport !== "stdio" || e.command !== c.command || !t.some((a) => a.startsWith("${AGENT_BUILDER_PACKAGE}/"))) return false;
    const a = c.args ?? [];
    return a.length === t.length && t.every((tmpl, i) =>
      tmpl.includes("{") ? !a[i].startsWith("-") && a[i].length > 0 && !/[\r\n]/.test(a[i]) : tmpl === a[i]);
  });
}
