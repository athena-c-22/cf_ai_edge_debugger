# cf_ai_edge_debugger

An AI-powered edge debugging assistant built entirely on Cloudflare's developer platform.
Paste your Cloudflare Workers logs or error traces and get instant root-cause analysis,
copy-paste-ready fixes, and performance suggestions — all streamed from the edge using
Llama 3.3 70B via Workers AI.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                    Cloudflare Pages (Frontend)                   │
│                  React + Vite · TypeScript · CSS                 │
│  ┌──────────┐   ┌─────────────────────────────────────────────┐ │
│  │ Sidebar  │   │              Chat Interface                  │ │
│  │ Sessions │   │  Paste logs → Markdown response rendered     │ │
│  └──────────┘   └─────────────────────────────────────────────┘ │
└─────────────────────────────┬────────────────────────────────────┘
                              │ HTTPS
                              ▼
┌──────────────────────────────────────────────────────────────────┐
│                   Cloudflare Worker (Backend)                    │
│                   src/index.ts · TypeScript                      │
│  Routes:                                                         │
│    POST /api/debug      → Start new debugging session            │
│    POST /api/chat       → Continue conversation                  │
│    GET  /api/history/:id → Retrieve session history              │
│    DELETE /api/history/:id → Clear session                       │
└──────┬───────────────────────────┬────────────────────────────────┘
       │                           │
       ▼                           ▼
