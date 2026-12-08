import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, RefreshCw, Send } from "lucide-react";
import { fetchAdminChats, markAdminChatRead, replyAdminChat } from "../api";
import { AuthSession, SupportChatThread } from "../types";
import { ChemRichText } from "./ChemRichText";

export interface AdminChatPanelProps {
  session: AuthSession;
  onUnreadTotalChange?: (n: number) => void;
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

function formatRelativeOrShort(iso: string | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "только что";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин назад`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч назад`;
  return new Date(ts).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncatePreview(text: string, maxLen = 96): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function sumUnread(list: SupportChatThread[]): number {
  return list.reduce((acc, t) => acc + Math.max(0, Number(t.unreadByAdmin) || 0), 0);
}

export function AdminChatPanel({ session, onUnreadTotalChange }: AdminChatPanelProps) {
  const [threads, setThreads] = useState<SupportChatThread[]>([]);
  const [mode, setMode] = useState<"human" | "deepseek">("human");
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onUnreadTotalChangeRef = useRef(onUnreadTotalChange);
  onUnreadTotalChangeRef.current = onUnreadTotalChange;

  const markThreadReadLocallyAndRemote = useCallback(
    (code: string) => {
      setThreads((prev) => {
        const target = prev.find((t) => t.code === code);
        if (!target || target.unreadByAdmin <= 0) return prev;
        const next = prev.map((t) =>
          t.code === code ? { ...t, unreadByAdmin: 0 } : t
        );
        onUnreadTotalChangeRef.current?.(sumUnread(next));
        return next;
      });
      markAdminChatRead(session.code, code).catch(() => {
        // non-fatal
      });
    },
    [session.code]
  );

  const loadThreads = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetchAdminChats(session.code);
        const nextThreads = Array.isArray(res.threads) ? res.threads : [];
        setThreads(nextThreads);
        setMode(res.mode);
        onUnreadTotalChangeRef.current?.(res.totalUnread);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить диалоги");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [session.code]
  );

  // Initial load and 10000ms polling
  useEffect(() => {
    let active = true;
    void loadThreads(false);

    const timer = window.setInterval(() => {
      if (!active) return;
      void loadThreads(true);
    }, 10000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [loadThreads]);

  const activeThread = useMemo(
    () => (activeCode ? threads.find((t) => t.code === activeCode) ?? null : null),
    [threads, activeCode]
  );

  // If active thread receives new unread messages while open, mark them read
  useEffect(() => {
    if (activeThread && activeThread.unreadByAdmin > 0) {
      markThreadReadLocallyAndRemote(activeThread.code);
    }
  }, [activeThread, markThreadReadLocallyAndRemote]);

  // Auto-scroll active thread messages to bottom
  useEffect(() => {
    if (!activeThread) return;
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeThread?.code, activeThread?.messages?.length]);

  const handleOpenThread = (thread: SupportChatThread) => {
    setActiveCode(thread.code);
    setError(null);
    if (thread.unreadByAdmin > 0) {
      markThreadReadLocallyAndRemote(thread.code);
    }
  };

  const handleReply = useCallback(async () => {
    if (!activeThread) return;
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await replyAdminChat(session.code, activeThread.code, text);
      if (!res.ok) {
        setError(res.error || "Не удалось отправить ответ");
        return;
      }

      if (res.thread) {
        const updated = res.thread;
        setThreads((prev) => {
          const next = prev.map((t) => (t.code === activeThread.code ? updated : t));
          onUnreadTotalChangeRef.current?.(sumUnread(next));
          return next;
        });
      } else {
        await loadThreads(true);
      }

      setDraft("");
      textareaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить ответ");
    } finally {
      setSending(false);
    }
  }, [activeThread, draft, sending, session.code, loadThreads]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleReply();
    }
  };

  const modeBadgeLabel =
    mode === "deepseek"
      ? "Режим: DeepSeek API"
      : "Режим: первоадмин · готов к DeepSeek API";

  return (
    <div className="admin-chat-panel">
      <div className="admin-chat-header">
        <div className="admin-chat-header-info">
          <div className="admin-chat-title">Сообщения учеников</div>
          <span className="admin-chat-mode-badge">{modeBadgeLabel}</span>
        </div>
        <button
          type="button"
          className="admin-chat-refresh-btn"
          aria-label="Обновить диалоги"
          onClick={() => void loadThreads(false)}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
          <span>Обновить</span>
        </button>
      </div>

      {error && <div className="chat-error">{error}</div>}

      {!activeThread ? (
        <div className="admin-chat-list">
          {loading && threads.length === 0 ? (
            <div className="chat-empty">Загрузка диалогов…</div>
          ) : threads.length === 0 ? (
            <div className="chat-empty">
              Пока нет вопросов от учеников. Когда кто-то напишет в синий чат слева внизу, диалог
              появится здесь.
            </div>
          ) : (
            threads.map((t) => {
              const lastMsg = t.messages?.[t.messages.length - 1];
              const previewPrefix =
                lastMsg?.sender === "admin"
                  ? "Вы: "
                  : lastMsg?.sender === "ai"
                  ? "ИИ: "
                  : "";
              const previewText = lastMsg
                ? `${previewPrefix}${truncatePreview(lastMsg.text)}`
                : "Нет сообщений";
              const timeStr = formatRelativeOrShort(t.updatedAt || lastMsg?.at);
              const subtitleParts = [t.label, t.code].filter(
                (v, i, arr) => Boolean(v) && arr.indexOf(v) === i
              );

              return (
                <button
                  key={t.code}
                  type="button"
                  className={`admin-chat-item ${t.unreadByAdmin > 0 ? "is-unread" : ""}`}
                  onClick={() => handleOpenThread(t)}
                >
                  <div className="admin-chat-item-top">
                    <div className="admin-chat-item-who">
                      <span className="admin-chat-item-name">
                        {t.displayName || t.label || "Ученик"}
                      </span>
                      <span className="admin-chat-item-code">
                        {subtitleParts.join(" · ")}
                      </span>
                    </div>
                    <div className="admin-chat-item-right">
                      {timeStr && <span className="admin-chat-item-time">{timeStr}</span>}
                      {t.unreadByAdmin > 0 && (
                        <span className="admin-chat-unread-badge">
                          {t.unreadByAdmin > 99 ? "99+" : t.unreadByAdmin}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="admin-chat-item-preview">{previewText}</div>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div className="admin-chat-thread">
          <div className="admin-chat-thread-top">
            <button
              type="button"
              className="admin-chat-back-btn"
              onClick={() => {
                setActiveCode(null);
                setDraft("");
                setError(null);
              }}
            >
              <ArrowLeft size={16} strokeWidth={2.5} />
              <span>Все диалоги</span>
            </button>

            <div className="admin-chat-thread-student">
              <div className="admin-chat-thread-name">
                {activeThread.displayName || activeThread.label || "Ученик"}
              </div>
              <div className="admin-chat-thread-code">{activeThread.code}</div>
            </div>

            <button
              type="button"
              className="admin-chat-icon-btn"
              aria-label="Обновить диалог"
              onClick={() => void loadThreads(false)}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? "spin" : ""} />
            </button>
          </div>

          <div className="chat-messages admin-chat-messages" ref={listRef}>
            {activeThread.messages.length === 0 ? (
              <div className="chat-empty">В этом диалоге пока нет сообщений.</div>
            ) : (
              activeThread.messages.map((m, idx) => {
                const isStudent = m.sender === "user";
                const senderLabel = isStudent
                  ? activeThread.displayName || m.senderName || "Ученик"
                  : m.sender === "ai"
                  ? m.senderName || "ИИ-наставник DeepSeek"
                  : m.senderName || "Первоадмин";
                const timeStr = formatTimeHHMM(m.at);

                return (
                  <div
                    key={m.id || `amsg-${idx}`}
                    className={`chat-msg ${isStudent ? "is-user is-incoming" : "is-admin is-outgoing"}`}
                  >
                    <div className="chat-msg-meta">
                      <span className="chat-msg-sender">{senderLabel}</span>
                      {timeStr && <span className="chat-msg-time">{timeStr}</span>}
                    </div>
                    {isStudent && m.context && (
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

          <div className="chat-composer">
            <textarea
              ref={textareaRef}
              className="chat-composer-input"
              rows={2}
              placeholder="Написать ответ ученику…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
            />
            <button
              type="button"
              className="chat-send-btn"
              aria-label="Отправить ответ"
              onClick={() => void handleReply()}
              disabled={sending || !draft.trim()}
            >
              <Send size={18} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
