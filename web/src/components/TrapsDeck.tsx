import { useMemo, useState } from "react";
import { Check, Lock } from "lucide-react";
import { SectionId, TrapCard } from "../types";

interface TrapsDeckProps {
  traps: TrapCard[];
  masteredTraps: string[];
  hasAccess?: boolean;
  onToggleMastered: (trapId: string) => void;
}

const SECTION_FILTERS: Array<{ id: SectionId | "all"; label: string }> = [
  { id: "all", label: "Все разделы" },
  { id: "general", label: "Общая химия" },
  { id: "inorganic", label: "Неорганика" },
  { id: "physical", label: "Физхимия" },
  { id: "organic", label: "Органика" },
  { id: "analytical", label: "Аналитика" },
  { id: "biochem_polymers", label: "Биохимия" },
];

export function TrapsDeck({ traps, masteredTraps, hasAccess = true, onToggleMastered }: TrapsDeckProps) {
  const [filter, setFilter] = useState<SectionId | "all">("all");

  const visible = useMemo(
    () => (filter === "all" ? traps : traps.filter((t) => t.section === filter)),
    [traps, filter]
  );

  const masteredSet = useMemo(() => new Set(masteredTraps), [masteredTraps]);

  if (!hasAccess) {
    return (
      <div className="tab-content-pad">
        <h1 className="lesson-h1">Ловушки жюри</h1>
        <div className="info-block locked-empty-card" data-testid="traps-locked-notice">
          <Lock size={26} />
          <p className="prob-summary" style={{ marginBottom: 0 }}>
            Доступ к колоде «Ловушки жюри» не включён в текущий тариф вашего ключа.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="tab-content-pad">
      <h1 className="lesson-h1">Ловушки жюри ({masteredTraps.length}/{traps.length})</h1>

      <div className="filter-strip" role="tablist" aria-label="Фильтр ловушек по разделам">
        {SECTION_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`filter-pill ${filter === f.id ? "is-active" : ""}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {visible.map((item) => {
        const isDone = masteredSet.has(item.id);
        return (
          <article key={item.id} className={`trap-card ${isDone ? "is-mastered" : ""}`}>
            <div className="trap-card-head">
              <span className="trap-source">{item.sourceLabel}</span>
              <span className="meta-pill">{item.difficulty}★</span>
            </div>
            <p className="trap-text">{item.trap}</p>
            <p className="trap-context">{item.summary}</p>
            <button
              type="button"
              className={`master-btn ${isDone ? "is-checked" : ""}`}
              onClick={() => onToggleMastered(item.id)}
            >
              <Check size={15} strokeWidth={3} />
              <span>{isDone ? "Запомнил" : "Взять на заметку"}</span>
            </button>
          </article>
        );
      })}
    </div>
  );
}
