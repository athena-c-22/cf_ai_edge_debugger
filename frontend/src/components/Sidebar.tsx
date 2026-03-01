import type { Session } from "../App";
import "./Sidebar.css";

interface Props {
  sessions: Session[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, label: string) => void;
}

export default function Sidebar({
  sessions,
  activeId,
  onSelect,
  onCreate,
  onDelete,
  onRename,
}: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">
          <span className="logo-icon">⚡</span> Edge Debugger
        </span>
        <button className="new-session-btn" onClick={onCreate} title="New session">
          +
        </button>
      </div>

      <nav className="session-list">
        {sessions.length === 0 && (
          <p className="no-sessions">No sessions yet. Click + to start.</p>
        )}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={`session-item ${s.id === activeId ? "active" : ""}`}
            onClick={() => onSelect(s.id)}
          >
            <span
              className="session-label"
              contentEditable
              suppressContentEditableWarning
              onBlur={(e) => onRename(s.id, e.currentTarget.textContent ?? s.label)}
              onClick={(e) => e.stopPropagation()}
            >
              {s.label}
            </span>
            <button
              className="delete-btn"
              title="Delete session"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(s.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <a
          href="https://developers.cloudflare.com/agents/"
          target="_blank"
          rel="noreferrer"
          className="footer-link"
        >
          Cloudflare Agents Docs ↗
        </a>
      </div>
    </aside>
  );
}
