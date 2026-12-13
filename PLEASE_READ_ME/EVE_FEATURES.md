 # How Doremi uses Eve

Doremi uses Eve as the framework that connects its AI agents, project tools, workflows, and human approval process. Each feature has a specific responsibility, allowing Doremi to do more than simply summarize messages or generate text.

## 1. Main Agent — The coordinator

The main agent is the entry point for users. It understands requests and decides which project workflow or tool should handle them.

In Doremi, it directs release-analysis requests to the main release-analysis workflow instead of trying to perform every task itself. Its instructions also establish important rules: rely on collected evidence, communicate uncertainty, and never claim that a release note has been published when it has only been drafted.

**Why we use it:** To give users one place to interact with Doremi while keeping the actual work organized and predictable.

## 2. Subagents — Specialized team members

Doremi uses three specialist agents, each responsible for a different part of the analysis:

- **Evidence Correlator:** Examines candidate pairs of GitHub, Slack, and Jira records to determine whether they describe the same change.
- **Analysis Agent:** Evaluates the combined evidence to determine what happened, whether the change was released, who can access it, and what remains uncertain.
- **Release Note Writer:** Converts approved assessments into clear customer-facing or internal release notes.

The data collection process is handled by project code rather than another AI agent. This keeps API retrieval separate from the model's reasoning.

**Why we use them:** Specialized responsibilities make the system easier to understand, test, and improve. The writer does not decide whether something shipped; it works from facts already assessed and approved.

## 3. Tools — Connecting AI decisions to real code

Eve allows agents and workflows to use tools that execute actual project code.

Doremi has custom tools for collecting GitHub, Slack, and Jira information, running release analysis, reviewing correlation candidates, and handling parts of the approval and export process.

These tools also allow deterministic checks to run alongside AI reasoning. For example, Doremi can validate evidence references and reject a draft that refers to an unknown change.

**Why we use them:** An AI agent should not have to guess or simulate operations. Tools let Doremi retrieve real information, apply validation rules, and perform controlled actions.

## 4. Workflows — The release-analysis pipeline

The central release-analysis process is implemented as an Eve workflow.

It follows an ordered sequence:

1. Collect information from the selected GitHub repository, Slack channel, and Jira project.
2. Normalize the collected information into a common evidence format.
3. Find possible relationships between records and verify them.
4. Build analysis units and assess what actually happened.
5. Ask a person to select the audience and approve the changes.
6. Generate release-note drafts.
7. Ask for a final human review and produce the approved export package.

The workflow also handles partial failures and records its progress around human questions, so the process can continue after a person responds.

**Why we use it:** Release analysis involves multiple dependent steps and human decisions. A workflow makes the process structured, traceable, and easier to resume than a single large agent prompt.

## 5. Project API Integrations — Accessing GitHub, Slack, and Jira

Doremi uses custom API clients to collect development evidence from three sources:

- **GitHub:** Pull requests, commits, and repository activity.
- **Slack:** Channel messages and relevant discussion threads.
- **Jira:** Issues, descriptions, status, and related project information.

The API tokens are stored in environment variables, not in agent instructions. Each collector retrieves only the information its connected account is permitted to access.

These are integrations implemented in Doremi's own code. They are separate from Eve's built-in Connections feature.

**Why we use them:** Important release information is spread across different tools. Collecting it in one place helps Doremi understand the full story behind a change.

## 6. Human-in-the-Loop — Keeping people in control

Doremi uses Eve's human-question mechanism to pause the workflow and request decisions from a person.

There are three important checkpoints:

- **Audience selection:** Decide whether the notes are for customers or internal teams.
- **Change approval:** Choose which assessed changes should be included.
- **Final review:** Approve, request a revision, or reject the generated notes.

Doremi does not publish release notes automatically. The final output is prepared for human review and handoff.

**Why we use it:** A technically completed change is not necessarily available to customers. Human approval helps prevent inaccurate or premature announcements.

## 7. Channels — Making Doremi accessible

Eve's channel system provides the interface through which people interact with the agent.

Doremi uses web chat for direct interaction and Slack as a team-facing communication channel. Slack is also the intended destination for scheduled review requests, allowing team members to participate without having to open the web interface.

The Slack channel used for talking to Doremi is distinct from the Slack API collector that reads project discussions.

**Why we use them:** Teams should be able to interact with their release assistant from the tools they already use.

## 8. Schedules — Automating recurring reviews

Doremi uses Eve's scheduling capability to define a weekly release-evidence review.

The schedule is configured to run on Thursday afternoon in the Gurugram time zone. It collects evidence from the previous seven days and starts the review process through Slack.

The schedule starts the workflow; it does not independently approve or publish release notes.

**Why we use it:** Teams do not have to remember to manually start every weekly review, while final decisions remain under human control.

## 9. Skills — Giving agents focused instructions

Doremi uses Eve's skill system to keep detailed domain-specific instructions separate from the agents' main instructions.

For example, the release-analysis skill explains how to handle uncertain release status, rollbacks, limited rollouts, missing evidence, and customer availability.

Agents can use relevant guidance without having every rule placed in one enormous instruction file.

**Why we use them:** Skills keep agent instructions focused and make domain rules easier to maintain as the project grows.

## 10. Sandbox — A workspace for generated files

Doremi uses Eve's sandbox capability as the destination for generated release-note files.

After the approval process, the workflow prepares two outputs:

- **Markdown:** Human-readable customer-facing or internal release notes.
- **JSON:** A structured release package containing assessments, metadata, and evidence references.

These files are review artifacts, not public announcements.

**Why we use it:** Generated outputs need a controlled place to be stored before anyone shares or publishes them.

## 11. Model Configuration — Changing the AI without rewriting agents

Doremi keeps its model configuration in a shared model module. The main agent and specialist agents use this configuration rather than each defining their own model connection.

Environment variables control the selected model and its connection settings. This makes it possible to switch between supported providers or models without rewriting the agents' responsibilities.

**Why we use it:** Model choice should be an infrastructure decision, not something that is tightly coupled to the release-analysis logic.

---

## Putting it all together

Eve provides the framework, while Doremi provides the release-management logic.

Eve handles agent orchestration, specialist agents, workflows, human questions, channels, schedules, skills, and sandbox integration. Doremi supplies the GitHub, Slack, and Jira collectors, evidence normalization, correlation logic, validation rules, release decisions, and note-generation rules.

The result is a system that does not simply turn development activity into polished text. It builds an evidence-backed view of what changed, checks what was actually released, asks people to make the important decisions, and prepares release notes for review.