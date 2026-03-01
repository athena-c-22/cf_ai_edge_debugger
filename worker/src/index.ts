/**
 * cf_ai_edge_debugger – Main Worker Entry Point
 *
 * Routes:
 *   POST /api/debug          – Send a log/error trace for analysis
 *   POST /api/chat           – Continue a debug conversation
 *   GET  /api/history/:id    – Retrieve session history
 *   DELETE /api/history/:id  – Clear session history
 *
 * All state is stored in a Durable Object (DebugSession).
 * LLM inference uses Workers AI (Llama 3.3 70B Instruct).
 */

import { DebugSession } from "./debugSession";
import { DebugWorkflow } from "./workflow";

export { DebugSession, DebugWorkflow };

export interface Env {
  AI: Ai;
  DEBUG_SESSION: DurableObjectNamespace;
  DEBUG_WORKFLOW: Workflow;
  FRONTEND_ORIGIN: string;
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = env.FRONTEND_ORIGIN || "*";
    const cors = corsHeaders(origin);

    // Handle pre-flight CORS requests
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // POST /api/debug  – initial log/trace analysis (starts a new session)
      if (path === "/api/debug" && request.method === "POST") {
        return handleDebug(request, env, cors);
      }

      // POST /api/chat  – continue an existing debug conversation
      if (path === "/api/chat" && request.method === "POST") {
        return handleChat(request, env, cors);
      }

      // GET /api/history/:sessionId
      const historyMatch = path.match(/^\/api\/history\/([^/]+)$/);
      if (historyMatch && request.method === "GET") {
        return handleGetHistory(historyMatch[1], env, cors);
      }

      // DELETE /api/history/:sessionId
      if (historyMatch && request.method === "DELETE") {
        return handleDeleteHistory(historyMatch[1], env, cors);
      }

      return jsonResponse({ error: "Not found" }, 404, cors);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({ error: message }, 500, cors);
    }
  },
};

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleDebug(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const body = (await request.json()) as {
    sessionId?: string;
    logs: string;
    context?: string;
  };

  if (!body.logs || typeof body.logs !== "string") {
    return jsonResponse({ error: "Missing or invalid `logs` field" }, 400, cors);
  }

  const sessionId = body.sessionId || crypto.randomUUID();

  // Kick off a Workflow for multi-step reasoning
  const instance = await env.DEBUG_WORKFLOW.create({
    params: {
      sessionId,
      logs: body.logs,
      context: body.context ?? "",
    },
  });

  // Also store the initial user message in the Durable Object immediately
  const stub = getSessionStub(env, sessionId);
  await stub.fetch(
    new Request("https://do/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "user", content: body.logs }),
    })
  );

  // Wait for workflow result (short timeout; falls back to streaming DO directly)
  let result: string;
  try {
    const status = await Promise.race([
      waitForWorkflow(instance),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), 25_000)
      ),
    ]);
    result = status as string;
  } catch {
    // Workflow timed-out or failed – fall back to direct AI call via DO
    const stub2 = getSessionStub(env, sessionId);
    const res = await stub2.fetch(
      new Request("https://do/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logs: body.logs, context: body.context ?? "" }),
      })
    );
    const data = (await res.json()) as { reply: string };
    result = data.reply;
  }

  return jsonResponse({ sessionId, reply: result }, 200, cors);
}

async function handleChat(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const body = (await request.json()) as {
    sessionId: string;
    message: string;
  };

  if (!body.sessionId || !body.message) {
    return jsonResponse(
      { error: "Missing `sessionId` or `message`" },
      400,
      cors
    );
  }

  const stub = getSessionStub(env, body.sessionId);
  const res = await stub.fetch(
    new Request("https://do/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: body.message }),
    })
  );

  const data = (await res.json()) as { reply: string };
  return jsonResponse(
    { sessionId: body.sessionId, reply: data.reply },
    200,
    cors
  );
}

async function handleGetHistory(
  sessionId: string,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const stub = getSessionStub(env, sessionId);
  const res = await stub.fetch(new Request("https://do/history"));
  const data = await res.json();
  return jsonResponse(data, 200, cors);
}

async function handleDeleteHistory(
  sessionId: string,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const stub = getSessionStub(env, sessionId);
  await stub.fetch(new Request("https://do/history", { method: "DELETE" }));
  return jsonResponse({ cleared: true }, 200, cors);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getSessionStub(env: Env, sessionId: string): DurableObjectStub {
  const id = env.DEBUG_SESSION.idFromName(sessionId);
  return env.DEBUG_SESSION.get(id);
}

async function waitForWorkflow(instance: WorkflowInstance): Promise<string> {
  // Poll until the workflow reaches a terminal state
  while (true) {
    const status = await instance.status();
    if (status.status === "complete") {
      const output = status.output as { reply: string } | undefined;
      return output?.reply ?? "Analysis complete.";
    }
    if (status.status === "errored") {
      throw new Error("Workflow errored");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}
