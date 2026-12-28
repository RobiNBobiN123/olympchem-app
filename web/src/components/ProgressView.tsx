import { LogOut, Monitor, Moon, Shield, Sun, User } from "lucide-react";
import valentMark from "../assets/brand/mark.svg";
import { formatAccessSummary } from "../access";
import { AppThemeMode } from "../theme";
import { AuthSession, KeyAccessConfig } from "../types";

interface ProgressViewProps {
  session: AuthSession;
  access: KeyAccessConfig;
  themeMode: AppThemeMode;
  onChangeTheme: (mode: AppThemeMode) => void;
  onLogout: () => void;
}

const THEME_OPTIONS: Array<{
  id: AppThemeMode;
  label: string;
  swatchClass: string;
}> = [
  { id: "light", label: "Светлая", swatchClass: "is-light" },
  { id: "dark", label: "Тёмная", swatchClass: "is-dark" },
  { id: "system", label: "Как в системе", swatchClass: "is-system" },
];

export function ProgressView({
  session,
  access,
  themeMode,
  onChangeTheme,
  onLogout,
}: ProgressViewProps) {
  const roleLabel =
    session.role === "root_admin"
      ? "Первоадмин"
      : session.role === "admin"
      ? "Администратор"
      : "Ученик";

  return (
    <div className="tab-content-pad">
      <h1 className="lesson-h1">Личный кабинет</h1>

      <div className="info-block account-card">
        <div className="account-head">
          <div className="account-identity">
            <span className={`account-avatar is-${session.role}`}>
              {session.role === "user" ? <User size={18} /> : <Shield size={18} />}
            </span>
            <div>
              <div className="account-name">{session.displayName}</div>
              <div className="account-role-line">
                <span>{roleLabel}</span>
                <span>·</span>
                <code>{session.code}</code>
              </div>
              {session.role === "user" && (
                <div className="account-access-line">
                  Доступ: {formatAccessSummary(access)}
                  {access.expiresAt &&
                    ` · до ${new Date(access.expiresAt).toLocaleDateString("ru-RU")}`}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            className="mini-chip-btn is-danger"
            data-testid="logout-btn"
            onClick={onLogout}
          >
            <LogOut size={14} />
            <span>Выйти</span>
          </button>
        </div>
      </div>

      <div className="info-block">
        <h2 className="info-block-title">Тема приложения</h2>
        <div className="theme-picker-grid" role="radiogroup" aria-label="Тема приложения">
          {THEME_OPTIONS.map((opt) => {
            const active = themeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`theme-opt-${opt.id}`}
                className={`theme-option-btn ${active ? "is-active" : ""}`}
                onClick={() => onChangeTheme(opt.id)}
              >
                <span className={`theme-swatch ${opt.swatchClass}`} aria-hidden="true" />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {opt.id === "light" ? (
                    <Sun size={13} />
                  ) : opt.id === "dark" ? (
                    <Moon size={13} />
                  ) : (
                    <Monitor size={13} />
                  )}
                  <span>{opt.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="info-block valent-about-card">
        <img src={valentMark} alt="" aria-hidden="true" className="valent-about-mark" />
        <div className="valent-about-body">
          <div className="valent-about-title">Valent</div>
          <p className="valent-about-sub">
            Школа олимпиадной химии · ВсОШ, Всесиб и МОШ: теория, задачи и разборы
          </p>
        </div>
      </div>
    </div>
  );
}
