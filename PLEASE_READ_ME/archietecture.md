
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
   
flowchart TB
    subgraph INTERFACE["EVE — User Interaction"]
        WEB["Web Chat"]
        SLACK["Slack Channel"]
        SCHEDULE["Weekly Schedule<br/>Thursday · Gurugram"]
    end

    MAIN["Main Agent<br/>Understands requests and routes work"]

    WEB --> MAIN
    SLACK --> MAIN
    SCHEDULE --> WF

    subgraph EVE["EVE — Agent Framework"]
        MAIN
        SKILLS["Skills<br/>Release analysis rules"]
        MODELS["Shared Model Configuration"]
        CORR["Evidence Correlator"]
        ANALYST["Analysis Agent"]
        WRITER["Release Note Writer"]
        QUESTIONS["Human Questions<br/>Audience · Change Approval · Final Review"]
        SANDBOX["Sandbox<br/>Markdown + JSON exports"]
    end

    MAIN --> WF

    subgraph DOREMI["DOREMI — Project Logic"]
        WF["Release Analysis Workflow"]

        subgraph COLLECTION["1. Evidence Collection"]
            GH["GitHub Collector"]
            SC["Slack Collector"]
            JC["Jira Collector"]
            NORMALIZE["Normalize Records<br/>Common Evidence Format"]
        end

        subgraph CORRELATION["2. Evidence Correlation"]
            DETERMINISTIC["Deterministic Matching"]
            SEMANTIC["Semantic Matching"]
            UNITS["Build Analysis Units"]
        end

        subgraph ASSESSMENT["3. Release Assessment"]
            VALIDATE["Validate Evidence<br/>Quotes · IDs · References"]
            SELECT["Select Eligible Changes"]
        end

        subgraph GENERATION["4. Release Note Generation"]
            DRAFT["Generate Drafts"]
            REVIEW["Validate Drafts"]
            PACKAGE["Build Release Package"]
        end
    end

    WF --> GH
    WF --> SC
    WF --> JC

    GH --> NORMALIZE
    SC --> NORMALIZE
    JC --> NORMALIZE

    NORMALIZE --> DETERMINISTIC
    NORMALIZE --> SEMANTIC
    DETERMINISTIC --> UNITS
    SEMANTIC --> CORR
    CORR --> UNITS

    UNITS --> ANALYST
    ANALYST --> VALIDATE
    VALIDATE --> SELECT

    SELECT --> QUESTIONS
    QUESTIONS -->|Approved changes| WRITER
    WRITER --> DRAFT
    DRAFT --> REVIEW
    REVIEW --> QUESTIONS
    QUESTIONS -->|Final approval| PACKAGE
    PACKAGE --> SANDBOX

    SKILLS -.-> MAIN
    SKILLS -.-> CORR
    SKILLS -.-> ANALYST
    SKILLS -.-> WRITER

    MODELS -.-> MAIN
    MODELS -.-> CORR
    MODELS -.-> ANALYST
    MODELS -.-> WRITER

    SLACK -.->|Scheduled review destination| QUESTIONS

```
