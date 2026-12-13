
## Architecture

Doremi is built on Eve and combines specialized AI agents, deterministic project logic, and human approval to produce evidence-backed release notes.

The architecture has four major stages:

1. **Evidence Collection:** Collect development activity from GitHub, Slack, and Jira, then normalize it into a common evidence format.
2. **Evidence Correlation:** Combine deterministic matching with AI-assisted semantic correlation to identify records describing the same change.
3. **Release Assessment:** Analyze implementation and release status, validate supporting evidence, and ask humans which changes should be included.
4. **Release Note Generation:** Generate customer-facing or internal drafts, validate them, obtain final approval, and export Markdown and JSON files.

Eve provides the agent orchestration, subagents, workflows, human questions, channels, schedules, skills, model configuration, and sandbox capabilities. Doremi implements the source collectors, correlation logic, validation, release assessment, and packaging.

```mermaid
flowchart TB
   ![alt text](image-1.png)
```
