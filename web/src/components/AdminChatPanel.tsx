import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Sparkles,
} from "lucide-react";
import {
  fetchAdminAiConfig,
  fetchAdminChats,
  markAdminChatRead,
  replyAdminChat,
  saveAdminAiConfig,
  testAdminAiConfig,
} from "../api";
import {
  AdminAiConfigView,
  AdminAiUsageSummary,
  AuthSession,
  ChatMessage,
  SupportChatThread,
} from "../types";
import { ChatRichText } from "./ChatRichText";

export interface AdminChatPanelProps {
  session: AuthSession;
  initialThreadCode?: string;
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

export function AdminChatPanel({
  session,
  initialThreadCode,
  onUnreadTotalChange,
}: AdminChatPanelProps) {
  const [threads, setThreads] = useState<SupportChatThread[]>([]);
  const [mode, setMode] = useState<"human" | "deepseek">("human");
  const [activeCode, setActiveCode] = useState<string | null>(initialThreadCode || null);

  useEffect(() => {
    if (initialThreadCode) {
      setActiveCode(initialThreadCode);
    }
  }, [initialThreadCode]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  // DeepSeek + AI Studio Mentor config state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiCfg, setAiCfg] = useState<AdminAiConfigView | null>(null);
  const [aiUsage, setAiUsage] = useState<AdminAiUsageSummary | null>(null);
  const [defaultPrompt, setDefaultPrompt] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [primaryKeyInput, setPrimaryKeyInput] = useState("");
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTestingTarget, setAiTestingTarget] = useState<"primary" | "fallback" | null>(null);
  const [aiNotice, setAiNotice] = useState<{ ok: boolean; text: string } | null>(null);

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
        setThreads((prev) => {
          // Keep optimistic admin bubbles until confirmed
          const optMap = new Map<string, ChatMessage[]>();
          for (const t of prev) {
            const opts = (t.messages || []).filter((m) => m.id.startsWith("opt-"));
            if (opts.length > 0) optMap.set(t.code, opts);
          }
          if (optMap.size === 0) return nextThreads;
          return nextThreads.map((t) => {
            const opts = optMap.get(t.code);
            return opts ? { ...t, messages: [...(t.messages || []), ...opts] } : t;
          });
        });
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

  const loadAiConfig = useCallback(async () => {
    try {
      const res = await fetchAdminAiConfig(session.code);
      setAiCfg(res.config);
      setAiUsage(res.usage);
      setDefaultPrompt(res.defaultPrompt);
    } catch {
      // non-fatal
    }
  }, [session.code]);

  // Initial load and 4000ms polling
  useEffect(() => {
    let active = true;
    void loadThreads(false);
    void loadAiConfig();

    const timer = window.setInterval(() => {
      if (!active) return;
      void loadThreads(true);
    }, 4000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [loadThreads, loadAiConfig]);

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

    const targetCode = activeThread.code;
    const optId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optMsg: ChatMessage = {
      id: optId,
      sender: "admin",
      senderName: "Первоадмин",
      text,
      at: new Date().toISOString(),
    };
    const prevDraft = draft;

    // 0ms optimistic append
    setThreads((prev) =>
      prev.map((t) =>
        t.code === targetCode
          ? {
              ...t,
              updatedAt: optMsg.at,
              unreadByAdmin: 0,
              messages: [...(t.messages || []), optMsg],
            }
          : t
      )
    );
    setDraft("");
    setError(null);
    setSending(true);
    textareaRef.current?.focus();

    try {
      const res = await replyAdminChat(session.code, targetCode, text);
      if (!res.ok) {
        setThreads((prev) =>
          prev.map((t) =>
            t.code === targetCode
              ? { ...t, messages: (t.messages || []).filter((m) => m.id !== optId) }
              : t
          )
        );
        setDraft(prevDraft);
        setError(res.error || "Не удалось отправить ответ");
        return;
      }

      if (res.thread) {
        const updated = res.thread;
        setThreads((prev) => {
          const next = prev.map((t) => (t.code === targetCode ? updated : t));
          onUnreadTotalChangeRef.current?.(sumUnread(next));
          return next;
        });
      } else {
        await loadThreads(true);
      }
    } catch (err) {
      setThreads((prev) =>
        prev.map((t) =>
          t.code === targetCode
            ? { ...t, messages: (t.messages || []).filter((m) => m.id !== optId) }
            : t
        )
      );
      setDraft(prevDraft);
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

  const handleSaveAiConfig = async () => {
    if (!aiCfg || aiSaving) return;
    setAiSaving(true);
    setAiNotice(null);
    try {
      const res = await saveAdminAiConfig(session.code, {
        ...aiCfg,
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        ...(primaryKeyInput.trim() ? { primaryApiKey: primaryKeyInput.trim() } : {}),
      });
      setAiCfg(res.config);
      setAiUsage(res.usage);
      setApiKeyInput("");
      setPrimaryKeyInput("");
      const active =
        res.config.enabled &&
        (res.config.hasApiKey || (res.config.primaryEnabled && res.config.hasPrimaryApiKey));
      setMode(active ? "deepseek" : "human");
      setAiNotice({ ok: true, text: "Настройки ИИ-наставника сохранены!" });
    } catch (err) {
      setAiNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Не удалось сохранить настройки ИИ",
      });
    } finally {
      setAiSaving(false);
    }
  };

  const handleTestAi = async (target: "primary" | "fallback") => {
    if (!aiCfg || aiTestingTarget) return;
    setAiTestingTarget(target);
    setAiNotice(null);
    try {
      const res = await testAdminAiConfig(session.code, {
        target,
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        baseUrl: aiCfg.baseUrl,
        model: aiCfg.model,
        ...(primaryKeyInput.trim() ? { primaryApiKey: primaryKeyInput.trim() } : {}),
        primaryBaseUrl: aiCfg.primaryBaseUrl,
        primaryModel: aiCfg.primaryModel,
      });
      const label = target === "primary" ? "AI Studio" : "DeepSeek";
      const usedModel = target === "primary" ? aiCfg.primaryModel : aiCfg.model;
      if (res.ok) {
        setAiNotice({
          ok: true,
          text: `${label} отвечает (${res.latencyMs ?? 0} мс, ${res.model ?? usedModel}): «${res.reply}»`,
        });
        void loadAiConfig();
      } else {
        setAiNotice({
          ok: false,
          text: `Ошибка ${label}: ${res.error || "нет ответа"}`,
        });
      }
    } catch (err) {
      setAiNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Ошибка проверки API",
      });
    } finally {
      setAiTestingTarget(null);
    }
  };

