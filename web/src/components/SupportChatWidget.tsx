import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import { fetchMyChat, markMyChatRead, sendMyChatMessage } from "../api";
import { AuthSession, ChatMessage } from "../types";
import { ChemRichText } from "./ChemRichText";

export interface SupportChatWidgetProps {
  session: AuthSession;
  contextLabel: string;
  unreadCount: number;
  insideModal?: boolean;
  onUnreadChange: (nextCount: number) => void;
}

function formatTimeHHMM(iso: string): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function MessengerBubbleIcon({ size = 48 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="chat-messenger-svg"
    >
      <path
        d="M8.07 33.35A19 19 0 1 1 14.21 39.29C11.4 40.9 8.1 41.8 5.8 42.2C6.6 39.8 7.5 36.6 8.07 33.35Z"
        fill="#0084FF"
      />
      <circle cx="16.2" cy="23" r="2.6" fill="#FFFFFF" />
      <circle cx="24" cy="23" r="2.6" fill="#FFFFFF" />
      <circle cx="31.8" cy="23" r="2.6" fill="#FFFFFF" />
    </svg>
  );
}

export function SupportChatWidget({
  session,
  contextLabel,
  unreadCount,
  insideModal,
  onUnreadChange,
}: SupportChatWidgetProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<"human" | "deepseek">("human");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onUnreadChangeRef = useRef(onUnreadChange);
  onUnreadChangeRef.current = onUnreadChange;

  const trimmedContext = contextLabel.trim();

  const loadChat = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetchMyChat(session.code);
        if (!res.ok) {
          if (!silent) {
            setError(res.error || "Не удалось загрузить чат");
          }
          return;
        }
        setMode(res.mode);
        setMessages(Array.isArray(res.thread?.messages) ? res.thread.messages : []);
        setError(null);

        if (!silent || (res.thread?.unreadByUser ?? 0) > 0) {
          onUnreadChangeRef.current(0);
          markMyChatRead(session.code).catch(() => {
            // non-fatal
          });
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить чат");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [session.code]
  );

  // Load, mark read, and poll every 8000ms while open
  useEffect(() => {
    if (!open) return;
    let active = true;

    onUnreadChangeRef.current(0);
    markMyChatRead(session.code).catch(() => {
      // non-fatal
    });
    void loadChat(false);

    const timer = window.setInterval(() => {
      if (!active) return;
      void loadChat(true);
    }, 8000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, session.code, loadChat]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Auto-scroll to bottom on open or new messages
  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, messages.length]);

  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await sendMyChatMessage(session.code, text, trimmedContext || undefined);
      if (!res.ok) {
        setError(res.error || "Не удалось отправить сообщение");
        return;
      }
      setMode(res.mode);
      if (res.thread && Array.isArray(res.thread.messages)) {
        setMessages(res.thread.messages);
      } else {
        await loadChat(true);
      }
      setDraft("");
      textareaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить сообщение");
    } finally {
      setSending(false);
    }
  }, [draft, sending, session.code, trimmedContext, loadChat]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const subtitle =
    mode === "deepseek"
      ? "ИИ-наставник DeepSeek"
      : "Первоадмин отвечает лично · скоро ИИ-наставник";

  return (
    <>
      <button
        type="button"
        className={`chat-fab ${insideModal ? "is-in-modal" : ""}`}
        data-testid="support-chat-fab"
        aria-label="Чат с наставником"
        onClick={() => setOpen(true)}
      >
        <MessengerBubbleIcon size={48} />
        {unreadCount > 0 && (
          <span className="chat-fab-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
        )}
      </button>

      {open && (
        <div
          className="chat-modal-backdrop"
          onClick={() => setOpen(false)}
          data-testid="support-chat-backdrop"
        >
          <div
            className="chat-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Чат с наставником"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chat-modal-head">
              <div className="chat-modal-head-left">
                <MessengerBubbleIcon size={34} />
                <div className="chat-modal-titles">
                  <div className="chat-modal-title">Чат с наставником</div>
                  <div className="chat-modal-sub">{subtitle}</div>
                </div>
              </div>
              <button
                type="button"
                className="chat-close-btn"
                aria-label="Закрыть чат"
                onClick={() => setOpen(false)}
              >
                <X size={20} strokeWidth={2.5} />
              </button>
            </div>

            {trimmedContext && (
              <div className="chat-context-pill" title={trimmedContext}>
                📍 {trimmedContext}
              </div>
            )}

            <div className="chat-messages" ref={listRef}>
              {loading && messages.length === 0 ? (
                <div className="chat-empty">Загрузка сообщений…</div>
              ) : messages.length === 0 ? (
                <div className="chat-empty">
                  Задайте любой вопрос по теории, реакции или задаче — первоадмин увидит контекст и
                  ответит прямо здесь.
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isUser = m.sender === "user";
                  const senderLabel = isUser
                    ? "Вы"
                    : m.sender === "ai"
                    ? m.senderName || "ИИ-наставник DeepSeek"
                    : m.senderName || "Первоадмин";
                  const timeStr = formatTimeHHMM(m.at);

                  return (
                    <div
                      key={m.id || `msg-${idx}`}
                      className={`chat-msg ${isUser ? "is-user" : "is-admin"}`}
                    >
                      <div className="chat-msg-meta">
                        <span className="chat-msg-sender">{senderLabel}</span>
                        {timeStr && <span className="chat-msg-time">{timeStr}</span>}
                      </div>
                      {isUser && m.context && (
                        <div className="chat-msg-context">📍 {m.context}</div>
                      )}
                      <div className="chat-msg-text">
                        <ChemRichText text={m.text} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {error && <div className="chat-error">{error}</div>}

            <div className="chat-composer">
              <textarea
                ref={textareaRef}
                className="chat-composer-input"
                rows={2}
                placeholder="Написать вопрос…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending}
              />
              <button
                type="button"
                className="chat-send-btn"
                aria-label="Отправить"
                onClick={() => void handleSend()}
                disabled={sending || !draft.trim()}
              >
                <Send size={18} strokeWidth={2.4} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
