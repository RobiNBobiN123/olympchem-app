import { FormEvent, useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import valentSchoolLogo from "../assets/brand/valent-school.svg";
import valentSchoolDarkLogo from "../assets/brand/valent-school-dark.svg";
import { loginWithKey } from "../api";
import { getTelegramDisplayName, getTelegramPlatform, isTelegramMiniApp } from "../telegram";
import { AuthSession } from "../types";

interface AuthGateProps {
  effectiveTheme?: "light" | "dark";
  onSuccess: (session: AuthSession) => void;
}

export function AuthGate({ effectiveTheme = "light", onSuccess }: AuthGateProps) {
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

  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState(() => (inTelegram ? getTelegramDisplayName() : ""));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      setError("Введите ключ доступа");
      return;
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

  return (
    <div className="auth-gate">
      <div className="auth-card">
        <div className="auth-brand-wrap">
          <img
            src={effectiveTheme === "dark" ? valentSchoolDarkLogo : valentSchoolLogo}
            alt="Valent — Школа олимпиадной химии"
            className="auth-brand-logo"
          />
        </div>
        <h1 className="sr-only">Valent — Школа олимпиадной химии</h1>
        <p className="auth-subtitle">
          Вход по персональному ключу доступа · ВсОШ, Всесиб и МОШ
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
