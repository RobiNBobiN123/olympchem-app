import { ChevronDown, ChevronRight } from "lucide-react";

interface SectionHeaderProps {
  headerTitle: string;
  nextSectionName: string;
  progressPct: number;
  onOpenPicker: () => void;
  onNextSection: () => void;
}

export function SectionHeader({
  headerTitle,
  nextSectionName,
  progressPct,
  onOpenPicker,
  onNextSection,
}: SectionHeaderProps) {
  return (
    <header className="top-header">
      <div className="header-row-top">
        <button
          type="button"
          className="section-trigger"
          onClick={onOpenPicker}
          aria-label={`Выбрать раздел или олимпиаду (сейчас: ${headerTitle})`}
        >
          <span className="section-dot" aria-hidden="true" />
          <span className="section-title">{headerTitle}</span>
          <ChevronDown size={18} strokeWidth={2.75} className="section-caret" aria-hidden="true" />
        </button>

        <span className="progress-pct" data-testid="section-progress-pct">
          {progressPct}%
        </span>
      </div>

      <div className="header-row-bar">
        <div
          className="progress-track"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Прогресс раздела: ${progressPct}%`}
        >
          <div key={headerTitle} className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <button
          type="button"
          className="next-section-btn"
          data-testid="next-section-btn"
          onClick={onNextSection}
          title={`Дальше: ${nextSectionName}`}
          aria-label={`Перейти к разделу ${nextSectionName}`}
        >
          <ChevronRight size={22} strokeWidth={3} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
