import { AlertTriangle, BookMarked, Compass } from "lucide-react";
import { TheoryBlock } from "../types";
import { ChemRichText, FormulaBlock } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";
import { ReactionScheme } from "./ReactionScheme";

interface TheoryBlocksProps {
  blocks: TheoryBlock[];
}

export function TheoryBlocks({ blocks }: TheoryBlocksProps) {
  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="theory-blocks">
      {blocks.map((block, idx) => {
        if (block.type === "paragraph" && block.text) {
          return (
            <p key={idx} className="theory-p">
              <ChemRichText text={block.text} />
            </p>
          );
        }

        if (block.type === "formula" && block.latex) {
          return <FormulaBlock key={idx} latex={block.latex} />;
        }

        if (block.type === "table" && block.headers && block.rows) {
          return (
            <div key={idx} className="chem-table-wrap">
              <table className="chem-table">
                <thead>
                  <tr>
                    {block.headers.map((h, hIdx) => (
                      <th key={hIdx}>
                        <ChemRichText text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>
                          <ChemRichText text={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === "callout" && block.text) {
          const variant = block.variant || "remember";
          const defaultTitles = {
            remember: "Важно запомнить",
            algorithm: "Алгоритм решения",
            trap: "Ловушка ЦПМК",
          };
          return (
            <div key={idx} className={`sirius-callout is-${variant}`}>
              <div className="sirius-callout-head">
                {variant === "trap" && <AlertTriangle size={17} strokeWidth={2.5} />}
                {variant === "algorithm" && <Compass size={17} strokeWidth={2.5} />}
                {variant === "remember" && <BookMarked size={17} strokeWidth={2.5} />}
                <span>
                  <ChemRichText text={block.title || defaultTitles[variant]} />
                </span>
              </div>
              <div className="sirius-callout-body">
                <ChemRichText text={block.text} />
              </div>
            </div>
          );
        }

        if (block.type === "molecules" && block.items && block.items.length > 0) {
          return (
            <div key={idx} className="molecules-grid">
              {block.items.map((m, mIdx) => (
                <MoleculeSvg
                  key={mIdx}
                  smiles={m.smiles}
                  name={m.name}
                  formula={m.formula}
                />
              ))}
            </div>
          );
        }

        if (
          block.type === "reaction_scheme" &&
          block.reactants &&
          block.products
        ) {
          return (
            <ReactionScheme
              key={idx}
              reactants={block.reactants}
              arrowText={block.arrowText}
              conditions={block.conditions}
              products={block.products}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
