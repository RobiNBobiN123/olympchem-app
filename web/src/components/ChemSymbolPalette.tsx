import { useState } from "react";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";

export interface SymbolItem {
  label: string;
  value: string;
  title?: string;
  cursorOffset?: number;
  mono?: boolean;
}

type PaletteTab = "chem" | "greek" | "phys" | "organic" | "text";

const TABS: { id: PaletteTab; label: string }[] = [
  { id: "chem", label: "Химия \\ce" },
  { id: "greek", label: "Греческие" },
  { id: "phys", label: "Физхимия / Мат" },
  { id: "organic", label: "Органика и SMILES" },
  { id: "text", label: "Текст и ед. изм." },
];

const PALETTE_ITEMS: Record<PaletteTab, SymbolItem[]> = {
  chem: [
    { label: "$\\ce{...}$", value: "$\\ce{}$", cursorOffset: -2, title: "Инлайн-формула mhchem", mono: true },
    { label: "\\ce{...}", value: "\\ce{}", cursorOffset: -1, title: "Внутри блока Формула", mono: true },
    { label: "->", value: " -> ", title: "Стрелка реакции в \\ce", mono: true },
    { label: "<=>", value: " <=> ", title: "Обратимая реакция в \\ce", mono: true },
    { label: "<->", value: " <-> ", title: "Резонанс в \\ce", mono: true },
    { label: "^ (газ)", value: "^", title: "Выделение газа в \\ce", mono: true },
    { label: "v (осадок)", value: "v", title: "Выпадение осадка в \\ce", mono: true },
    { label: "→", value: "→", title: "Стрелка вправо" },
    { label: "⇌", value: "⇌", title: "Равновесие" },
    { label: "⇄", value: "⇄", title: "Обратимость" },
    { label: "↔", value: "↔", title: "Резонанс" },
    { label: "↑", value: "↑", title: "Газ" },
    { label: "↓", value: "↓", title: "Осадок" },
    { label: "∆", value: "∆", title: "Нагревание" },
    { label: "·", value: "·", title: "Кристаллогидрат / точка" },
    { label: "•", value: "•", title: "Радикал" },
    { label: "^{2+}", value: "^{2+}", title: "Заряд +2 в \\ce", mono: true },
    { label: "^{3+}", value: "^{3+}", title: "Заряд +3 в \\ce", mono: true },
    { label: "^{-}", value: "^{-}", title: "Заряд -1 в \\ce", mono: true },
    { label: "^{2-}", value: "^{2-}", title: "Заряд -2 в \\ce", mono: true },
    { label: "→ t, кат.", value: "\\xrightarrow{t, \\text{кат.}}", title: "Стрелка с температурой и катализатором", mono: true },
    { label: "→ hν", value: "\\xrightarrow{h\\nu}", title: "Фотохимическая реакция", mono: true },
    { label: "→ H2SO4, t", value: "\\xrightarrow{\\ce{H2SO4}, t}", title: "Кислотный катализ при нагревании", mono: true },
    { label: "H2O", value: "$\\ce{H2O}$", title: "Вода" },
    { label: "H2SO4", value: "$\\ce{H2SO4}$", title: "Серная кислота" },
    { label: "KMnO4", value: "$\\ce{KMnO4}$", title: "Перманганат калия" },
    { label: "Cr2O7²⁻", value: "$\\ce{Cr2O7^{2-}}$", title: "Дихромат-ион" },
    { label: "[Cu(NH3)4]²⁺", value: "$\\ce{[Cu(NH3)4]^{2+}}$", title: "Тетраамминмедь(II)" },
    { label: "CH3COOH", value: "$\\ce{CH3COOH}$", title: "Уксусная кислота" },
  ],
  greek: [
    { label: "α", value: "α" },
    { label: "β", value: "β" },
    { label: "γ", value: "γ" },
    { label: "δ", value: "δ" },
    { label: "Δ", value: "Δ" },
    { label: "ε", value: "ε" },
    { label: "η", value: "η" },
    { label: "θ", value: "θ" },
    { label: "λ", value: "λ" },
    { label: "μ", value: "μ" },
    { label: "ν", value: "ν" },
    { label: "π", value: "π" },
    { label: "ρ", value: "ρ" },
    { label: "σ", value: "σ" },
    { label: "τ", value: "τ" },
    { label: "φ", value: "φ" },
    { label: "χ", value: "χ" },
    { label: "ψ", value: "ψ" },
    { label: "ω", value: "ω" },
    { label: "Ω", value: "Ω" },
    { label: "Σ", value: "Σ" },
    { label: "Π", value: "Π" },
    { label: "\\Delta", value: "\\Delta ", mono: true },
    { label: "\\alpha", value: "\\alpha ", mono: true },
    { label: "\\beta", value: "\\beta ", mono: true },
    { label: "\\gamma", value: "\\gamma ", mono: true },
    { label: "\\lambda", value: "\\lambda ", mono: true },
    { label: "\\nu", value: "\\nu ", mono: true },
    { label: "\\pi", value: "\\pi ", mono: true },
    { label: "\\sigma", value: "\\sigma ", mono: true },
    { label: "\\omega", value: "\\omega ", mono: true },
    { label: "\\Sigma", value: "\\Sigma ", mono: true },
  ],
  phys: [
    { label: "°", value: "°" },
    { label: "±", value: "±" },
    { label: "≈", value: "≈" },
    { label: "≠", value: "≠" },
    { label: "≤", value: "≤" },
    { label: "≥", value: "≥" },
    { label: "×", value: "×" },
    { label: "÷", value: "÷" },
    { label: "∞", value: "∞" },
    { label: "∝", value: "∝" },
    { label: "√", value: "√" },
    { label: "∫", value: "∫" },
    { label: "∂", value: "∂" },
    { label: "∑", value: "∑" },
    { label: "⁻¹", value: "⁻¹" },
    { label: "⁻²", value: "⁻²" },
    { label: "²", value: "²" },
    { label: "³", value: "³" },
    { label: "⁰", value: "⁰" },
    { label: "₁", value: "₁" },
    { label: "₂", value: "₂" },
    { label: "₃", value: "₃" },
    { label: "₄", value: "₄" },
    { label: "\\frac{a}{b}", value: "\\frac{}{}", cursorOffset: -3, mono: true },
    { label: "\\sqrt{}", value: "\\sqrt{}", cursorOffset: -1, mono: true },
    { label: "\\ln", value: "\\ln ", mono: true },
    { label: "\\lg", value: "\\lg ", mono: true },
    { label: "·10⁻ⁿ", value: "\\cdot 10^{-}", cursorOffset: -1, mono: true },
    { label: "° (LaTeX)", value: "^{\\circ}", mono: true },
    {
      label: "Закон Гесса",
      value: "\\Delta_r H^\\circ = \\sum \\nu_{\\text{прод}} \\Delta_f H^\\circ_{\\text{прод}} - \\sum \\nu_{\\text{исх}} \\Delta_f H^\\circ_{\\text{исх}}",
      title: "Готовое уравнение закона Гесса",
    },
    {
      label: "ΔG° = ΔH° - TΔS°",
      value: "\\Delta_r G^\\circ = \\Delta_r H^\\circ - T\\Delta_r S^\\circ = -RT\\ln K",
      title: "Уравнение Гиббса и изотерма Вант-Гоффа",
    },
    {
      label: "Нернст",
      value: "E = E^\\circ - \\frac{0.059}{n}\\lg Q",
      title: "Уравнение Нернста при 298 К",
    },
    {
      label: "Аррениус",
      value: "k = A\\,e^{-E_a / RT}",
      title: "Уравнение Аррениуса",
    },
    {
      label: "pV = nRT",
      value: "pV = nRT",
      title: "Уравнение Клапейрона–Менделеева",
    },
    {
      label: "pH = -lg[H+]",
      value: "\\mathrm{pH} = -\\lg[\\ce{H+}]",
      title: "Водородный показатель",
    },
    {
      label: "Ka (кислота)",
      value: "K_a = \\frac{[\\ce{H+}][\\ce{A-}]}{[\\ce{HA}]}",
      title: "Константа кислотности",
    },
  ],
  organic: [
    { label: "σ-связь", value: "σ-связь" },
    { label: "π-связь", value: "π-связь" },
    { label: "sp", value: "sp" },
    { label: "sp²", value: "sp²" },
    { label: "sp³", value: "sp³" },
    { label: "цис-", value: "цис-" },
    { label: "транс-", value: "транс-" },
    { label: "(E)-", value: "(E)-" },
    { label: "(Z)-", value: "(Z)-" },
    { label: "(R)-", value: "(R)-" },
    { label: "(S)-", value: "(S)-" },
    { label: "орто-", value: "орто-" },
    { label: "мета-", value: "мета-" },
    { label: "пара-", value: "пара-" },
    { label: "δ⁺", value: "δ⁺" },
    { label: "δ⁻", value: "δ⁻" },
    { label: "hν", value: "hν" },
    { label: "≡", value: "≡" },
    { label: "═", value: "═" },
    { label: "Бензол (SMILES)", value: "c1ccccc1", mono: true },
    { label: "Циклогексан", value: "C1CCCCC1", mono: true },
    { label: "Бутадиен-1,3", value: "C=CC=C", mono: true },
    { label: "Циклопентадиен", value: "C1=CC=CC1", mono: true },
    { label: "Фуран", value: "c1ccoc1", mono: true },
    { label: "Тиофен", value: "c1ccsc1", mono: true },
    { label: "Пиррол", value: "c1cc[nH]c1", mono: true },
    { label: "Пиридин", value: "c1ccncc1", mono: true },
    { label: "Нафталин", value: "c1ccc2ccccc2c1", mono: true },
    { label: "Анилин", value: "Nc1ccccc1", mono: true },
    { label: "Фенол", value: "Oc1ccccc1", mono: true },
    { label: "Уксусная к-та", value: "CC(=O)O", mono: true },
    { label: "Этанол", value: "CCO", mono: true },
    { label: "Ацетон", value: "CC(=O)C", mono: true },
    { label: "Этилен", value: "C=C", mono: true },
    { label: "Ацетилен", value: "C#C", mono: true },
    { label: "-COOH", value: "C(=O)O", mono: true },
    { label: "-CHO", value: "C=O", mono: true },
    { label: "-NO2", value: "[N+](=O)[O-]", mono: true },
    { label: "-CN", value: "C#N", mono: true },
    { label: "-SO3H", value: "S(=O)(=O)O", mono: true },
    { label: "[C@H]", value: "[C@H]", mono: true },
    { label: "[C@@H]", value: "[C@@H]", mono: true },
  ],
  text: [
    { label: "**жирный**", value: "****", cursorOffset: -2, title: "Выделение жирным" },
    { label: "*курсив*", value: "**", cursorOffset: -1, title: "Выделение курсивом" },
    { label: "°C", value: " °C" },
    { label: "кДж/моль", value: " кДж/моль" },
    { label: "Дж/(моль·К)", value: " Дж/(моль·К)" },
    { label: "моль/л", value: " моль/л" },
    { label: "г/моль", value: " г/моль" },
    { label: "атм", value: " атм" },
    { label: "кПа", value: " кПа" },
    { label: "—", value: " — " },
    { label: "«»", value: "«»", cursorOffset: -1 },
    { label: "№", value: "№" },
    { label: "★", value: "★" },
  ],
};

