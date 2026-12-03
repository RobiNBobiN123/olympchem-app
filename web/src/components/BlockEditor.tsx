import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Plus,
  Trash2,
} from "lucide-react";
import { Molecule } from "openchemlib";
import { MoleculeSpec, SchemeParticipant, TheoryBlock } from "../types";
import { ChemRichText, FormulaBlock } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";
import { ReactionScheme } from "./ReactionScheme";

interface BlockEditorProps {
  blocks: TheoryBlock[];
  onChange: (next: TheoryBlock[]) => void;
  title?: string;
}

const BLOCK_TYPE_LABELS: { type: TheoryBlock["type"]; label: string }[] = [
  { type: "paragraph", label: "Абзац" },
  { type: "formula", label: "Формула" },
  { type: "table", label: "Таблица" },
  { type: "callout", label: "Плашка" },
  { type: "molecules", label: "Молекулы 2D" },
  { type: "reaction_scheme", label: "Схема реакции" },
];

const SMILES_PRESETS: MoleculeSpec[] = [
  { name: "Бензол", formula: "$\\ce{C6H6}$", smiles: "c1ccccc1" },
  { name: "Циклогексан", formula: "$\\ce{C6H12}$", smiles: "C1CCCCC1" },
  { name: "Бута-1,3-диен", formula: "$\\ce{C4H6}$", smiles: "C=CC=C" },
  { name: "Циклопента-1,3-диен", formula: "$\\ce{C5H6}$", smiles: "C1=CC=CC1" },
  { name: "Фуран", formula: "$\\ce{C4H4O}$", smiles: "c1ccoc1" },
  { name: "Пиридин", formula: "$\\ce{C5H5N}$", smiles: "c1ccncc1" },
  { name: "Этанол", formula: "$\\ce{C2H5OH}$", smiles: "CCO" },
  { name: "Уксусная кислота", formula: "$\\ce{CH3COOH}$", smiles: "CC(=O)O" },
  { name: "Фенол", formula: "$\\ce{C6H5OH}$", smiles: "Oc1ccccc1" },
  { name: "Анилин", formula: "$\\ce{C6H5NH2}$", smiles: "Nc1ccccc1" },
];

function isValidSmiles(smiles: string): boolean {
  const s = smiles.trim();
  if (!s) return false;
  try {
    return Molecule.fromSmiles(s).getAllAtoms() > 0;
  } catch {
    return false;
  }
}

function createEmptyBlock(type: TheoryBlock["type"]): TheoryBlock {
  switch (type) {
    case "paragraph":
      return { type: "paragraph", text: "Новый абзац теории с формулой $\\ce{H2O}$." };
    case "formula":
      return { type: "formula", latex: "\\Delta_r G^\\circ = \\Delta_r H^\\circ - T\\Delta_r S^\\circ" };
    case "table":
      return {
        type: "table",
        headers: ["Вещество / параметр", "Значение"],
        rows: [
          ["$\\ce{H2O(ж)}$", "$-285.8$ кДж/моль"],
          ["$\\ce{CO2(г)}$", "$-393.5$ кДж/моль"],
        ],
      };
    case "callout":
      return {
        type: "callout",
        variant: "remember",
        title: "Важно запомнить",
        text: "Ключевое правило для решения задач этапа.",
      };
    case "molecules":
      return {
        type: "molecules",
        items: [{ name: "Бензол", formula: "$\\ce{C6H6}$", smiles: "c1ccccc1" }],
      };
    case "reaction_scheme":
      return {
        type: "reaction_scheme",
        reactants: [
          { label: "Бута-1,3-диен", smiles: "C=CC=C" },
          { label: "Этилен", smiles: "C=C" },
        ],
        arrowText: "Дильса–Альдера",
        conditions: "t, без кат.",
        products: [{ label: "Циклогексен", smiles: "C1=CCCCC1" }],
      };
  }
}