┌─────────────────┐   ┌────────────────────────────────────────────┐
│  DebugWorkflow  │   │          DebugSession (Durable Object)     │
│  (Workflows)    │   │          Per-user conversation history      │
│                 │   │          Persistent across requests         │
│  Step 1: Triage │   │  Storage: { history: Message[] }           │
│  Step 2: Analysis│  └──────────────────────┬──────────────────────┘
│  Step 3: Fix    │                          │
│  Step 4: Store  │                          │
└────────┬────────┘                          │
         │                                   │
         └──────────────┬────────────────────┘
                        │
                        ▼
           ┌────────────────────────┐
           │      Workers AI        │
           │  Llama 3.3 70B Instruct│
           │  (@cf/meta/llama-3.3-  │
           │   70b-instruct-fp8-fast│
           └────────────────────────┘
```

### Components

| Component | Cloudflare Primitive | Purpose |
|-----------|---------------------|---------|
| Frontend | **Cloudflare Pages** | React chat UI, served at the edge globally |
| API Handler | **Workers** | Routes requests, orchestrates DO + Workflow |
| Session Memory | **Durable Objects** | Per-user conversation history, strongly consistent |
| LLM Inference | **Workers AI** | Llama 3.3 70B Instruct (fp8 fast variant) |
| Multi-step Reasoning | **Workflows** | 3-step chain: triage → analysis → fix |

---

## Features

- 🔍 **Log & trace analysis** — Paste any error output and get a structured diagnosis
- 🧠 **Session memory** — Conversation history persisted in Durable Objects per session
- ⚡ **Multi-step reasoning** — Workflows run triage, root-cause analysis, and fix generation as separate steps
- 💬 **Follow-up chat** — Continue the conversation to dig deeper into any issue
- 📝 **Markdown responses** — Code blocks, headings, and links rendered in the UI
- 🌍 **Edge-native** — Zero cold-start, globally distributed, no origin server

---

## Example Use Cases

### 1. Worker CPU Limit Exceeded
```
Error: Script exceeded CPU time limit.
Duration: 51ms CPU time
Worker: my-api-worker
```
→ AI identifies the expensive operation, suggests moving it to a Durable Object
or using streaming, and links to the CPU limits documentation.

### 2. KV Eventual Consistency Issue
```
KV GET returned null for key 'user:123' but key was just written 200ms ago
Environment: Production (multi-region)
```
→ AI explains eventual consistency in KV, recommends using Durable Objects for
strongly-consistent state, and provides a code migration example.

### 3. Fetch Handler Type Error
```
TypeError: Cannot read properties of undefined (reading 'headers')
  at Object.fetch (worker.js:42:18)
  at processTicksAndRejections (node:internal/process/task_queues:95:5)
```
→ AI identifies a missing null-check on the `request` object, provides a fixed
handler with proper null handling, and suggests defensive coding patterns.

### 4. CORS Preflight Failing
```
Access to fetch at 'https://api.example.workers.dev' from origin
'https://app.pages.dev' has been blocked by CORS policy:
Response to preflight request doesn't pass access control check
```
→ AI generates the correct `OPTIONS` handler with the required CORS headers.

---

## Deployment Instructions

### Prerequisites
- [Cloudflare account](https://dash.cloudflare.com/sign-up)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)
- Node.js 18+

### 1. Deploy the Worker

```bash
cd worker
npm install
wrangler deploy
```

Note the deployed URL (e.g. `https://cf-ai-edge-debugger.<your-subdomain>.workers.dev`).

### 2. Deploy the Frontend

```bash
cd frontend
npm install

# Set the Worker API URL
echo "VITE_API_URL=https://cf-ai-edge-debugger.<your-subdomain>.workers.dev/api" > .env

npm run build
wrangler pages deploy dist --project-name cf-ai-edge-debugger
```

Or connect your GitHub repository to Cloudflare Pages and set
`VITE_API_URL` as an environment variable in the Pages project settings.

### 3. Update the Worker CORS origin

Edit `worker/wrangler.toml` and set `FRONTEND_ORIGIN` to your Pages URL:

```toml
[vars]
FRONTEND_ORIGIN = "https://cf-ai-edge-debugger.pages.dev"
```

Then redeploy the worker:
```bash
cd worker && wrangler deploy
```

---

## Local Development

### Run the Worker locally

```bash
cd worker
npm install
wrangler dev
# Worker listens on http://localhost:8787
```

### Run the Frontend locally

```bash
cd frontend
npm install
npm run dev
# Vite dev server on http://localhost:5173
# Proxies /api/* to http://localhost:8787
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

> **Note:** Workers AI is not available in local `wrangler dev` mode by default.
> Use `wrangler dev --remote` to run against the real Workers AI service
> (requires a Cloudflare account).

---

## Design Trade-offs

### Why Durable Objects for session memory?

Durable Objects provide **strongly consistent, low-latency storage** colocated
with the Worker that accesses them. Each debugging session maps to a single DO
instance — this means conversation history is always up-to-date with no eventual
consistency surprises. The trade-off is that DOs are more expensive than KV for
read-heavy workloads, but for a debugging assistant where writes (appending messages)
are as frequent as reads, DOs are the right choice.

### Why Workflows for multi-step reasoning?

Cloudflare Workflows provide **durable execution** — if a step fails mid-way, it
can be retried without re-running earlier steps. This is important for LLM chains
where each step involves an API call that could time out. The three-step chain
(triage → analysis → fix) also produces better results than a single all-in-one
prompt because each step has a focused, constrained scope.

**Trade-off:** Workflows add latency (~1-2s overhead per step). The Worker falls
back to a direct Durable Object / AI call if the Workflow exceeds 25 seconds,
ensuring the user always gets a response.

### Why Llama 3.3 70B?

Llama 3.3 70B Instruct (fp8 fast variant) is available on Workers AI and provides
excellent code understanding and generation quality. The fp8 quantisation keeps
latency acceptable at the edge. A smaller model (e.g. Llama 3.2 3B) would be
faster but produces noticeably lower-quality debugging suggestions for complex
stack traces.

### Why Cloudflare Pages for the frontend?

Pages provides **global edge delivery** for static assets with zero configuration,
and integrates natively with Workers (same account, same network). The React +
Vite stack was chosen for its minimal footprint and fast builds. No server-side
rendering was needed since all dynamic content comes from the Worker API.

### CORS strategy

The Worker sets `Access-Control-Allow-Origin` to the known Pages origin
(configured via `FRONTEND_ORIGIN` env var) rather than `*`. This prevents
cross-origin abuse of the AI endpoint. In development, `wrangler dev` serves
both the Worker and the Vite dev server (via proxy), so no CORS issues arise
locally.

---

## Project Structure

```
cf_ai_edge_debugger/
├── worker/                     # Cloudflare Worker (backend)
│   ├── src/
│   │   ├── index.ts            # Main fetch handler + routing
│   │   ├── debugSession.ts     # Durable Object (session memory + LLM calls)
│   │   └── workflow.ts         # Multi-step reasoning Workflow
│   ├── wrangler.toml           # Worker, DO, Workflow, AI bindings
│   ├── package.json
│   └── tsconfig.json
├── frontend/                   # Cloudflare Pages (React UI)
│   ├── src/
│   │   ├── App.tsx             # Root component, session state
│   │   ├── App.css
│   │   ├── main.tsx            # React entry point
│   │   ├── index.css           # Global styles
│   │   ├── vite-env.d.ts       # Vite env type declarations
│   │   └── components/
│   │       ├── Chat.tsx        # Chat interface
│   │       ├── Chat.css
│   │       ├── Sidebar.tsx     # Session list
│   │       └── Sidebar.css
│   ├── index.html
│   ├── vite.config.ts
│   ├── wrangler.toml           # Pages build config
│   ├── package.json
│   ├── tsconfig.json
│   └── tsconfig.node.json
├── PROMPTS.md                  # AI prompts used + refinement history
└── README.md                   # This file
```

---

## API Reference

### `POST /api/debug`

Start a new debugging session with initial logs/trace.

**Request body:**
```json
{
  "logs": "TypeError: Cannot read properties of undefined...",
  "sessionId": "optional-existing-session-id",
  "context": "Optional: Cloudflare Workers KV, production environment"
}
```

**Response:**
```json
{
  "sessionId": "uuid-v4",
  "reply": "## Triage\nRuntimeError: ...\n\n## Root Cause\n..."
}
```

### `POST /api/chat`

Continue an existing debugging session.

**Request body:**
```json
{
  "sessionId": "uuid-v4",
  "message": "What if I'm using KV instead of Durable Objects?"
}
```

**Response:**
```json
{
  "sessionId": "uuid-v4",
  "reply": "If you switch to KV, note that..."
}
```

### `GET /api/history/:sessionId`

Retrieve the full conversation history for a session.

**Response:**
```json
{
  "history": [
    { "role": "user", "content": "TypeError: ..." },
    { "role": "assistant", "content": "## Triage\n..." }
  ]
}
```

### `DELETE /api/history/:sessionId`

Clear a session's conversation history.

**Response:**
```json
{ "cleared": true }
```

---

## Resources

- [Cloudflare Agents documentation](https://developers.cloudflare.com/agents/)
- [Workers AI — Llama 3.3](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
- [Durable Objects](https://developers.cloudflare.com/durable-objects/)
- [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)
- [Cloudflare Pages](https://developers.cloudflare.com/pages/)
