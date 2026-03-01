/**
 * DebugSession – Durable Object
 *
 * Stores the conversation history for a single debugging session and
 * communicates with Workers AI (Llama 3.3) to produce responses.
 *
 * Internal fetch routes (called only from the Worker):
 *   POST /message     – Append a raw message (role + content) to history
 *   POST /analyze     – Run initial log analysis and store assistant reply
 *   POST /chat        – Continue the conversation with a new user message
 *   GET  /history     – Return the full conversation history
 *   DELETE /history   – Clear the conversation history
 */

import type { Env } from "./index";

// Maximum number of messages kept in memory (oldest are pruned)
const MAX_HISTORY = 40;

const SYSTEM_PROMPT = `You are an expert edge-computing and Cloudflare Workers debugger.
When a developer provides logs, error traces, or describes a problem you must:
1. Identify the root cause concisely.
2. Explain WHY the error occurs.
3. Provide a specific, copy-paste-ready code fix or configuration change.
4. Suggest one relevant performance optimisation if applicable.
5. If the issue is unclear, ask a focused clarifying question.

Respond in Markdown. Keep replies concise but complete.`;

interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export class DebugSession implements DurableObject {
  private state: DurableObjectState;
  private env: Env;
  private history: Message[] = [];

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    // Lazily load persisted history on first access
    if (this.history.length === 0) {
      const stored = await this.state.storage.get<Message[]>("history");
      if (stored) this.history = stored;
    }

    const url = new URL(request.url);

    switch (url.pathname) {
      case "/message":
        return this.handleAppendMessage(request);
      case "/analyze":
        return this.handleAnalyze(request);
      case "/chat":
        return this.handleChat(request);
      case "/history":
        if (request.method === "DELETE") return this.handleClearHistory();
        return this.handleGetHistory();
      default:
        return new Response("Not found", { status: 404 });
    }
  }

  // Append a raw message without invoking the LLM
  private async handleAppendMessage(request: Request): Promise<Response> {
    const msg = (await request.json()) as Message;
    this.history.push(msg);
    await this.persistHistory();
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Analyse an initial log/trace – builds the first turn of the conversation
  private async handleAnalyze(request: Request): Promise<Response> {
    const { logs, context } = (await request.json()) as {
      logs: string;
      context: string;
    };

    const userMessage = context
      ? `Context: ${context}\n\nLogs / Error trace:\n\`\`\`\n${logs}\n\`\`\``
      : `Logs / Error trace:\n\`\`\`\n${logs}\n\`\`\``;

    // Replace any existing first user message with the new one
    if (this.history.length === 0 || this.history[0].role !== "user") {
      this.history.unshift({ role: "user", content: userMessage });
    } else {
      this.history[0] = { role: "user", content: userMessage };
    }

    const reply = await this.callLLM();
    this.history.push({ role: "assistant", content: reply });
    await this.persistHistory();
    return new Response(JSON.stringify({ reply }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Continue the conversation with a new user message
  private async handleChat(request: Request): Promise<Response> {
    const { message } = (await request.json()) as { message: string };
    this.history.push({ role: "user", content: message });
    const reply = await this.callLLM();
    this.history.push({ role: "assistant", content: reply });
    await this.persistHistory();
    return new Response(JSON.stringify({ reply }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  private handleGetHistory(): Response {
    return new Response(JSON.stringify({ history: this.history }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  private async handleClearHistory(): Promise<Response> {
    this.history = [];
    await this.state.storage.delete("history");
    return new Response(JSON.stringify({ cleared: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // ---------------------------------------------------------------------------
  // LLM call
  // ---------------------------------------------------------------------------

  private async callLLM(): Promise<string> {
    // Prepend the system prompt for every request
    const messages: Message[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...this.history.slice(-MAX_HISTORY),
    ];

    const response = await this.env.AI.run(
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast" as Parameters<Ai["run"]>[0],
      { messages } as AiTextGenerationInput
    ) as AiTextGenerationOutput;

    if (typeof response === "object" && "response" in response && response.response) {
      return response.response;
    }
    return "I was unable to generate a response. Please try again.";
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  private async persistHistory(): Promise<void> {
    // Keep history bounded
    if (this.history.length > MAX_HISTORY) {
      this.history = this.history.slice(this.history.length - MAX_HISTORY);
    }
    await this.state.storage.put("history", this.history);
  }
}