  const isOutdatedVps = Boolean(aiCfg && typeof aiCfg.primaryEnabled !== "boolean");

  const modeBadgeLabel =
    mode === "deepseek"
      ? aiCfg?.primaryEnabled && aiCfg?.hasPrimaryApiKey
        ? "Режим: AI Studio (0¥) → DeepSeek резерв"
        : "Режим: ИИ-наставник DeepSeek активен"
      : "Режим: отвечает первоадмин";

  const isAiOn = Boolean(
    aiCfg?.enabled &&
      (aiCfg.hasApiKey || (aiCfg.primaryEnabled && aiCfg.hasPrimaryApiKey))
  );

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
          onClick={() => {
            void loadThreads(false);
            void loadAiConfig();
          }}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
          <span>Обновить</span>
        </button>
      </div>

      {/* DeepSeek + AI Studio Mentor Configuration Card */}
      {aiCfg && (
        <div className="ai-cfg-card">
          <button
            type="button"
            className="ai-cfg-head"
            onClick={() =>
              setAiOpen((v) => {
                if (!v) void loadAiConfig();
                return !v;
              })
            }
          >
            <div className="ai-cfg-head-left">
              <Bot size={18} strokeWidth={2.4} />
              <div className="ai-cfg-head-titles">
                <div className="ai-cfg-title-row">
                  <span>ИИ-наставник (AI Studio + DeepSeek)</span>
                  <span className={`ai-cfg-status-pill ${isAiOn ? "is-on" : "is-off"}`}>
                    {isAiOn ? "ВКЛ" : "ВЫКЛ"}
                  </span>
                </div>
                {aiUsage && (
                  <div className="ai-cfg-usage-sub">
                    Сегодня: {aiUsage.todayPrimaryRequests ?? 0} (AI Studio 0¥) +{" "}
                    {aiUsage.todayFallbackRequests ?? aiUsage.todayRequests} (DeepSeek ~
                    {aiUsage.todayCostCny.toFixed(4)}¥) · Всего: ~{aiUsage.totalCostCny.toFixed(4)}¥
                    {aiUsage.primaryStatus === "cooldown" &&
                      ` · AI Studio на паузе ${aiUsage.primaryCooldownSec ?? 60}с (идёт через DeepSeek)`}
                    {aiUsage.primaryLastError && ` · Ошибка AI Studio`}
                  </div>
                )}
              </div>
            </div>
            {aiOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {aiOpen && (
            <div className="ai-cfg-body">
              {isOutdatedVps && (
                <div className="ai-cfg-warn-box is-err">
                  ⚠️ Сервер VPS ещё работает на старой версии без Google AI Studio. Обновите VPS (проверьте секреты и лог Deploy to VPS в GitHub Actions).
                </div>
              )}
              {aiUsage?.primaryLastError && (
                <div className="ai-cfg-warn-box is-err">
                  Последняя ошибка AI Studio: {aiUsage.primaryLastError}
                </div>
              )}

              <label className="ai-cfg-check">
                <input
                  type="checkbox"
                  checked={aiCfg.enabled}
                  onChange={(e) => setAiCfg({ ...aiCfg, enabled: e.target.checked })}
                />
                <span>Включить автоответы ИИ-наставника для учеников и админа</span>
              </label>

              {/* 1. Primary: Google AI Studio (Free tier) */}
              <div className="ai-cfg-subbox">
                <div className="ai-cfg-subbox-head">
                  <span className="ai-cfg-subbox-title">
                    1. Основной: Google AI Studio (бесплатный лимит)
                  </span>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    disabled={Boolean(aiTestingTarget)}
                    onClick={() => void handleTestAi("primary")}
                  >
                    <Sparkles size={13} />
                    <span>
                      {aiTestingTarget === "primary" ? "Проверка…" : "Проверить AI Studio"}
                    </span>
                  </button>
                </div>

                <label className="ai-cfg-check">
                  <input
                    type="checkbox"
                    checked={Boolean(aiCfg.primaryEnabled)}
                    onChange={(e) =>
                      setAiCfg({ ...aiCfg, primaryEnabled: e.target.checked })
                    }
                  />
                  <span>Сначала пробовать AI Studio, при ошибке 429 переключаться на DeepSeek</span>
                </label>

                <div className="ed-row-3">
                  <label className="ed-field">
                    <span>
                      AI Studio Key{" "}
                      {aiCfg.hasPrimaryApiKey ? `(${aiCfg.primaryApiKeyMasked})` : "(не задан)"}
                    </span>
                    <input
                      type="password"
                      className="ed-input is-mono"
                      placeholder={
                        aiCfg.hasPrimaryApiKey ? "Оставьте пустым, чтобы не менять" : "AIza..."
                      }
                      value={primaryKeyInput}
                      onChange={(e) => setPrimaryKeyInput(e.target.value)}
                    />
                  </label>

                  <label className="ed-field">
                    <span>Base URL</span>
                    <input
                      type="text"
                      className="ed-input is-mono"
                      value={aiCfg.primaryBaseUrl || "https://generativelanguage.googleapis.com/v1beta/openai"}
                      onChange={(e) => setAiCfg({ ...aiCfg, primaryBaseUrl: e.target.value })}
                    />
                  </label>

                  <label className="ed-field">
                    <span>Модель Gemini</span>
                    <input
                      type="text"
                      className="ed-input is-mono"
                      list="gemini-models-list"
                      value={aiCfg.primaryModel || "gemini-3.8-flash"}
                      onChange={(e) => setAiCfg({ ...aiCfg, primaryModel: e.target.value })}
                    />
                    <datalist id="gemini-models-list">
                      <option value="gemini-4-hydrogen" />
                      <option value="gemini-3.8-flash" />
                      <option value="gemini-3.6-flash" />
                      <option value="gemini-3.5-flash-lite" />
                      <option value="gemini-2.5-flash" />
                    </datalist>
                  </label>
                </div>
              </div>

              {/* 2. Fallback: DeepSeek */}
              <div className="ai-cfg-subbox">
                <div className="ai-cfg-subbox-head">
                  <span className="ai-cfg-subbox-title">
                    2. Резервный: DeepSeek (включается сам при 429)
                  </span>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    disabled={Boolean(aiTestingTarget)}
                    onClick={() => void handleTestAi("fallback")}
                  >
                    <Sparkles size={13} />
                    <span>
                      {aiTestingTarget === "fallback" ? "Проверка…" : "Проверить DeepSeek"}
                    </span>
                  </button>
                </div>

                <div className="ed-row-3">
                  <label className="ed-field">
                    <span>
                      DeepSeek Key {aiCfg.hasApiKey ? `(${aiCfg.apiKeyMasked})` : "(не задан)"}
                    </span>
                    <input
                      type="password"
                      className="ed-input is-mono"
                      placeholder={
                        aiCfg.hasApiKey ? "Оставьте пустым, чтобы не менять" : "sk-... или UUID"
                      }
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                    />
                  </label>

                  <label className="ed-field">
                    <span>Base URL</span>
                    <input
                      type="text"
                      className="ed-input is-mono"
                      value={aiCfg.baseUrl}
                      onChange={(e) => setAiCfg({ ...aiCfg, baseUrl: e.target.value })}
                    />
                  </label>

                  <label className="ed-field">
                    <span>Модель DeepSeek</span>
                    <input
                      type="text"
                      className="ed-input is-mono"
                      list="deepseek-models-list"
                      value={aiCfg.model}
                      onChange={(e) => setAiCfg({ ...aiCfg, model: e.target.value })}
                    />
                    <datalist id="deepseek-models-list">
                      <option value="deepseek-chat" />
                      <option value="deepseek-flash" />
                      <option value="deepseek-reasoner" />
                    </datalist>
                  </label>
                </div>
              </div>

              <div className="ed-row-2">
                <label className="ed-field">
                  <span>Макс. символов вопроса (ученик)</span>
                  <input
                    type="number"
                    min={60}
                    max={2000}
                    className="ed-input"
                    value={aiCfg.maxMessageChars}
                    onChange={(e) =>
                      setAiCfg({ ...aiCfg, maxMessageChars: Number(e.target.value) || 200 })
                    }
                  />
                </label>

                <label className="ed-field">
                  <span>Дневной лимит токенов/ключ (ученик)</span>
                  <input
                    type="number"
                    min={500}
                    step={500}
                    className="ed-input"
                    value={aiCfg.dailyWeightedTokenLimit}
                    onChange={(e) =>
                      setAiCfg({
                        ...aiCfg,
                        dailyWeightedTokenLimit: Number(e.target.value) || 10000,
                      })
                    }
                  />
                </label>
              </div>

              <label className="ai-cfg-check">
                <input
                  type="checkbox"
                  checked={aiCfg.includeLessonContext}
                  onChange={(e) =>
                    setAiCfg({ ...aiCfg, includeLessonContext: e.target.checked })
                  }
                />
                <span>Подкладывать ИИ текущий шаг урока / задачу банка</span>
              </label>

              <label className="ed-field">
                <div className="ed-subhead">
                  <span>Системный скилл преподавателя (инструкция для ИИ)</span>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() =>
                      defaultPrompt && setAiCfg({ ...aiCfg, systemPrompt: defaultPrompt })
                    }
                  >
                    <RotateCcw size={12} />
                    <span>Сбросить</span>
                  </button>
                </div>
                <textarea
                  rows={5}
                  className="ed-textarea"
                  value={aiCfg.systemPrompt}
                  onChange={(e) => setAiCfg({ ...aiCfg, systemPrompt: e.target.value })}
                />
              </label>

              {aiNotice && (
                <div className={`ai-cfg-test-res ${aiNotice.ok ? "is-ok" : "is-err"}`}>
                  {aiNotice.text}
                </div>
              )}

              <div className="ai-cfg-actions">
                <button
                  type="button"
                  className="mini-chip-btn is-primary"
                  disabled={aiSaving}
                  onClick={() => void handleSaveAiConfig()}
                >
                  <Save size={14} />
                  <span>{aiSaving ? "Сохранение…" : "Сохранить настройки"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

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
                  ? m.senderName || "ИИ-наставник"
                  : m.senderName || "Первоадмин";
                const timeStr = formatTimeHHMM(m.at);

                return (
                  <div
                    key={m.id || `amsg-${idx}`}
                    className={`chat-msg ${
                      isStudent ? "is-user is-incoming" : "is-admin is-outgoing"
                    } ${m.sender === "ai" ? "is-ai-reply" : ""}`}
                  >
                    <div className="chat-msg-meta">
                      <span className="chat-msg-sender">{senderLabel}</span>
                      {m.sender === "ai" && m.aiProvider && (
                        <span
                          className={`chat-ai-provider-pill ${
                            m.aiProvider === "primary" ? "is-primary" : "is-fallback"
                          }`}
                          title={m.aiModel || (m.aiProvider === "primary" ? "Google AI Studio" : "DeepSeek")}
                        >
                          {m.aiProvider === "primary" ? "Gemini" : "DeepSeek"}
                          {m.aiModel ? ` · ${m.aiModel}` : ""}
                        </span>
                      )}
                      {timeStr && <span className="chat-msg-time">{timeStr}</span>}
                    </div>
                    {isStudent && m.context && (
                      <div className="chat-msg-context">📍 {m.context}</div>
                    )}
                    <div className="chat-msg-text">
                      <ChatRichText text={m.text} />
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
            />
            <button
              type="button"
              className="chat-send-btn"
              aria-label="Отправить ответ"
              onClick={() => void handleReply()}
              disabled={sending || !draft.trim()}
            >
              {sending ? <CheckCircle2 size={18} /> : <Send size={18} strokeWidth={2.4} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
