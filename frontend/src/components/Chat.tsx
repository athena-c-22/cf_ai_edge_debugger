import { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import type { ChatMessage, Session } from "../App";
import "./Chat.css";

interface Props {
  session: Session;
  loading: boolean;
  onUpdateMessages: (msgs: ChatMessage[]) => void;
  onSendDebug: (logs: string, context: string) => Promise<string>;
  onSendChat: (message: string) => Promise<string>;
}

export default function Chat({
  session,
  loading,
  onUpdateMessages,
  onSendDebug,
  onSendChat,
}: Props) {
  const [input, setInput] = useState("");
  const [context, setContext] = useState("");
  const [showContext, setShowContext] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isFirstMessage = session.messages.length === 0;

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [session.messages, loading]);

  async function handleSend() {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      role: "user",
      content: text,
      timestamp: Date.now(),
    };

    const updatedMsgs = [...session.messages, userMsg];
    onUpdateMessages(updatedMsgs);
    setInput("");

    let reply: string;
    if (isFirstMessage) {
      reply = await onSendDebug(text, context);
    } else {
      reply = await onSendChat(text);
    }

    const assistantMsg: ChatMessage = {
      role: "assistant",
      content: reply,
      timestamp: Date.now(),
    };
    onUpdateMessages([...updatedMsgs, assistantMsg]);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="chat-container">
      {/* Header */}
      <div className="chat-header">
        <span className="chat-session-name">{session.label}</span>
        <span className="chat-hint">Powered by Llama 3.3 · Cloudflare Workers AI</span>
      </div>

      {/* Messages */}
      <div className="messages-area">
        {session.messages.length === 0 && (
          <div className="welcome-message">
            <h3>🔍 Paste your logs or error trace below</h3>
            <p>
              I'll analyze the root cause, explain why it's happening, and provide
              a fix. You can keep chatting to dig deeper.
            </p>
            <div className="example-prompts">
              <p className="examples-label">Example inputs:</p>
              <button
                className="example-chip"
                onClick={() =>
                  setInput(
                    "TypeError: Cannot read properties of undefined (reading 'headers')\n  at Object.fetch (worker.js:42:18)"
                  )
                }
              >
                Worker TypeError
              </button>
              <button
                className="example-chip"
                onClick={() =>
                  setInput(
                    "Error: Script exceeded CPU time limit.\nDuration: 51ms CPU time"
                  )
                }
              >
                CPU Limit Error
              </button>
              <button
                className="example-chip"
                onClick={() =>
                  setInput(
                    "KV GET returned null for key 'user:123' but key was just written 200ms ago"
                  )
                }
              >
                KV Consistency Issue
              </button>
            </div>
          </div>
        )}

        {session.messages.map((msg, idx) => (
          <div key={idx} className={`message ${msg.role}`}>
            <div className="message-bubble">
              {msg.role === "assistant" ? (
                <ReactMarkdown>{msg.content}</ReactMarkdown>
              ) : (
                <pre className="user-pre">{msg.content}</pre>
              )}
            </div>
            <span className="message-time">
              {new Date(msg.timestamp).toLocaleTimeString()}
            </span>
          </div>
        ))}

        {loading && (
          <div className="message assistant">
            <div className="message-bubble typing">
              <span className="dot" />
              <span className="dot" />
              <span className="dot" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input area */}
      <div className="input-area">
        {isFirstMessage && (
          <div className="context-toggle">
            <button
              className="context-btn"
              onClick={() => setShowContext((v) => !v)}
            >
              {showContext ? "▲ Hide context" : "▼ Add context (optional)"}
            </button>
            {showContext && (
              <input
                className="context-input"
                placeholder="e.g. Cloudflare Workers KV, production environment, Node 18 compat mode…"
                value={context}
                onChange={(e) => setContext(e.target.value)}
              />
            )}
          </div>
        )}
        <div className="input-row">
          <textarea
            ref={textareaRef}
            className="message-input"
            placeholder={
              isFirstMessage
                ? "Paste logs, stack traces, or error messages here…"
                : "Ask a follow-up question…"
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={4}
            disabled={loading}
          />
          <button
            className="send-btn"
            onClick={handleSend}
            disabled={loading || !input.trim()}
          >
            {loading ? "…" : "Send"}
          </button>
        </div>
        <p className="input-hint">⌘ + Enter to send</p>
      </div>
    </div>
  );
}
