# Doremi Release Analysis Agent

Doremi collects evidence from GitHub, Slack, and Jira, connects records that describe the same product change, assesses customer impact and release status, and drafts release notes and internal briefings. It keeps source links, timestamps, incomplete collection warnings, and human review decisions in the workflow. Drafts are not published automatically.

The project uses [eve](https://eve.dev) for the agent runtime and includes a Next.js web chat. The root agent coordinates a collection subagent, evidence correlator, product change analyst, and release note writer.

## Requirements

- Node.js 26 (the version specified by `package.json`)
- pnpm
- One supported model provider; see [Model configuration](model/README.md)
- Credentials only for the data sources you plan to collect from

## Clone and install

```bash
git clone <repository-url>
cd Doremi
pnpm install
cp .env.example .env.local
```

Edit `.env.local` with your model choice and any integration credentials. It is loaded by `eve dev`. Keep this file private and never commit API keys or tokens.

## Choose a model

All agents use the shared selector in `model/index.ts`. The default is Qwen 2.5 7B through a local Ollama-compatible endpoint at `http://localhost:11434/v1`. To use that default, install [Ollama](https://ollama.com) and start the model server:

```bash
ollama pull qwen2.5:7b
ollama serve
```

To use a hosted provider, set `EVE_MODEL_PROVIDER` and `EVE_MODEL_ID` in `.env.local`. For example:

```dotenv
EVE_MODEL_PROVIDER=gateway
EVE_MODEL_ID=openai/gpt-6-luna-fast
```

Supported provider values are `gateway`, `openai`, `anthropic`, `chatgpt`, and `openai-compatible`. Set an optional per-agent model ID with `EVE_MODEL_ROOT`, `EVE_MODEL_DATA_COLLECTORS`, `EVE_MODEL_ANALYSIS_AGENT`, `EVE_MODEL_EVIDENCE_CORRELATOR`, or `EVE_MODEL_RELEASE_NOTE_WRITER`. These overrides use the selected provider. Provider credentials are described in the [model guide](model/README.md).

## Run locally

Start the eve terminal chat:

```bash
pnpm dev
```

Or run the equivalent command:

```bash
pnpm dev:eve
```

To run the web app and the eve service together with the Vercel development server:

```bash
pnpm dev:all
```

The web app alone can be started with `pnpm dev:web`; it needs a running eve service to handle agent conversations. In the local chat, try `/login` to sign in to a model provider or `/model` to change the active model for that development session. The shared `.env.local` settings are the project's persistent configuration.

## Weekly Slack review

The agent has a Thursday 16:00 `Asia/Kolkata` schedule in [weekly_release_notes.ts](agent/schedules/weekly_release_notes.ts). It starts a Slack conversation for the last seven days, invokes the existing review workflow, and waits for a person to choose the audience and approve the draft. It does not publish. Configure `RELEASE_NOTES_SLACK_CHANNEL_ID` and at least one source identifier: `RELEASE_NOTES_GITHUB_REPOSITORY`, `RELEASE_NOTES_SLACK_SOURCE_CHANNEL`, or `RELEASE_NOTES_JIRA_PROJECT_KEY`. The bot token must be able to post in the review channel and read the configured Slack source. Schedules do not fire on `eve dev` cadence; use the Eve schedule dispatch route during local development, or deploy to a host that runs Eve schedules.

## Configure data sources

Set only the credentials for sources you want to include. Collection tools return warnings or errors when a source is unavailable; the agent should report incomplete evidence rather than imply that every source was checked.

| Source | Environment variables | Notes |
| --- | --- | --- |
| GitHub | `GITHUB_TOKEN` | Optional for public repositories; recommended to avoid low unauthenticated API limits. |
| Slack | `SLACK_BOT_TOKEN` | The bot needs permission to read the requested channel and its message history/replies. |
| Jira Cloud | `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | Use your site URL, account email, and an API token. The base URL must use HTTPS. |

The identifiers and credential names are in `.env.example`. `run_release_analysis` takes no source or date arguments: it reads the configured source identifiers and computes the rolling seven-day window from the runtime clock. `eve dev` loads `.env.local`; restart a deployed service after changing environment values.

The source pagination, detail-fetch, analysis batch, output-size, and timeout settings are also in `.env.example`. Change those values there to adjust the workload without editing TypeScript. If you raise `RELEASE_NOTES_MAX_ANALYSIS_UNITS`, raise `RELEASE_NOTES_MAX_DRAFTS` to at least the same number. The date window stays fixed to seven rolling days.

## Ask for release analysis

Use the root agent's `run_release_analysis` workflow as the entry point. Configure source identifiers in `.env.local`; the agent uses the current time and collects only the preceding seven days. Example request:

> Analyze this week's release changes.

The workflow collects available evidence, correlates related items, analyzes the resulting product changes, and prepares a draft for the audience you select. It preserves source references and calls out missing or contradictory information. Review draft content and any approval prompts before handing material off for publication.

The workflow tool takes an empty input object. It reads source identifiers from `.env.local` and calculates its own date range, so the conversation never supplies those values.

### Example conversations

These are sample conversations to show the intended interaction; the example records and counts are fictional.

**Request a weekly customer draft**

> **Kavya:** Prepare this week's release notes.
>
> **Agent:** I collected 18 records. One Slack source was partial. I found the invoice print control move and a possible Pro-only e-invoice release. The e-invoice availability needs your confirmation. Which audience should I prepare?
>
> **Kavya:** Customer release notes. Approve the print change; hold the e-invoice item until I confirm the Pro rollout.
>
> **Agent:** I drafted the print change and included where to find the control if the collected evidence confirms its new location. Please review the draft. It has not been published.

**Ask about an uncertain Slack-only change**

> **Support:** Did anything change in Tally export this week?
>
> **Agent:** I found a Slack message saying CSV export was added, but no matching ticket or merged pull request in the collected sources. I can report it as an unverified change; I can’t confirm that it shipped. Please check with the release owner before telling customers.

## Web app and deployment

The web chat is under `apps/web`. `vercel.ts` composes the Next.js service and Eve routes. For a Vercel deployment, authenticate with Vercel, link a project, set production model and source credentials in the project's environment, then deploy:

```bash
eve link --project <project-name-or-id>
eve deploy --yes
```

Use `AI_GATEWAY_API_KEY` for Gateway models in deployed environments, or the provider's server-side API key for a direct provider. Do not use the local ChatGPT credential flow in production. A deployed service cannot connect to Ollama running on a developer's laptop; use a hosted model service or a separately reachable compatible endpoint.

## Project layout

```text
agent/
  agent.ts                    Root agent config
  instructions.md             Root behavior and release workflow rules
  tools/                      Analysis and review workflow tools
  lib/                        Analysis, correlation, and release note logic
  skills/                     Reusable release analysis procedure
  subagents/                  Collection, correlation, analysis, and writing agents
  channels/                   Eve HTTP and Slack channels
model/
  index.ts                    Shared provider and per-agent model selector
  README.md                   Provider options, credentials, and selection recipes
apps/web/                     Next.js session chat interface
scripts/                      Focused workflow and library checks
```

Each declared subagent has its own `agent.ts` and instructions. They import their model selection from `model/index.ts`, so provider-wide changes do not require editing each agent. For Eve model features beyond the shared environment selector, start with [model/README.md](model/README.md).

For a plain-language explanation of the Eve features used in this project, read [EVE_FEATURES.md](EVE_FEATURES.md).

## Useful commands

```bash
pnpm dev          # Eve terminal UI
pnpm dev:web      # Next.js web app
pnpm dev:all      # Vercel local web and Eve services
pnpm build        # Build Eve agent
pnpm build:web    # Build Next.js app
pnpm typecheck    # TypeScript type check
pnpm eval         # Run configured Eve evaluations
pnpm deploy       # Deploy with Eve CLI
```

Focused local scripts live in `scripts/` and can be run with `pnpm exec tsx scripts/<script-name>.ts`.

## Safety and data handling

Collected source content is passed to the configured model provider for analysis. Choose providers and credentials that fit your organization's data handling requirements. Limit each integration to the needed access. Treat analysis and release note outputs as drafts, validate claims against their source evidence, and honor review and approval decisions before external publication.
