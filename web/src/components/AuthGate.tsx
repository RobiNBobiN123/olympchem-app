import { FormEvent, useState } from "react";
import { FlaskConical, KeyRound, Server, ShieldCheck, Wifi } from "lucide-react";
import { checkServerMode, getApiBaseUrl, loginWithKey, setApiBaseUrl } from "../api";
import { getTelegramDisplayName, getTelegramPlatform, isTelegramMiniApp } from "../telegram";
import { AuthSession } from "../types";

interface AuthGateProps {
  onSuccess: (session: AuthSession) => void;
}

function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(\d{1,3}(\.\d{1,3}){3}|localhost)(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

export function AuthGate({ onSuccess }: AuthGateProps) {
  const isNativeApk = Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );
  const inTelegram = isTelegramMiniApp();
  const tgPlatform = inTelegram ? getTelegramPlatform() : null;
  const tgPlatformLabel =
    tgPlatform === "ios"
      ? "iPhone"
      : tgPlatform === "android"
      ? "Android"
      : tgPlatform === "macos"
      ? "macOS"
      : tgPlatform === "tdesktop"
      ? "Desktop"
      : "";

  const initialServer = getApiBaseUrl();
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState(() => (inTelegram ? getTelegramDisplayName() : ""));
  const [serverUrl, setServerUrl] = useState(initialServer);
  const [serverPanelOpen, setServerPanelOpen] = useState(isNativeApk && !initialServer && !inTelegram);
  const [pingStatus, setPingStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCheckServer = async () => {
    const normalized = normalizeServerUrl(serverUrl);
    if (!normalized && isNativeApk) {
      setPingStatus("fail");
      setError("Укажите адрес вашего VPS-сервера (например https://domain.ru или http://IP)");
      return;
    }
    setServerUrl(normalized);
    setApiBaseUrl(normalized);
    setPingStatus("checking");
    setError(null);
    const mode = await checkServerMode();
    setPingStatus(mode === "server" ? "ok" : "fail");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      setError("Введите ключ доступа");
      return;
    }

    const normalizedServer = normalizeServerUrl(serverUrl);
    if (isNativeApk && !normalizedServer) {
      setServerPanelOpen(true);
      setError("Укажите адрес вашего VPS-сервера (например https://domain.ru или http://IP)");
      return;
    }
    if (normalizedServer || serverUrl.trim() === "") {
      setServerUrl(normalizedServer);
      setApiBaseUrl(normalizedServer);
    }

    setLoading(true);
    setError(null);
    try {
      const res = await loginWithKey(cleaned, displayName.trim());
      if (res.ok && res.session) {
        onSuccess(res.session);
      } else {
        setError(res.error || "Не удалось войти по ключу");
      }
    } catch {
      setError("Ошибка соединения с сервером");
    } finally {
      setLoading(false);
    }
  };

  const activeHostLabel = normalizeServerUrl(serverUrl).replace(/^https?:\/\//i, "");

  return (
    <div className="auth-gate">
      <div className="auth-card">
        <div className="auth-logo-wrap" aria-hidden="true">
          <FlaskConical size={34} strokeWidth={2.4} />
        </div>

        <h1 className="auth-title">ОлимпХимия</h1>
        <p className="auth-subtitle">
          Вход на платформу ВсОШ · Всесиб · МОШ осуществляется по персональному ключу доступа
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field">
            <span className="auth-label">Ключ доступа</span>
            <div className="auth-input-wrap">
              <KeyRound size={17} className="auth-input-icon" aria-hidden="true" />
              <input
                type="text"
                className="auth-input is-code"
                data-testid="auth-key-input"
                placeholder="KELIF-USR-XXXX-XXXX"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\s+/g, "").toUpperCase());
                  if (error) setError(null);
                }}
              />
            </div>
          </label>

          <label className="auth-field">
            <span className="auth-label">Имя или ник (необязательно)</span>
            <input
              type="text"
              className="auth-input"
              data-testid="auth-name-input"
              placeholder="Например, Артём · 10 класс"
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>

          {!inTelegram && (
            <button
              type="button"
              className="auth-server-toggle"
              data-testid="auth-server-toggle"
              onClick={() => setServerPanelOpen((v) => !v)}
            >
              <Server size={14} />
              <span>
                {activeHostLabel
                  ? `Сервер: ${activeHostLabel}`
                  : "Настроить адрес сервера (VPS)"}
              </span>
            </button>
          )}

          {!inTelegram && serverPanelOpen && (
            <div className="auth-server-box" data-testid="auth-server-box">
              <label className="auth-field">
                <span className="auth-label">Адрес VPS сервера</span>
                <input
                  type="url"
                  className="auth-input"
                  data-testid="auth-server-input"
                  placeholder="https://chem.example.ru или http://123.45.67.89"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value);
                    setPingStatus("idle");
                    if (error) setError(null);
                  }}
                />
              </label>
              <div className="auth-server-row">
                <button
                  type="button"
                  className="mini-chip-btn"
                  data-testid="auth-server-ping"
                  disabled={pingStatus === "checking"}
                  onClick={() => void handleCheckServer()}
                >
                  <Wifi size={13} />
                  <span>{pingStatus === "checking" ? "Проверка…" : "Проверить связь"}</span>
                </button>
                {pingStatus === "ok" && (
                  <span className="auth-ping-badge is-ok">🟢 Сервер отвечает</span>
                )}
                {pingStatus === "fail" && (
                  <span className="auth-ping-badge is-fail">🔴 Нет ответа</span>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="auth-error" role="alert" data-testid="auth-error">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn-3d"
            data-testid="auth-submit-btn"
            disabled={loading}
          >
            {loading ? "Проверка ключа..." : "Войти по ключу"}
          </button>
        </form>

        <div className="auth-footnote">
          <ShieldCheck size={15} />
          <span>
            {inTelegram
              ? `Telegram Mini App${tgPlatformLabel ? ` · ${tgPlatformLabel}` : ""} · вход по ключу доступа`
              : "Ключ ученика или администратора определяет доступные разделы"}
          </span>
        </div>
      </div>
    </div>
  );
}
