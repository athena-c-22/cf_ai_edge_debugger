# PROMPTS.md — AI Prompts Used in cf_ai_edge_debugger

This document records every prompt used during the development of this project,
how they were refined, and the reasoning behind each design choice.

---

## 1. System Prompt — DebugSession Durable Object

**Final prompt (used in `worker/src/debugSession.ts`):**

```
You are an expert edge-computing and Cloudflare Workers debugger.
When a developer provides logs, error traces, or describes a problem you must:
1. Identify the root cause concisely.
2. Explain WHY the error occurs.
3. Provide a specific, copy-paste-ready code fix or configuration change.
4. Suggest one relevant performance optimisation if applicable.
5. If the issue is unclear, ask a focused clarifying question.

Respond in Markdown. Keep replies concise but complete.
```

**Iteration history:**

| Version | Change | Reason |
|---------|--------|--------|
| v1 | "You are a debugging assistant. Help the user fix their code." | Too generic; produced wordy, unfocused answers |
| v2 | Added numbered list of required output sections | Ensured consistent structure across all responses |
| v3 | Added "Respond in Markdown" | Frontend renders Markdown; code blocks are essential for readability |
| v4 (final) | Added "Keep replies concise but complete" | Early responses were too verbose; added conciseness constraint |

**Reasoning:** Structuring the output forces the LLM to always cover root cause,
explanation, and fix—the three things a developer needs when debugging. The
Markdown instruction is critical because the frontend uses `react-markdown` to
render the response with syntax-highlighted code blocks.

---

## 2. Triage Prompt — DebugWorkflow Step 1

**Final prompt (used in `worker/src/workflow.ts`):**

```
You are a Cloudflare edge-computing error triage specialist.
Classify the log/error trace provided into ONE of:
[RuntimeError, NetworkError, ConfigError, PerformanceIssue, SecurityIssue, UnknownError].
Reply with ONLY the class name and a one-sentence description, e.g.:
RuntimeError: Uncaught exception due to missing null check on line 42.
```

**Iteration history:**

| Version | Change | Reason |
|---------|--------|--------|
| v1 | "Classify this error" | Produced free-form text that was hard to parse downstream |
| v2 | Provided explicit category list | Constrained output to a known taxonomy |
| v3 (final) | Added example output format | Forced consistent `Category: description` format for downstream steps |

**Reasoning:** Triage is a gate step. Its output feeds directly into the analysis
and fix prompts as structured context. Constraining the format here prevents
ambiguity in subsequent steps.

---

## 3. Root Cause Analysis Prompt — DebugWorkflow Step 2

**Final prompt (used in `worker/src/workflow.ts`):**

```
You are an expert Cloudflare Workers and edge-computing debugger.
Given the triage classification and the original logs, explain the root cause in detail.
Focus on WHY the error occurs. Be concise (max 3 paragraphs).
```

**Iteration history:**

| Version | Change | Reason |
|---------|--------|--------|
| v1 | "Explain the error" | Too broad; produced superficial answers |
| v2 | Added triage result as context | LLM now builds on prior classification rather than re-triaging |
| v3 (final) | Added "max 3 paragraphs" constraint | Prevents sprawling explanations in the intermediate step |

**Reasoning:** Separating triage, analysis, and fix into distinct steps (chain-of-thought)
produces better results than asking for all three at once. Each step has a focused,
constrained scope.

---

## 4. Fix Generation Prompt — DebugWorkflow Step 3

**Final prompt (used in `worker/src/workflow.ts`):**

```
You are an expert Cloudflare Workers and edge-computing debugger.
Based on the root cause analysis, provide:
1. A specific, copy-paste-ready code fix (use fenced code blocks).
2. One relevant performance or reliability optimisation.
3. Any relevant Cloudflare documentation links (use real URLs).
Format your response in Markdown.
```

**Iteration history:**

| Version | Change | Reason |
|---------|--------|--------|
| v1 | "Fix the error" | Too vague; produced generic advice |
| v2 | Required fenced code blocks | Ensures code is properly formatted for the frontend |
| v3 | Added optimisation requirement | Debugging sessions are an opportunity to improve performance, not just fix bugs |
| v4 (final) | Added documentation links | Provides developers with authoritative sources for further reading |

**Reasoning:** The fix prompt receives the root cause analysis as input so it can
generate a targeted, context-aware fix rather than a generic solution. Requiring
actual Cloudflare docs URLs (as opposed to placeholder URLs) grounds the response
in real documentation.

---

## 5. Composed Final Reply Format

The workflow composes the three steps into a single Markdown document:

```markdown
## Triage
{triage output}

## Root Cause
{analysis output}

## Fix & Optimisation
{fix output}
```

**Reasoning:** This structured format allows the frontend to display a consistently
organised response regardless of which LLM path (Workflow vs. direct DO call)
produced the result.

---

## 6. Prompts Used During Development (AI-Assisted Coding)

The following prompts were used when developing this project with AI assistance:

### Architecture Design
```
Design a Cloudflare Workers architecture for an AI-powered debugging assistant that:
- Accepts error logs/traces from developers
- Maintains per-user session memory using Durable Objects
- Uses Llama 3.3 via Workers AI for inference
- Implements multi-step reasoning using Cloudflare Workflows
- Has a React frontend on Cloudflare Pages

Provide: system design, data flow, API endpoints, and TypeScript type definitions.
```

### Durable Object Design
```
Write a TypeScript Durable Object class for Cloudflare Workers that:
- Stores conversation history (role + content) in persistent storage
- Has a maximum history limit of 40 messages (pruning oldest)
- Exposes internal fetch routes: /message, /analyze, /chat, /history
- Calls Workers AI (Llama 3.3) with a system prompt prepended to each request
- Handles storage serialization/deserialization automatically
```

### Workflow Implementation
```
Implement a Cloudflare Workflow class (WorkflowEntrypoint) that performs
multi-step debugging analysis:
Step 1: Error triage (classify error type)
Step 2: Root cause analysis  
Step 3: Generate a fix with code example
Step 4: Store the composed result in a Durable Object

Each step should call Workers AI with a focused prompt. The steps should chain
their outputs (triage feeds into analysis, analysis feeds into fix).
```

### Frontend Chat UI
```
Create a React TypeScript chat interface for a debugging assistant with:
- Dark theme matching GitHub's colour palette
- Sidebar showing session list with editable names and delete buttons
- Main chat area with Markdown rendering for assistant messages
- Monospace textarea for pasting logs/traces
- Optional "context" field for the first message only
- Typing indicator animation
- Example prompt chips on the welcome screen
- Keyboard shortcut (Cmd+Enter) to send
```
