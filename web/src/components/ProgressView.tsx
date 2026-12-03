import { Lock, LogOut, RotateCcw, Shield, User } from "lucide-react";
import { formatAccessSummary } from "../access";
import { AuthSession, KeyAccessConfig, SectionId, TrackData } from "../types";

interface ProgressViewProps {
  session: AuthSession;
  access: KeyAccessConfig;
  tracks: TrackData[];
  activeTrack: TrackData;
  completedSteps: Record<string, number[]>;
  masteredCount: number;
  totalTraps: number;
  solvedQuickCount: number;
  totalQuickCount: number;
  solvedRealCount: number;
  totalRealCount: number;
  onSelectTrack: (trackId: string) => void;
  onJumpSection: (sectionId: SectionId) => void;
  onResetProgress: () => void;
  onLogout: () => void;
}

function pluralize(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function ProgressView({
  session,
  access,
  tracks,
  activeTrack,
  completedSteps,
  masteredCount,
  totalTraps,
  solvedQuickCount,
  totalQuickCount,
  solvedRealCount,
  totalRealCount,
  onSelectTrack,
  onJumpSection,
  onResetProgress,
  onLogout,
}: ProgressViewProps) {
  const roleLabel =
    session.role === "root_admin"
      ? "Первоадмин"
      : session.role === "admin"
      ? "Администратор"
      : "Ученик";

  const allowedSet = new Set(access.allowedTracks);

  return (
    <div className="tab-content-pad">
      <h1 className="lesson-h1">Твой прогресс</h1>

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
        <h2 className="info-block-title">Олимпиадная цель</h2>
        <div className="sheet-track-list" style={{ marginBottom: 0 }}>
          {tracks.map((tr) => {
            const unlocked = allowedSet.has(tr.id);
            return (
              <button
                key={tr.id}
                type="button"
                disabled={!unlocked}
                className={`sheet-option ${tr.id === activeTrack.id ? "is-active" : ""} ${
                  !unlocked ? "is-locked" : ""
                }`}
                onClick={() => {
                  if (unlocked) onSelectTrack(tr.id);
                }}
              >
                <div>
                  <div className="sheet-option-title">
                    {tr.title} {!unlocked && <Lock size={13} style={{ marginLeft: 4 }} />}
                  </div>
                  <div className="sheet-option-sub">
                    {unlocked ? tr.subtitle : "Не входит в текущий тариф ключа"}
                  </div>
                </div>
                <span className="stat-chip">
                  {unlocked ? tr.totalProblems : <Lock size={13} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="info-block">
        <h2 className="info-block-title">Разделы трека «{activeTrack.title}»</h2>
        <div className="sheet-track-list" style={{ marginBottom: 0 }}>
          {activeTrack.sections.map((sec) => {
            const totalSteps = sec.lessons.reduce(
              (acc, l) => acc + Math.max(1, l.steps.length || l.stepCount || 1),
              0
            );
            const doneSteps = sec.lessons.reduce((acc, l) => {
              const len = Math.max(1, l.steps.length || l.stepCount || 1);
              return acc + Math.min(len, new Set(completedSteps[l.id] ?? []).size);
            }, 0);
            const pct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
            return (
              <button
                key={sec.id}
                type="button"
                className="sheet-option"
                onClick={() => onJumpSection(sec.id)}
              >
                <div>
                  <div className="sheet-option-title">{sec.fullName}</div>
                  <div className="sheet-option-sub">
                    {pluralize(sec.lessons.length, "модуль", "модуля", "модулей")} ·{" "}
                    {pluralize(sec.problemCount, "задача", "задачи", "задач")} ({sec.frequencyPct}%)
                  </div>
                </div>
                <span className="stat-chip">{pct}%</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="info-block">
        <h2 className="info-block-title">Банк задач</h2>
        <p className="prob-summary" style={{ marginBottom: 4 }}>
          ⚡ Быстрые задачи: <strong>{solvedQuickCount}</strong> из {totalQuickCount}.
        </p>
        <p className="prob-summary" style={{ marginBottom: 0 }}>
          🏛 Реальные олимпиады: <strong>{solvedRealCount}</strong> из {totalRealCount}.
        </p>
      </div>

      <div className="info-block">
        <h2 className="info-block-title">Анти-ловушки</h2>
        <p className="prob-summary" style={{ marginBottom: 0 }}>
          Разобрано ловушек жюри: <strong>{masteredCount}</strong> из {totalTraps}.
        </p>
      </div>

      <button type="button" className="btn-3d is-secondary" onClick={onResetProgress}>
        <RotateCcw size={18} />
        <span>Сбросить прогресс</span>
      </button>
    </div>
  );
}
