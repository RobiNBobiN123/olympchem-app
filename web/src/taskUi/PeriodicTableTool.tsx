import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Calculator, Maximize2, Minimize2, Search, Settings2, X } from "lucide-react";
import {
  ELEMENT_BY_Z,
  formatElementMass,
  getElementCellColor,
  PERIODIC_DATASET_META,
  PERIODIC_ELEMENTS,
  PeriodicElement,
  searchPeriodicElements,
} from "./periodicData";
import {
  loadRecentElements,
  loadTablePrefs,
  PeriodicTablePrefs,
  saveRecentElements,
  saveTablePrefs,
} from "./storage";
import { useTaskUi } from "./TaskUiContext";

interface PeriodicTableToolProps {
  onInsertMass: (mass: string) => void;
}

export function PeriodicTableTool({ onInsertMass }: PeriodicTableToolProps) {
  const { session, registerEscapeLayer } = useTaskUi();
  const userCode = session?.code;

  const [prefs, setPrefs] = useState<PeriodicTablePrefs>(() => loadTablePrefs(userCode));
  const [recent, setRecent] = useState<number[]>(() => loadRecentElements(userCode));
  const [selectedZ, setSelectedZ] = useState<number>(() => {
    const r = loadRecentElements(userCode);
    return r[0] || 29;
  });
  const [zoom, setZoom] = useState(false);
  const [query, setQuery] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);

  const panRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPrefs(loadTablePrefs(userCode));
    const rec = loadRecentElements(userCode);
    setRecent(rec);
    if (rec[0]) setSelectedZ(rec[0]);
  }, [userCode]);

  useEffect(() => {
    if (!optionsOpen) return;
    return registerEscapeLayer("vt-table-options", 70, () => setOptionsOpen(false));
  }, [optionsOpen, registerEscapeLayer]);

  useEffect(() => {
    if (!query) return;
    return registerEscapeLayer("vt-table-search", 65, () => setQuery(""));
  }, [query, registerEscapeLayer]);

  const updatePref = <K extends keyof PeriodicTablePrefs>(key: K, val: PeriodicTablePrefs[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: val };
      saveTablePrefs(userCode, next);
      return next;
    });
  };

  const selectedEl = ELEMENT_BY_Z.get(selectedZ) || PERIODIC_ELEMENTS[28];
  const selectedMass = formatElementMass(selectedEl, prefs.round);
  const hits = useMemo(() => searchPeriodicElements(query), [query]);

  const centerOnElement = (z: number) => {
    window.requestAnimationFrame(() => {
      const pan = panRef.current;
      const btn = pan?.querySelector<HTMLElement>(`[data-el-z="${z}"]`);
      if (pan && btn) {
        pan.scrollLeft = btn.offsetLeft - pan.clientWidth / 2 + btn.offsetWidth / 2;
        pan.scrollTop = btn.offsetTop - pan.clientHeight / 2 + btn.offsetHeight / 2;
      }
    });
  };

  const selectElement = (z: number, record = true) => {
    setSelectedZ(z);
    if (record) {
      setRecent((prev) => {
        const next = [z, ...prev.filter((x) => x !== z)].slice(0, 5);
        saveRecentElements(userCode, next);
        return next;
      });
    }
    if (zoom) centerOnElement(z);
  };

  const handlePickSearch = (el: PeriodicElement) => {
    setQuery("");
    searchRef.current?.blur();
    selectElement(el.z, true);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (hits.length > 0) handlePickSearch(hits[0]);
  };

  const widthCols = prefs.short ? 10 : 18;
  const colHeaders = prefs.short
    ? ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "VIII", "VIII"]
    : Array.from({ length: 18 }, (_, i) => String(i + 1));

  const getCellPosition = (el: PeriodicElement): { row: number; col: number } => {
    if (!prefs.short) {
      if (el.fSeries === "lanthanide") return { row: 10, col: 3 + (el.fIndex ?? 0) };
      if (el.fSeries === "actinide") return { row: 11, col: 3 + (el.fIndex ?? 0) };
      return { row: el.period + 1, col: el.group18 };
    }
    // Short 8-group form
    if (el.fSeries === "lanthanide") {
      const idx = el.fIndex ?? 0;
      return { row: 13 + Math.floor(idx / 10), col: 1 + (idx % 10) };
    }
    if (el.fSeries === "actinide") {
      const idx = el.fIndex ?? 0;
      return { row: 15 + Math.floor(idx / 10), col: 1 + (idx % 10) };
    }
    const r = el.period;
    const g = el.group18;
    const row = r <= 3 ? r + 1 : 5 + 2 * (r - 4) + (g > 10 ? 1 : 0);
    const col = g > 10 ? g - 10 : g;
    return { row, col };
  };

  return (
    <div className="vt-table-wrap" data-testid="vt-periodic-table">
      <form className="vt-lookup" onSubmit={handleSearchSubmit}>
        <label className="vt-lookup-field">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            autoComplete="off"
            placeholder="Название, символ или №"
            aria-label="Найти элемент"
            data-testid="vt-el-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="vt-lookup-btn"
          aria-label="Настройки таблицы"
          data-testid="vt-el-settings-btn"
          onClick={() => setOptionsOpen(true)}
        >
          <Settings2 size={17} />
        </button>
      </form>

      {query.trim().length > 0 && (
        <div className="vt-el-results" data-testid="vt-el-results" role="listbox">
          {hits.length === 0 ? (
            <p className="vt-el-empty">Элемент не найден</p>
          ) : (
            hits.slice(0, 20).map((el) => (
              <button
                key={el.z}
                type="button"
                role="option"
                aria-selected={el.z === selectedZ}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handlePickSearch(el)}
              >
                <b>{el.symbol}</b>
                <span>
                  {el.nameRu} · №{el.z}
                </span>
                <em>{formatElementMass(el, prefs.round)}</em>
              </button>
            ))
          )}
        </div>
      )}

      <div className="vt-recent" aria-label="Недавние элементы">
        {recent.length === 0 ? (
          <span className="vt-recent-empty">Выбранные элементы появятся здесь</span>
        ) : (
          recent.slice(0, 5).map((z) => {
            const el = ELEMENT_BY_Z.get(z);
            if (!el) return null;
            return (
              <button key={z} type="button" onClick={() => selectElement(z, false)}>
                {el.symbol} <b>{formatElementMass(el, prefs.round)}</b>
              </button>
            );
          })
        )}
      </div>

      <div className="vt-formats">
        <button
          type="button"
          className={!prefs.short ? "is-chosen" : ""}
          data-testid="vt-table-18"
          onClick={() => updatePref("short", false)}
        >
          18 групп
        </button>
        <button
          type="button"
          className={prefs.short ? "is-chosen" : ""}
          data-testid="vt-table-8"
          onClick={() => updatePref("short", true)}
        >
          8 групп
        </button>
        <button
          type="button"
          className="vt-zoom-toggle"
          onClick={() => {
            setZoom((v) => !v);
            if (!zoom) centerOnElement(selectedZ);
          }}
        >
          {zoom ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          <span>{zoom ? "Обзор" : "Крупнее"}</span>
        </button>
      </div>

      <div
        ref={panRef}
        className={`vt-elPan ${zoom ? "is-zoom" : "is-fit"} ${prefs.short ? "is-short" : ""}`}
        data-vt-local=""
      >
        <div
          className="vt-elgrid"
          style={{
            gridTemplateColumns: `repeat(${widthCols}, minmax(${zoom ? 48 : 0}px, 1fr))`,
          }}
        >
          {colHeaders.map((label, i) => (
            <b key={`col-${i}`} className="vt-colhead" style={{ gridArea: `1 / ${i + 1}` }}>
              {label}
            </b>
          ))}

          {!prefs.short && (
            <>
              <span className="vt-f-ref" style={{ gridArea: "7 / 3" }} title="Лантаноиды (57–71)">
                57–71
              </span>
              <span className="vt-f-ref" style={{ gridArea: "8 / 3" }} title="Актиноиды (89–103)">
                89–103
              </span>
            </>
          )}

          {PERIODIC_ELEMENTS.map((el) => {
            const { row, col } = getCellPosition(el);
            const mStr = formatElementMass(el, prefs.round);
            const isChosen = el.z === selectedZ;
            const bg = prefs.color ? getElementCellColor(el) : "#f0f3f6";
            return (
              <button
                key={el.z}
                type="button"
                data-el-z={el.z}
                data-testid={`vt-el-${el.symbol}`}
                aria-label={`${el.nameRu}, номер ${el.z}, масса ${mStr}`}
                className={isChosen ? "is-chosen" : ""}
                style={{ gridArea: `${row} / ${col}`, background: bg }}
                onClick={() => selectElement(el.z, true)}
              >
                <small>{el.z}</small>
                <span>{el.symbol}</span>
                {zoom && prefs.weight && <small className="vt-el-mass">{mStr}</small>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="vt-elinfo" data-testid="vt-el-info">
        <b
          className="vt-elinfo-badge"
          style={{ background: prefs.color ? getElementCellColor(selectedEl) : "#f0f3f6" }}
        >
          {selectedEl.symbol}
        </b>
        <span className="vt-elinfo-meta">
          <strong>{selectedEl.nameRu}</strong>
          <span>
            № {selectedEl.z} · Период {selectedEl.period} ·{" "}
            {selectedEl.fSeries === "lanthanide"
              ? "Лантаноиды"
              : selectedEl.fSeries === "actinide"
              ? "Актиноиды"
              : prefs.short
              ? `Группа ${selectedEl.shortGroup}${selectedEl.shortSubgroup}`
              : `Группа ${selectedEl.group18}`}
          </span>
        </span>
        <div className="vt-elinfo-mass">
          <small>{prefs.round ? "Aᵣ ≈" : "Aᵣ"}</small>
          <strong>{selectedMass}</strong>
        </div>
      </div>

      <button
        type="button"
        className="vt-take-btn"
        data-testid="vt-el-insert-btn"
        disabled={selectedMass === "—"}
        onClick={() => onInsertMass(selectedMass)}
      >
        {selectedMass === "—" ? (
          "Нет стандартной атомной массы"
        ) : (
          <>
            <Calculator size={16} />
            <span>Вставить {selectedMass} в калькулятор</span>
            <ArrowRight size={15} />
          </>
        )}
      </button>

      <div className="vt-table-note">
        Источник: {PERIODIC_DATASET_META.source} (v{PERIODIC_DATASET_META.version}). Если в условии указана другая масса — берите из условия.
      </div>

      {optionsOpen && (
        <div className="vt-inline-dialog-backdrop" onClick={() => setOptionsOpen(false)}>
          <div className="vt-inline-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="vt-bar">
              <h2>Вид таблицы</h2>
              <button
                type="button"
                className="vt-round"
                aria-label="Закрыть"
                onClick={() => setOptionsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <label className="vt-pref-row">
              <span>Цвета ячеек</span>
              <input
                type="checkbox"
                checked={prefs.color}
                onChange={(e) => updatePref("color", e.target.checked)}
              />
            </label>
            <label className="vt-pref-row">
              <span>Массы при увеличении</span>
              <input
                type="checkbox"
                checked={prefs.weight}
                onChange={(e) => updatePref("weight", e.target.checked)}
              />
            </label>
            <label className="vt-pref-row">
              <span>Округлять массы (Cl = 35,5)</span>
              <input
                type="checkbox"
                checked={prefs.round}
                onChange={(e) => updatePref("round", e.target.checked)}
              />
            </label>
            <button type="button" className="vt-press vt-prime vt-full-btn" onClick={() => setOptionsOpen(false)}>
              Готово
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