export function BlockEditor({ blocks, onChange, title = "Блоки контента" }: BlockEditorProps) {
  const [insertSlot, setInsertSlot] = useState<number | null>(null);

  const updateBlock = (idx: number, nextBlock: TheoryBlock) => {
    const next = [...blocks];
    next[idx] = nextBlock;
    onChange(next);
  };

  const insertBlockAt = (idx: number, type: TheoryBlock["type"]) => {
    const next = [...blocks];
    next.splice(idx, 0, createEmptyBlock(type));
    onChange(next);
    setInsertSlot(null);
  };

  const moveBlock = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };

  const duplicateBlock = (idx: number) => {
    const clone = JSON.parse(JSON.stringify(blocks[idx])) as TheoryBlock;
    const next = [...blocks];
    next.splice(idx + 1, 0, clone);
    onChange(next);
  };

  const removeBlock = (idx: number) => {
    onChange(blocks.filter((_, i) => i !== idx));
  };

  const blockTitle = (type: TheoryBlock["type"]) =>
    BLOCK_TYPE_LABELS.find((b) => b.type === type)?.label ?? type;

  return (
    <div className="block-editor-list">
      <div className="editor-section-head">
        <span className="editor-section-title">{title} ({blocks.length})</span>
      </div>

      {blocks.length === 0 && (
        <div className="editor-empty">Пока нет блоков. Добавь блок кнопками ниже.</div>
      )}

      {blocks.map((block, idx) => (
        <div key={idx} className="block-item-wrap">
          <div className="insert-inline-wrap">
            <button
              type="button"
              className="insert-inline-btn"
              onClick={() => setInsertSlot(insertSlot === idx ? null : idx)}
            >
              <Plus size={13} />
              <span>Вставить блок перед #{idx + 1}</span>
            </button>
            {insertSlot === idx && (
              <div className="insert-picker-row">
                {BLOCK_TYPE_LABELS.map((bt) => (
                  <button
                    key={bt.type}
                    type="button"
                    className="mini-chip-btn"
                    onClick={() => insertBlockAt(idx, bt.type)}
                  >
                    + {bt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="block-card">
            <div className="block-card-head">
              <span className="block-type-badge">
                #{idx + 1} · {blockTitle(block.type)}
              </span>
              <div className="block-card-actions">
                <button
                  type="button"
                  className="icon-sq-btn"
                  disabled={idx === 0}
                  onClick={() => moveBlock(idx, -1)}
                  title="Выше"
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="icon-sq-btn"
                  disabled={idx === blocks.length - 1}
                  onClick={() => moveBlock(idx, 1)}
                  title="Ниже"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="icon-sq-btn"
                  onClick={() => duplicateBlock(idx)}
                  title="Дублировать блок"
                >
                  <Copy size={14} />
                </button>
                <button
                  type="button"
                  className="icon-sq-btn is-danger"
                  onClick={() => removeBlock(idx)}
                  title="Удалить блок"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {block.type === "paragraph" && (
              <div className="block-fields">
                <textarea
                  rows={3}
                  className="ed-textarea"
                  value={block.text ?? ""}
                  placeholder="Текст с $\ce{...}$ и **выделением**"
                  onChange={(e) => updateBlock(idx, { ...block, text: e.target.value })}
                />
                {block.text && (
                  <div className="ed-preview-box">
                    <ChemRichText text={block.text} />
                  </div>
                )}
              </div>
            )}

            {block.type === "formula" && (
              <div className="block-fields">
                <textarea
                  rows={2}
                  className="ed-textarea is-mono"
                  value={block.latex ?? ""}
                  placeholder="LaTeX / \ce{...} без обрамляющих $$"
                  onChange={(e) => updateBlock(idx, { ...block, latex: e.target.value })}
                />
                {block.latex && (
                  <div className="ed-preview-box">
                    <FormulaBlock latex={block.latex} />
                  </div>
                )}
              </div>
            )}

            {block.type === "callout" && (
              <div className="block-fields">
                <div className="ed-row-2">
                  <label className="ed-field">
                    <span>Тип плашки</span>
                    <select
                      className="ed-select"
                      value={block.variant || "remember"}
                      onChange={(e) =>
                        updateBlock(idx, {
                          ...block,
                          variant: e.target.value as "remember" | "algorithm" | "trap",
                        })
                      }
                    >
                      <option value="remember">Важно запомнить</option>
                      <option value="algorithm">Алгоритм решения</option>
                      <option value="trap">Ловушка ЦПМК</option>
                    </select>
                  </label>
                  <label className="ed-field">
                    <span>Заголовок</span>
                    <input
                      type="text"
                      className="ed-input"
                      value={block.title ?? ""}
                      onChange={(e) => updateBlock(idx, { ...block, title: e.target.value })}
                    />
                  </label>
                </div>
                <textarea
                  rows={3}
                  className="ed-textarea"
                  value={block.text ?? ""}
                  onChange={(e) => updateBlock(idx, { ...block, text: e.target.value })}
                />
              </div>
            )}

            {block.type === "table" && (
              <div className="block-fields">
                <div className="ed-table-actions">
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() => {
                      const headers = [...(block.headers ?? []), `Столбец ${(block.headers?.length ?? 0) + 1}`];
                      const rows = (block.rows ?? []).map((r) => [...r, ""]);
                      updateBlock(idx, { ...block, headers, rows });
                    }}
                  >
                    + Столбец
                  </button>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    disabled={(block.headers?.length ?? 0) <= 1}
                    onClick={() => {
                      const headers = (block.headers ?? []).slice(0, -1);
                      const rows = (block.rows ?? []).map((r) => r.slice(0, -1));
                      updateBlock(idx, { ...block, headers, rows });
                    }}
                  >
                    - Столбец
                  </button>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() => {
                      const cols = Math.max(1, block.headers?.length ?? 2);
                      const rows = [...(block.rows ?? []), Array.from({ length: cols }, () => "")];
                      updateBlock(idx, { ...block, rows });
                    }}
                  >
                    + Строка
                  </button>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    disabled={(block.rows?.length ?? 0) <= 1}
                    onClick={() => {
                      const rows = (block.rows ?? []).slice(0, -1);
                      updateBlock(idx, { ...block, rows });
                    }}
                  >
                    - Строка
                  </button>
                </div>

                <div className="ed-table-scroll">
                  <table className="ed-grid-table">
                    <thead>
                      <tr>
                        {(block.headers ?? []).map((h, hIdx) => (
                          <th key={hIdx}>
                            <input
                              type="text"
                              className="ed-cell-input is-head"
                              value={h}
                              onChange={(e) => {
                                const headers = [...(block.headers ?? [])];
                                headers[hIdx] = e.target.value;
                                updateBlock(idx, { ...block, headers });
                              }}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(block.rows ?? []).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx}>
                              <input
                                type="text"
                                className="ed-cell-input"
                                value={cell}
                                onChange={(e) => {
                                  const rows = (block.rows ?? []).map((r) => [...r]);
                                  rows[rIdx][cIdx] = e.target.value;
                                  updateBlock(idx, { ...block, rows });
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {block.type === "molecules" && (
              <div className="block-fields">
                <div className="ed-table-actions">
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() => {
                      const items = [
                        ...(block.items ?? []),
                        { name: "Новое вещество", formula: "$\\ce{C2H6}$", smiles: "CC" },
                      ];
                      updateBlock(idx, { ...block, items });
                    }}
                  >
                    + Молекула
                  </button>
                  <select
                    className="ed-select is-compact"
                    value=""
                    onChange={(e) => {
                      const preset = SMILES_PRESETS.find((p) => p.name === e.target.value);
                      if (!preset) return;
                      updateBlock(idx, {
                        ...block,
                        items: [...(block.items ?? []), { ...preset }],
                      });
                    }}
                  >
                    <option value="">+ Готовый шаблон молекулы…</option>
                    {SMILES_PRESETS.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} ({p.smiles})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ed-molecules-list">
                  {(block.items ?? []).map((item, mIdx) => {
                    const valid = isValidSmiles(item.smiles);
                    return (
                      <div key={mIdx} className="ed-mol-row">
                        <div className="ed-mol-inputs">
                          <input
                            type="text"
                            className="ed-input"
                            placeholder="Название"
                            value={item.name}
                            onChange={(e) => {
                              const items = [...(block.items ?? [])];
                              items[mIdx] = { ...item, name: e.target.value };
                              updateBlock(idx, { ...block, items });
                            }}
                          />
                          <input
                            type="text"
                            className="ed-input is-mono"
                            placeholder="Формула, напр. $\ce{C6H6}$"
                            value={item.formula ?? ""}
                            onChange={(e) => {
                              const items = [...(block.items ?? [])];
                              items[mIdx] = { ...item, formula: e.target.value };
                              updateBlock(idx, { ...block, items });
                            }}
                          />
                          <div className="ed-smiles-row">
                            <input
                              type="text"
                              className={`ed-input is-mono ${!valid ? "is-invalid" : ""}`}
                              placeholder="SMILES, напр. c1ccccc1"
                              value={item.smiles}
                              onChange={(e) => {
                                const items = [...(block.items ?? [])];
                                items[mIdx] = { ...item, smiles: e.target.value };
                                updateBlock(idx, { ...block, items });
                              }}
                            />
                            <button
                              type="button"
                              className="icon-sq-btn is-danger"
                              onClick={() => {
                                const items = (block.items ?? []).filter((_, i) => i !== mIdx);
                                updateBlock(idx, { ...block, items });
                              }}
                              title="Удалить молекулу"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          {!valid && (
                            <span className="ed-warn-text">Некорректный SMILES для OpenChemLib</span>
                          )}
                        </div>

                        {valid && (
                          <div className="ed-mol-thumb">
                            <MoleculeSvg smiles={item.smiles} width={110} height={78} compact />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {block.type === "reaction_scheme" && (
              <div className="block-fields">
                <div className="ed-scheme-group">
                  <div className="ed-subhead">
                    <span>Исходные вещества (сверху)</span>
                    <button
                      type="button"
                      className="mini-chip-btn"
                      onClick={() => {
                        const reactants: SchemeParticipant[] = [
                          ...(block.reactants ?? []),
                          { label: "Реагент", smiles: "C=C" },
                        ];
                        updateBlock(idx, { ...block, reactants });
                      }}
                    >
                      + Реагент
                    </button>
                  </div>
                  {(block.reactants ?? []).map((r, rIdx) => (
                    <div key={rIdx} className="ed-participant-row">
                      <input
                        type="text"
                        className="ed-input"
                        placeholder="Подпись / формула"
                        value={r.label}
                        onChange={(e) => {
                          const reactants = [...(block.reactants ?? [])];
                          reactants[rIdx] = { ...r, label: e.target.value };
                          updateBlock(idx, { ...block, reactants });
                        }}
                      />
                      <input
                        type="text"
                        className="ed-input is-mono"
                        placeholder="SMILES (необяз.)"
                        value={r.smiles ?? ""}
                        onChange={(e) => {
                          const reactants = [...(block.reactants ?? [])];
                          reactants[rIdx] = { ...r, smiles: e.target.value || undefined };
                          updateBlock(idx, { ...block, reactants });
                        }}
                      />
                      <button
                        type="button"
                        className="icon-sq-btn is-danger"
                        disabled={(block.reactants?.length ?? 0) <= 1}
                        onClick={() => {
                          const reactants = (block.reactants ?? []).filter((_, i) => i !== rIdx);
                          updateBlock(idx, { ...block, reactants });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="ed-row-2">
                  <label className="ed-field">
                    <span>Надпись у стрелки</span>
                    <input
                      type="text"
                      className="ed-input"
                      placeholder="Название реакции / реагент"
                      value={block.arrowText ?? ""}
                      onChange={(e) => updateBlock(idx, { ...block, arrowText: e.target.value })}
                    />
                  </label>
                  <label className="ed-field">
                    <span>Условия (t, p, кат.)</span>
                    <input
                      type="text"
                      className="ed-input"
                      placeholder="150 °C, H2SO4"
                      value={block.conditions ?? ""}
                      onChange={(e) => updateBlock(idx, { ...block, conditions: e.target.value })}
                    />
                  </label>
                </div>

                <div className="ed-scheme-group">
                  <div className="ed-subhead">
                    <span>Продукты реакции (снизу)</span>
                    <button
                      type="button"
                      className="mini-chip-btn"
                      onClick={() => {
                        const products: SchemeParticipant[] = [
                          ...(block.products ?? []),
                          { label: "Продукт", smiles: "CCO" },
                        ];
                        updateBlock(idx, { ...block, products });
                      }}
                    >
                      + Продукт
                    </button>
                  </div>
                  {(block.products ?? []).map((p, pIdx) => (
                    <div key={pIdx} className="ed-participant-row">
                      <input
                        type="text"
                        className="ed-input"
                        placeholder="Подпись / формула"
                        value={p.label}
                        onChange={(e) => {
                          const products = [...(block.products ?? [])];
                          products[pIdx] = { ...p, label: e.target.value };
                          updateBlock(idx, { ...block, products });
                        }}
                      />
                      <input
                        type="text"
                        className="ed-input is-mono"
                        placeholder="SMILES (необяз.)"
                        value={p.smiles ?? ""}
                        onChange={(e) => {
                          const products = [...(block.products ?? [])];
                          products[pIdx] = { ...p, smiles: e.target.value || undefined };
                          updateBlock(idx, { ...block, products });
                        }}
                      />
                      <button
                        type="button"
                        className="icon-sq-btn is-danger"
                        disabled={(block.products?.length ?? 0) <= 1}
                        onClick={() => {
                          const products = (block.products ?? []).filter((_, i) => i !== pIdx);
                          updateBlock(idx, { ...block, products });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="ed-preview-box">
                  <ReactionScheme
                    reactants={block.reactants ?? []}
                    arrowText={block.arrowText}
                    conditions={block.conditions}
                    products={block.products ?? []}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      ))}

      <div className="add-block-bar">
        <span className="add-block-caption">+ Добавить блок в конец шага:</span>
        <div className="add-block-btns">
          {BLOCK_TYPE_LABELS.map((bt) => (
            <button
              key={bt.type}
              type="button"
              className="mini-chip-btn is-primary"
              onClick={() => insertBlockAt(blocks.length, bt.type)}
            >
              + {bt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
