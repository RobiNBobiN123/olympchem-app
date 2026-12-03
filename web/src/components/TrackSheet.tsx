import { Lock } from "lucide-react";
import { SectionId, TrackData } from "../types";

interface TrackSheetProps {
  tracks: TrackData[];
  activeTrack: TrackData;
  activeSectionId: SectionId;
  completedSteps: Record<string, number[]>;
  allowedTrackIds?: string[];
  onSelectTrack: (trackId: string) => void;
  onSelectSection: (sectionId: SectionId) => void;
  onClose: () => void;
}

function pluralizeModules(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} модуль`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} модуля`;
  return `${n} модулей`;
}

export function TrackSheet({
  tracks,
  activeTrack,
  activeSectionId,
  completedSteps,
  allowedTrackIds,
  onSelectTrack,
  onSelectSection,
  onClose,
}: TrackSheetProps) {
  const allowedSet = allowedTrackIds ? new Set(allowedTrackIds) : null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Выбор курса и раздела"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />

        <h2 className="sheet-h2">Курсы и треки</h2>
        <div className="sheet-track-list">
          {tracks.map((tr) => {
            const unlocked = !allowedSet || allowedSet.has(tr.id);
            return (
              <button
                key={tr.id}
                type="button"
                disabled={!unlocked}
                data-testid={`sheet-track-${tr.id}`}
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

        <h2 className="sheet-h2">Разделы ({activeTrack.title})</h2>
        <div className="sheet-track-list">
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
                data-testid={`sheet-sec-${sec.id}`}
                className={`sheet-option ${sec.id === activeSectionId ? "is-active" : ""}`}
                onClick={() => {
                  onSelectSection(sec.id);
                  onClose();
                }}
              >
                <div>
                  <div className="sheet-option-title">{sec.headerTitle}</div>
                  <div className="sheet-option-sub">
                    {pluralizeModules(sec.lessons.length)} · ср. сложность {sec.avgDifficulty.toFixed(1)}★
                  </div>
                </div>
                <span className="stat-chip">{pct}%</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
