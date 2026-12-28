import { useEffect, useRef } from "react";
import { BookOpen, Check, ChevronDown, GraduationCap } from "lucide-react";
import { pluralizeModules } from "../pathKit/path";
import { SectionIcon } from "../pathKit/sectionIcons";
import { GradeLevel, SectionData, TrackData } from "../types";

interface SectionHeaderProps {
  activeTrack: TrackData;
  activeSection: SectionData;
  progressPct: number;
  pickerMode: "course" | "section" | null;
  onOpenPicker: (mode: "course" | "section") => void;
  courseBtnRef: React.RefObject<HTMLButtonElement | null>;
  sectionBtnRef: React.RefObject<HTMLButtonElement | null>;
  gradeOptions: GradeLevel[];
  gradeFilter: GradeLevel;
  gradeCounts: Record<string, number>;
  gradeMenuOpen: boolean;
  onGradeMenuOpenChange: (open: boolean) => void;
  onChangeGradeFilter: (next: GradeLevel) => void;
}

function gradeLabel(g: GradeLevel): string {
  return g === "all" ? "Все классы" : `${g} класс`;
}

export function SectionHeader({
  activeTrack,
  activeSection,
  progressPct,
  pickerMode,
  onOpenPicker,
  courseBtnRef,
  sectionBtnRef,
  gradeOptions,
  gradeFilter,
  gradeCounts,
  gradeMenuOpen,
  onGradeMenuOpenChange,
  onChangeGradeFilter,
}: SectionHeaderProps) {
  const gradeBoxRef = useRef<HTMLDivElement | null>(null);
  const gradeToggleRef = useRef<HTMLButtonElement | null>(null);
  const gradeMenuRef = useRef<HTMLDivElement | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);

  const hasGradeFilter = gradeOptions.length > 1;
  const isWideCourse = activeTrack.title.length > 12;

  useEffect(() => {
    if (!gradeMenuOpen) return;
    const activeBtn = gradeMenuRef.current?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]'
    );
    activeBtn?.focus({ preventScroll: true });

    const onPointerDown = (e: PointerEvent) => {
      if (gradeBoxRef.current && !gradeBoxRef.current.contains(e.target as Node)) {
        onGradeMenuOpenChange(false);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (gradeBoxRef.current && !gradeBoxRef.current.contains(e.target as Node)) {
        onGradeMenuOpenChange(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [gradeMenuOpen, onGradeMenuOpenChange]);

  const closeGradeMenu = (refocus: boolean) => {
    onGradeMenuOpenChange(false);
    if (refocus) {
      gradeToggleRef.current?.focus({ preventScroll: true });
    }
  };

  const handleGradeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && gradeMenuOpen) {
      e.preventDefault();
      closeGradeMenu(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (!gradeMenuOpen) {
      onGradeMenuOpenChange(true);
      return;
    }
    const buttons = Array.from(
      gradeMenuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []
    );
    if (buttons.length === 0) return;
    const cur = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const target =
      e.key === "Home"
        ? 0
        : e.key === "End"
        ? buttons.length - 1
        : (cur + buttons.length + (e.key === "ArrowDown" ? 1 : -1)) % buttons.length;
    buttons[target]?.focus();
  };

  const handlePickGrade = (next: GradeLevel) => {
    closeGradeMenu(true);
    if (next === gradeFilter) return;
    onChangeGradeFilter(next);
    if (statusRef.current) {
      const count = gradeCounts[next] ?? 0;
      statusRef.current.textContent = `${gradeLabel(next)}, ${pluralizeModules(count)}`;
    }
  };

  const allChoices: GradeLevel[] = ["all", ...gradeOptions];

  return (
    <header className="oh-header">
      <div className={`oh-wrap oh-header-inner ${hasGradeFilter ? "has-grade" : ""}`}>
        <div className="oh-pickers">
          <button
            ref={courseBtnRef}
            type="button"
            className={`oh-picker-btn ${isWideCourse ? "is-course-wide" : ""}`}
            aria-haspopup="dialog"
            aria-expanded={pickerMode === "course"}
            data-testid="course-picker-btn"
            onClick={() => {
              onGradeMenuOpenChange(false);
              onOpenPicker("course");
            }}
          >
            <span className="oh-picker-icon" aria-hidden="true">
              <BookOpen size={25} strokeWidth={1.85} />
            </span>
            <span className="oh-picker-text">
              <small>Курс</small>
              <strong className={isWideCourse ? "is-wide" : undefined}>
                {activeTrack.title}
              </strong>
            </span>
            <ChevronDown className="oh-picker-caret" size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>

          <button
            ref={sectionBtnRef}
            type="button"
            className="oh-picker-btn"
            aria-haspopup="dialog"
            aria-expanded={pickerMode === "section"}
            data-testid="section-picker-btn"
            onClick={() => {
              onGradeMenuOpenChange(false);
              onOpenPicker("section");
            }}
          >
            <span className="oh-picker-icon is-emblem" key={activeSection.id} aria-hidden="true">
              <SectionIcon sectionId={activeSection.id} size={25} strokeWidth={1.85} />
            </span>
            <span className="oh-picker-text">
              <small>Раздел</small>
              <strong>{activeSection.shortName}</strong>
            </span>
            <ChevronDown className="oh-picker-caret" size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>

        <div className={`oh-progress-row ${hasGradeFilter ? "with-grade" : ""}`}>
          <div className="oh-summary">
            <span className="oh-summary-label">
              Прогресс <i>раздела</i>
            </span>
            <div
              className="oh-track"
              role="progressbar"
              aria-label="Прогресс раздела"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
            >
              <div className="oh-level" style={{ width: `${progressPct}%` }} />
            </div>
            <b className="oh-percent">{progressPct}%</b>
          </div>

          {hasGradeFilter && (
            <div className="oh-grade-box" ref={gradeBoxRef} onKeyDown={handleGradeKeyDown}>
              <button
                ref={gradeToggleRef}
                type="button"
                className="oh-grade-toggle"
                aria-expanded={gradeMenuOpen}
                aria-controls="oh-grade-choices"
                data-testid="grade-filter-toggle"
                onClick={() => onGradeMenuOpenChange(!gradeMenuOpen)}
              >
                <GraduationCap size={18} strokeWidth={2.05} aria-hidden="true" />
                <span>{gradeLabel(gradeFilter)}</span>
                <ChevronDown
                  className="oh-grade-arrow"
                  size={16}
                  strokeWidth={2.4}
                  aria-hidden="true"
                />
              </button>

              {gradeMenuOpen && (
                <div
                  id="oh-grade-choices"
                  ref={gradeMenuRef}
                  className="oh-grade-menu"
                  role="group"
                  aria-label="Фильтр по классам"
                >
                  {allChoices.map((g) => {
                    const selected = g === gradeFilter;
                    const count = gradeCounts[g] ?? 0;
                    return (
                      <button
                        key={g}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`grade-option-${g}`}
                        onClick={() => handlePickGrade(g)}
                      >
                        {gradeLabel(g)}
                        <span>{pluralizeModules(count)}</span>
                        {selected ? <Check size={18} strokeWidth={2.3} aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div ref={statusRef} className="oh-sr" role="status" aria-live="polite" />
      </div>
    </header>
  );
}
