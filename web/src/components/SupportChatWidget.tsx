import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, UserCheck, X, Zap } from "lucide-react";
import { buildChatScopeKey, fetchMyChat, markMyChatRead, sendMyChatMessage } from "../api";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { AuthSession, ChatContextMeta, ChatMessage, ChatQuotaInfo } from "../types";
import { ChatRichText } from "./ChatRichText";

export interface SupportChatWidgetProps {
  session: AuthSession;
  contextLabel: string;
  contextMeta?: ChatContextMeta;
  unreadCount: number;
  insideModal?: boolean;
  embedded?: boolean;
  open?: boolean;
  hideFab?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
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

export function AiChatFooterButton({
  unreadCount = 0,
  onClick,
  testId = "modal-ai-chat-btn",
}: {
  unreadCount?: number;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className="btn-3d is-ai-soft btn-ai-square"
      data-testid={testId}
      aria-label="Чат с ИИ-помощником"
      title="Чат с ИИ-помощником"
      onClick={onClick}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        <path d="M12 8v1" />
        <path d="M12 15v1" />
        <path d="M8.5 11.5h1" />
        <path d="M14.5 11.5h1" />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      </svg>
      {unreadCount > 0 && (
        <span className="btn-ai-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
      )}
    </button>
  );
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
  contextMeta,
  unreadCount,
  insideModal,
  embedded = false,
  open: controlledOpen,
  hideFab,
  onOpenChange,
  onUnreadChange,
}: SupportChatWidgetProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (onOpenChange) {
        onOpenChange(next);
      } else {
        setInternalOpen(next);
      }
    },
    [onOpenChange]
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<"human" | "deepseek">("human");
  const [quota, setQuota] = useState<ChatQuotaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [escalateNext, setEscalateNext] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { chatDraftsRef: draftsByScopeRef } = useTaskUi();
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const embeddedInputRef = useRef<HTMLInputElement | null>(null);
  const onUnreadChangeRef = useRef(onUnreadChange);
  onUnreadChangeRef.current = onUnreadChange;

  const trimmedContext = contextLabel.trim();
  const scopeKey = useMemo(
    () => buildChatScopeKey(contextMeta, trimmedContext),
    [contextMeta, trimmedContext]
  );
  const activeScopeRef = useRef(scopeKey);
  activeScopeRef.current = scopeKey;

  useEffect(() => {
    setMessages([]);
    setError(null);
    setEscalateNext(false);
    setDraft(draftsByScopeRef.current[scopeKey] ?? "");
  }, [scopeKey, draftsByScopeRef]);

  const updateDraft = useCallback(
    (val: string) => {
      draftsByScopeRef.current[scopeKey] = val;
      setDraft(val);
    },
    [scopeKey, draftsByScopeRef]
  );

  const loadChat = useCallback(
    async (silent = false) => {
      const reqScope = scopeKey;
      if (!silent) setLoading(true);
      try {
        const res = await fetchMyChat(session.code, reqScope);
        if (activeScopeRef.current !== reqScope) return;
        if (!res.ok) {
          if (!silent) {
            setError(res.error || "Не удалось загрузить чат");
          }
          return;
        }
        setMode(res.mode);
        if (res.quota) setQuota(res.quota);
        setMessages((prev) => {
          const serverMsgs = Array.isArray(res.thread?.messages) ? res.thread.messages : [];
          // Keep pending optimistic bubble while a request is in flight
          const pendingOpt = prev.filter((m) => m.id.startsWith("opt-"));
          if (pendingOpt.length === 0) return serverMsgs;
          return [...serverMsgs, ...pendingOpt];
        });
        setError(null);

        if (!silent || (res.thread?.unreadByUser ?? 0) > 0) {
          onUnreadChangeRef.current(0);
          markMyChatRead(session.code).catch(() => {
            // non-fatal
          });
        }
      } catch (err) {
        if (activeScopeRef.current !== reqScope) return;
        if (!silent) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить чат");
        }
      } finally {
        if (!silent && activeScopeRef.current === reqScope) setLoading(false);
      }
    },
    [session.code, scopeKey]
  );

  // Load, mark read, and poll every 3500ms while open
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
    }, 3500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, session.code, loadChat]);

  // Close on Escape (only for standalone overlay; embedded mode uses TaskToolsPane escape stack)
  useEffect(() => {
    if (!open || embedded) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, embedded, setOpen]);

  // Auto-scroll to bottom on open, new messages, or typing indicator
  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, messages.length, sending]);

  const isAdminSession = session.role === "root_admin" || session.role === "admin";
  const maxChars = isAdminSession ? 2000 : mode === "deepseek" ? quota?.maxMessageChars || 200 : 2000;
  const quotaExhausted =
    !isAdminSession && mode === "deepseek" && quota !== null && quota.remainingPct <= 0;

  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || sending) return;
    if (text.length > maxChars) {
      setError(`Максимум ${maxChars} символов за сообщение`);
      return;
    }

    const optId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optMsg: ChatMessage = {
      id: optId,
      sender: "user",
      senderName: session.displayName || "Вы",
      text,
      ...(trimmedContext ? { context: trimmedContext } : {}),
      at: new Date().toISOString(),
    };

    const prevDraft = draft;
    const useEscalate = escalateNext;
    const sentScope = scopeKey;

    // Optimistic 0ms update
    setMessages((prev) => [...prev, optMsg]);
    draftsByScopeRef.current[sentScope] = "";
    setDraft("");
    setEscalateNext(false);
    setError(null);
    setSending(true);
    textareaRef.current?.focus();
    embeddedInputRef.current?.focus();

    try {
      const res = await sendMyChatMessage(
        session.code,
        text,
        trimmedContext || undefined,
        useEscalate,
        contextMeta,
        "current",
        optId
      );
      if (activeScopeRef.current !== sentScope) return;
      if (!res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== optId));
        draftsByScopeRef.current[sentScope] = prevDraft;
        setDraft(prevDraft);
        setEscalateNext(useEscalate);
        setError(res.error || "Не удалось отправить сообщение");
        return;
      }
      setMode(res.mode);
      if (res.quota) setQuota(res.quota);
      if (res.thread && Array.isArray(res.thread.messages)) {
        setMessages(res.thread.messages);
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optId));
        await loadChat(true);
      }
    } catch (err) {
      if (activeScopeRef.current !== sentScope) return;
      setMessages((prev) => prev.filter((m) => m.id !== optId));
      draftsByScopeRef.current[sentScope] = prevDraft;
      setDraft(prevDraft);
      setEscalateNext(useEscalate);
      setError(err instanceof Error ? err.message : "Не удалось отправить сообщение");
    } finally {
      if (activeScopeRef.current === sentScope) {
        setSending(false);
      }
    }
  }, [
    draft,
    sending,
    maxChars,
    session.code,
    session.displayName,
    trimmedContext,
    contextMeta,
    scopeKey,
    escalateNext,
    loadChat,
  ]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const subtitle =
    mode === "deepseek"
      ? isAdminSession
        ? "Личный чат админа с ИИ · видит задачу и шаг"
        : "ИИ-помощник Valent · отвечает сразу"
      : isAdminSession
      ? "Включите ИИ в «Админ → Чат» для ответов нейросети"
      : "Первоадмин отвечает лично";

  if (embedded) {
    const pct = quota ? Math.max(0, Math.min(100, quota.remainingPct)) : null;
    const batteryLabel = isAdminSession
      ? "Безлимит (админ)"
      : mode === "deepseek"
      ? pct === null
        ? "—"
        : `${pct}%`
      : "Личный чат";
    const fillWidth = isAdminSession ? 100 : pct ?? 0;
    const isLow = !isAdminSession && pct !== null && pct < 21;

    return (
      <div className="vt-chat" data-testid="vt-embedded-chat">
        {mode === "deepseek" && (
          <div className="vt-battery-row" data-testid="vt-chat-battery">
            <span className={`vt-cell ${isLow ? "is-low" : ""}`} aria-hidden="true">
              <i style={{ width: `${fillWidth}%` }} />
            </span>
            <b>{batteryLabel}</b>
            <span>{quotaExhausted ? "Заряд исчерпан" : "Заряд на сегодня"}</span>
          </div>
        )}

        <div className="vt-chat-summary">
          <span>{trimmedContext || "Текущее задание"}</span>
          {!isAdminSession && (
            <button
              type="button"
              className={`vt-chat-escalate ${escalateNext ? "is-active" : ""}`}
              data-testid="vt-chat-escalate-btn"
              onClick={() => setEscalateNext((v) => !v)}
            >
              {escalateNext ? "Отправится админу" : "Позвать админа"}
            </button>
          )}
        </div>

        <div className="vt-chat-log" ref={listRef} data-testid="vt-chat-log">
          {loading && messages.length === 0 ? (
            <div className="vt-bubble">Загрузка сообщений…</div>
          ) : messages.length === 0 ? (
            <div className="vt-bubble">
              {mode === "deepseek"
                ? "Отдельный чат для этого задания — ИИ видит текущее условие. С чего начнём?"
                : "Отдельный чат для этого задания — первоадмин ответит прямо здесь."}
            </div>
          ) : (
            messages.map((m, idx) => {
              const isUser = m.sender === "user";
              return (
                <div
                  key={m.id || `msg-${idx}`}
                  className={`vt-bubble ${isUser ? "is-user" : ""} ${
                    m.id.startsWith("opt-") ? "is-pending" : ""
                  }`}
                >
                  <ChatRichText text={m.text} />
                </div>
              );
            })
          )}
          {sending && mode === "deepseek" && !escalateNext && !quotaExhausted && (
            <div className="vt-bubble">ИИ-наставник печатает…</div>
          )}
        </div>

        {error && (
          <div className="vt-chat-err" role="alert" data-testid="vt-chat-error">
            <span>{error}</span>
            <button type="button" className="vt-chat-escalate" onClick={() => void loadChat(false)}>
              Повторить
            </button>
          </div>
        )}

        <div className="vt-chat-suggest">
          <button
            type="button"
            onClick={() => {
              updateDraft("Дай намёк, с чего начать");
              embeddedInputRef.current?.focus();
            }}
          >
            Дай намёк
          </button>
          <button
            type="button"
            onClick={() => {
              updateDraft("Объясни формулу или реакцию в условии");
              embeddedInputRef.current?.focus();
            }}
          >
            Объясни формулу
          </button>
        </div>

        <form
          className="vt-chat-entry"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
        >
          <input
            ref={embeddedInputRef}
            type="text"
            aria-label="Сообщение"
            data-testid="vt-chat-input"
            maxLength={maxChars}
            placeholder={
              escalateNext
                ? "Вопрос первоадмину…"
                : quotaExhausted
                ? "Дневной заряд ИИ исчерпан"
                : "Напиши вопрос…"
            }
            value={draft}
            onChange={(e) => {
              updateDraft(e.target.value);
              if (error) setError(null);
            }}
          />
          <button
            type="submit"
            className="vt-chat-send"
            aria-label="Отправить"
            data-testid="vt-chat-send-btn"
            disabled={sending || !draft.trim() || (!escalateNext && quotaExhausted)}
          >
            <Send size={18} strokeWidth={2.4} />
          </button>
        </form>

        <div className="vt-chat-summary">
          <span>{mode === "deepseek" ? "Ответы ИИ по текущей задаче" : "Прямой чат с админом"}</span>
          <span data-testid="vt-chat-counter">
            {draft.length}/{maxChars}
          </span>
        </div>
      </div>
    );
  }

  return (
    <>
      {!hideFab && (
        <button
          type="button"
          className={`chat-fab ${insideModal ? "is-in-modal" : ""}`}
          data-testid="support-chat-fab"
          aria-label="Чат с помощником"
          onClick={() => setOpen(true)}
        >
          <MessengerBubbleIcon size={48} />
          {unreadCount > 0 && (
            <span className="chat-fab-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
          )}
        </button>
      )}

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
            aria-label="Чат с помощником"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chat-modal-head">
              <div className="chat-modal-head-left">
                <MessengerBubbleIcon size={34} />
                <div className="chat-modal-titles">
                  <div className="chat-modal-title">Чат с помощником</div>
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

            {mode === "deepseek" && (quota || isAdminSession) && (
              <div className="chat-quota-bar">
                <span className={`chat-quota-pill ${quotaExhausted ? "is-empty" : ""}`}>
                  <Zap size={12} />
                  <span>
                    {isAdminSession
                      ? "Режим админа · безлимит"
                      : quotaExhausted
                      ? "Заряд ИИ на сегодня исчерпан"
                      : `Заряд ИИ: ${quota?.remainingPct ?? 100}%`}
                  </span>
                </span>
                {!isAdminSession && (
                  <button
                    type="button"
                    className={`chat-escalate-btn ${escalateNext ? "is-active" : ""}`}
                    onClick={() => setEscalateNext((v) => !v)}
                  >
                    <UserCheck size={12} />
                    <span>{escalateNext ? "Отправится админу" : "Позвать админа"}</span>
                  </button>
                )}
              </div>
            )}

            <div className="chat-messages" ref={listRef}>
              {loading && messages.length === 0 ? (
                <div className="chat-empty">Загрузка сообщений…</div>
              ) : messages.length === 0 ? (
                <div className="chat-empty">
                  {scopeKey !== "general"
                    ? mode === "deepseek"
                      ? "Отдельный чат для этой задачи — ИИ видит только текущее условие и не смешивает его с другими заданиями."
                      : "Отдельный чат для этой задачи — первоадмин увидит, какое именно задание открыто."
                    : isAdminSession
                    ? mode === "deepseek"
                      ? "Спросите ИИ-помощника по любому шагу курса, задаче или реакции — без лимитов и с 2D-структурами."
                      : "ИИ сейчас выключен. Включите AI Studio / DeepSeek во вкладке «Админ → Чат»."
                    : mode === "deepseek"
                    ? "Задайте вопрос по реакции, задаче или теме — ИИ-помощник видит текущий урок и поможет разобраться по шагам."
                    : "Задайте любой вопрос по теории, реакции или задаче — первоадмин увидит контекст и ответит прямо здесь."}
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isUser = m.sender === "user";
                  const senderLabel = isUser
                    ? "Вы"
                    : m.sender === "ai"
                    ? m.senderName || "ИИ-наставник"
                    : m.senderName || "Первоадмин";
                  const timeStr = formatTimeHHMM(m.at);

                  return (
                    <div
                      key={m.id || `msg-${idx}`}
                      className={`chat-msg ${isUser ? "is-user" : "is-admin"} ${
                        m.id.startsWith("opt-") ? "is-pending" : ""
                      }`}
                    >
                      <div className="chat-msg-meta">
                        <span className="chat-msg-sender">{senderLabel}</span>
                        {timeStr && <span className="chat-msg-time">{timeStr}</span>}
                      </div>
                      <div className="chat-msg-text">
                        <ChatRichText text={m.text} />
                      </div>
                    </div>
                  );
                })
              )}

              {sending && mode === "deepseek" && !escalateNext && !quotaExhausted && (
                <div className="chat-msg is-admin chat-typing-bubble">
                  <div className="chat-msg-meta">
                    <span className="chat-msg-sender">ИИ-наставник</span>
                  </div>
                  <div className="chat-typing-dots" aria-label="Печатает ответ">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )}
            </div>

            {error && <div className="chat-error">{error}</div>}

            <div className="chat-composer-wrap">
              <div className="chat-composer">
                <textarea
                  ref={textareaRef}
                  className="chat-composer-input"
                  rows={2}
                  maxLength={maxChars}
                  placeholder={
                    escalateNext
                      ? "Вопрос напрямую первоадмину…"
                      : mode === "deepseek"
                      ? `Написать вопрос (до ${maxChars} симв.)…`
                      : "Написать вопрос…"
                  }
                  value={draft}
                  onChange={(e) => {
                    updateDraft(e.target.value);
                    if (error) setError(null);
                  }}
                  onKeyDown={handleKeyDown}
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
              {mode === "deepseek" && (
                <div
                  className={`chat-char-count ${
                    draft.length >= maxChars ? "is-limit" : ""
                  }`}
                >
                  {draft.length} / {maxChars}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
