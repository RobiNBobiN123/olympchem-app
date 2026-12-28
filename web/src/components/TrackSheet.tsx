import { useEffect, useRef } from "react";
import { Check, Lock, Star, X } from "lucide-react";
import {
  formatDecimalComma,
  pluralizeModules,
  sectionIdToOhTheme,
} from "../pathKit/path";
import { SectionIcon } from "../pathKit/sectionIcons";
import { SectionId, TrackData } from "../types";

interface TrackSheetProps {
  mode: "course" | "section";
  tracks: TrackData[];
  activeTrack: TrackData;
  activeSectionId: SectionId;
  completedSteps: Record<string, number[]>;
  allowedTrackIds?: string[];
  onSelectTrack: (trackId: string) => void;
  onSelectSection: (sectionId: SectionId) => void;
  onClose: () => void;
}

export function TrackSheet({
  mode,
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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStartY = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest(".oh-sheet-cap, .oh-sheet-handle") && !target.closest("button")) {
      dragStartY.current = e.clientY;
      panelRef.current?.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current == null || !panelRef.current) return;
    const dy = Math.max(0, e.clientY - dragStartY.current);
    panelRef.current.style.transform = `translateY(${dy}px)`;
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current == null || !panelRef.current) return;
    const dy = e.clientY - dragStartY.current;
    panelRef.current.style.transform = "";
    dragStartY.current = null;
    if (dy > 68) onClose();
  };

  const isCourse = mode === "course";

  return (
    <div className="oh-sheet-backdrop" onClick={onClose} role="presentation">
      <div
        ref={panelRef}
        className="oh-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="oh-sheet-title"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div className="oh-sheet-handle" aria-hidden="true" />
        <div className="oh-sheet-cap">
          <h2 id="oh-sheet-title">{isCourse ? "Выбери курс" : "Выбери раздел"}</h2>
          <button
            type="button"
            className="oh-sheet-dismiss"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <X size={24} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="oh-sheet-inside">
          {isCourse ? (
            <div>
              {tracks.map((tr) => {
                const unlocked = !allowedSet || allowedSet.has(tr.id);
                const selected = tr.id === activeTrack.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    disabled={!unlocked}
                    aria-pressed={selected}
                    data-testid={`sheet-track-${tr.id}`}
                    className={`oh-option is-course ${!unlocked ? "is-locked" : ""}`}
                    onClick={() => {
                      if (!unlocked) return;
                      onClose();
                      if (!selected) onSelectTrack(tr.id);
                    }}
                  >
                    <span className="oh-option-body">
                      <strong>
                        {tr.title}
                        {!unlocked && <Lock size={14} strokeWidth={2.2} aria-hidden="true" />}
                      </strong>
                      <small>
                        {unlocked ? tr.subtitle : "Не входит в текущий тариф ключа"}
                      </small>
                    </span>
                    {selected && unlocked ? (
                      <Check className="oh-option-check" size={20} strokeWidth={2.2} aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div>
              <p className="oh-sheet-subtitle">{activeTrack.title}</p>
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
                const selected = sec.id === activeSectionId;
                const ohTheme = sectionIdToOhTheme(sec.id);

                return (
                  <button
                    key={sec.id}
                    type="button"
                    aria-pressed={selected}
                    data-oh-theme={ohTheme ?? undefined}
                    data-testid={`sheet-sec-${sec.id}`}
                    className="oh-option"
                    onClick={() => {
                      onClose();
                      if (!selected) onSelectSection(sec.id);
                    }}
                  >
                    <span className="oh-option-icon" aria-hidden="true">
                      <SectionIcon sectionId={sec.id} size={25} strokeWidth={1.85} />
                    </span>
                    <span className="oh-option-body">
                      <strong>{sec.shortName}</strong>
                      <small>
                        {pluralizeModules(sec.lessons.length)}
                        {sec.avgDifficulty > 0 ? (
                          <>
                            {" · "}
                            {formatDecimalComma(sec.avgDifficulty)}
                            <Star size={12} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                          </>
                        ) : null}
                      </small>
                    </span>
                    {selected ? (
                      <Check className="oh-option-check" size={20} strokeWidth={2.2} aria-hidden="true" />
                    ) : null}
                    <span className="oh-option-done">{pct}%</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