interface ChemSymbolPaletteProps {
  getActiveField: () => HTMLInputElement | HTMLTextAreaElement | null;
}

export function ChemSymbolPalette({ getActiveField }: ChemSymbolPaletteProps) {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<PaletteTab>("chem");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr === msg ? null : curr));
    }, 1800);
  };

  const handleInsert = (item: SymbolItem) => {
    const el = getActiveField();
    if (el && el.isConnected && !el.disabled && !el.readOnly) {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const nextVal = el.value.slice(0, start) + item.value + el.value.slice(end);

      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(el, nextVal);
      } else {
        el.value = nextVal;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));

      const cursorPos = Math.max(
        0,
        start + item.value.length + (item.cursorOffset ?? 0)
      );
      requestAnimationFrame(() => {
        try {
          el.focus();
          el.setSelectionRange(cursorPos, cursorPos);
        } catch {
          // input types without setSelectionRange
        }
      });
      flashStatus(`Вставлено: ${item.label}`);
      return;
    }

    // No field focused -> copy to clipboard
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(item.value).catch(() => undefined);
    }
    flashStatus(`Скопировано: ${item.label}`);
  };

  return (
    <div className="palette-dock" data-testid="chem-symbol-palette">
      <div className="palette-header">
        <button
          type="button"
          className="palette-toggle"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen((v) => !v)}
        >
          <Sparkles size={15} strokeWidth={2.5} />
          <span>Палитра химических символов и SMILES</span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {statusMsg && <span className="palette-toast">{statusMsg}</span>}
      </div>

      {open && (
        <div className="palette-body">
          <div className="palette-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`palette-tab ${tab === t.id ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="palette-grid">
            {PALETTE_ITEMS[tab].map((item, idx) => (
              <button
                key={`${tab}-${idx}`}
                type="button"
                className={`sym-chip ${item.mono ? "is-mono" : ""}`}
                title={item.title || item.value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleInsert(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="palette-hint">
            Кликни в любое текстовое поле и нажимай кнопки выше — вставка идёт прямо в курсор. Без активного поля символ копируется в буфер.
          </div>
        </div>
      )}
    </div>
  );
}
