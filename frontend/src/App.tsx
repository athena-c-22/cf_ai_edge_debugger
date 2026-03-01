import { useState, useCallback } from "react";
import Chat from "./components/Chat";
import Sidebar from "./components/Sidebar";
import "./App.css";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

export interface Session {
  id: string;
  label: string;
  messages: ChatMessage[];
  createdAt: number;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "/api";

export default function App() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const activeSession = sessions.find((s) => s.id === activeId) ?? null;

  const createSession = useCallback(() => {
    const id = crypto.randomUUID();
    const session: Session = {
      id,
      label: `Session ${sessions.length + 1}`,
      messages: [],
      createdAt: Date.now(),
    };
    setSessions((prev) => [session, ...prev]);
    setActiveId(id);
  }, [sessions.length]);

  const updateSession = useCallback(
    (id: string, messages: ChatMessage[]) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, messages } : s))
      );
    },
    []
  );

  const renameSession = useCallback((id: string, label: string) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, label } : s))
    );
  }, []);

  const deleteSession = useCallback(
    async (id: string) => {
      try {
        await fetch(`${API_BASE}/history/${id}`, { method: "DELETE" });
      } catch {
        // best-effort
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeId === id) {
        setActiveId(sessions.find((s) => s.id !== id)?.id ?? null);
      }
    },
    [activeId, sessions]
  );

  const sendInitialDebug = useCallback(
    async (sessionId: string, logs: string, context: string) => {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/debug`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, logs, context }),
        });
        const data = (await res.json()) as { reply: string; sessionId: string };
        return data.reply;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const sendChat = useCallback(
    async (sessionId: string, message: string) => {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, message }),
        });
        const data = (await res.json()) as { reply: string };
        return data.reply;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  return (
    <div className="app-layout">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onSelect={setActiveId}
        onCreate={createSession}
        onDelete={deleteSession}
        onRename={renameSession}
      />
      <main className="main-content">
        {activeSession ? (
          <Chat
            session={activeSession}
            loading={loading}
            onUpdateMessages={(msgs) => updateSession(activeSession.id, msgs)}
            onSendDebug={(logs, ctx) =>
              sendInitialDebug(activeSession.id, logs, ctx)
            }
            onSendChat={(msg) => sendChat(activeSession.id, msg)}
          />
        ) : (
          <div className="empty-state">
            <div className="empty-icon">🔍</div>
            <h2>CF AI Edge Debugger</h2>
            <p>
              Paste your Cloudflare Workers logs or error traces and get
              AI-powered debugging suggestions powered by Llama 3.3.
            </p>
            <button className="btn-primary" onClick={createSession}>
              Start New Session
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
