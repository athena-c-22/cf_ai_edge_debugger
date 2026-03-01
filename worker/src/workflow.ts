/**
 * DebugWorkflow – Cloudflare Workflow
 *
 * Multi-step reasoning pipeline:
 *   Step 1 – Triage: classify error type and severity
 *   Step 2 – Analysis: deep-dive root cause with LLM
 *   Step 3 – Fix: generate a concrete, actionable fix
 *   Step 4 – Store result in the DebugSession Durable Object
 */

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from "cloudflare:workers";
import type { Env } from "./index";

interface WorkflowParams {
  sessionId: string;
  logs: string;
  context: string;
}

type LLMMessage = { role: "system" | "user" | "assistant"; content: string };

export class DebugWorkflow extends WorkflowEntrypoint<Env, WorkflowParams> {
  async run(event: WorkflowEvent<WorkflowParams>, step: WorkflowStep) {
    const { sessionId, logs, context } = event.payload;

    // ------------------------------------------------------------------
    // Step 1 – Triage: classify the error
    // ------------------------------------------------------------------
    const triage = await step.do("triage", async () => {
      const messages: LLMMessage[] = [
        {
          role: "system",
          content:
            "You are a Cloudflare edge-computing error triage specialist. " +
            "Classify the log/error trace provided into ONE of: " +
            "[RuntimeError, NetworkError, ConfigError, PerformanceIssue, SecurityIssue, UnknownError]. " +
            "Reply with ONLY the class name and a one-sentence description, e.g.: " +
            "RuntimeError: Uncaught exception due to missing null check on line 42.",
        },
        {
          role: "user",
          content: context
            ? `Context: ${context}\n\nLogs:\n\`\`\`\n${logs}\n\`\`\``
            : `Logs:\n\`\`\`\n${logs}\n\`\`\``,
        },
      ];
      return runLLM(this.env, messages);
    });

    // ------------------------------------------------------------------
    // Step 2 – Analysis: root cause explanation
    // ------------------------------------------------------------------
    const analysis = await step.do("analysis", async () => {
      const messages: LLMMessage[] = [
        {
          role: "system",
          content:
            "You are an expert Cloudflare Workers and edge-computing debugger. " +
            "Given the triage classification and the original logs, explain the root cause in detail. " +
            "Focus on WHY the error occurs. Be concise (max 3 paragraphs).",
        },
        {
          role: "user",
          content: `Triage result: ${triage}\n\nOriginal logs:\n\`\`\`\n${logs}\n\`\`\``,
        },
      ];
      return runLLM(this.env, messages);
    });

    // ------------------------------------------------------------------
    // Step 3 – Fix: actionable fix with code example
    // ------------------------------------------------------------------
    const fix = await step.do("fix", async () => {
      const messages: LLMMessage[] = [
        {
          role: "system",
          content:
            "You are an expert Cloudflare Workers and edge-computing debugger. " +
            "Based on the root cause analysis, provide:\n" +
            "1. A specific, copy-paste-ready code fix (use fenced code blocks).\n" +
            "2. One relevant performance or reliability optimisation.\n" +
            "3. Any relevant Cloudflare documentation links (use real URLs).\n" +
            "Format your response in Markdown.",
        },
        {
          role: "user",
          content: `Root cause analysis:\n${analysis}`,
        },
      ];
      return runLLM(this.env, messages);
    });

    // ------------------------------------------------------------------
    // Step 4 – Compose final reply and store in Durable Object
    // ------------------------------------------------------------------
    const reply = await step.do("store", async () => {
      const composed = `## Triage\n${triage}\n\n## Root Cause\n${analysis}\n\n## Fix & Optimisation\n${fix}`;

      // Store assistant reply in the Durable Object
      const id = this.env.DEBUG_SESSION.idFromName(sessionId);
      const stub = this.env.DEBUG_SESSION.get(id);
      await stub.fetch(
        new Request("https://do/message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "assistant", content: composed }),
        })
      );
      return composed;
    });

    return { reply };
  }
}

// ---------------------------------------------------------------------------
// Helper: call Workers AI
// ---------------------------------------------------------------------------

async function runLLM(env: Env, messages: LLMMessage[]): Promise<string> {
  const response = await env.AI.run(
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast" as Parameters<Ai["run"]>[0],
    { messages } as AiTextGenerationInput
  ) as AiTextGenerationOutput;

  if (typeof response === "object" && "response" in response && response.response) {
    return response.response;
  }
  return "";
}
