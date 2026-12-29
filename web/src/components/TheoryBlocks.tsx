import { AlertTriangle, BookMarked, Compass } from "lucide-react";
import { TheoryBlock } from "../types";
import { ChemRichText, FormulaBlock } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";
import {
  AdaptiveChemTable,
  HeroFormulaBlock,
  parseExampleParagraph,
  parseVariableParagraph,
  PhysicalExampleCard,
  SecondaryFormulaBlock,
  VariableCardsGrid,
} from "./PhysicalTheoryWidgets";
import { ReactionScheme } from "./ReactionScheme";

interface TheoryBlocksProps {
  blocks: TheoryBlock[];
  variant?: "default" | "physical";
  stepKey?: string;
}

export function TheoryBlocks({
  blocks,
  variant = "default",
  stepKey = "theory",
}: TheoryBlocksProps) {
  if (!blocks || blocks.length === 0) return null;

  const isPhysical = variant === "physical";
  let seenFirstFormula = false;

  return (
    <div className={`theory-blocks ${isPhysical ? "is-physical" : ""}`}>
      {blocks.map((block, idx) => {
        const blockKey = `${stepKey}-${idx}`;

        if (block.type === "paragraph" && block.text) {
          if (isPhysical) {
            const example = parseExampleParagraph(block.text);
            if (example) {
              return <PhysicalExampleCard key={blockKey} parsed={example} />;
            }
            const varParsed = parseVariableParagraph(block.text);
            if (varParsed) {
              return <VariableCardsGrid key={blockKey} parsed={varParsed} />;
            }
          }
          return (
            <p key={blockKey} className="theory-p">
              <ChemRichText text={block.text} promoteFractions={isPhysical} />
            </p>
          );
        }

        if (block.type === "formula" && block.latex) {
          if (isPhysical) {
            if (!seenFirstFormula) {
              seenFirstFormula = true;
              return <HeroFormulaBlock key={blockKey} latex={block.latex} title={block.title} />;
            }
            return <SecondaryFormulaBlock key={blockKey} latex={block.latex} title={block.title} />;
          }
          return (
            <div key={blockKey} data-vt-local="">
              <FormulaBlock latex={block.latex} />
            </div>
          );
        }

        if (block.type === "table" && block.headers && block.rows) {
          if (isPhysical) {
            return (
              <AdaptiveChemTable
                key={blockKey}
                headers={block.headers}
                rows={block.rows}
                title={block.title}
              />
            );
          }
          return (
            <div key={blockKey} className="chem-table-wrap" data-vt-local="">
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
          const cVariant = block.variant || "remember";
          const defaultTitles = {
            remember: "Важно запомнить",
            algorithm: "Алгоритм решения",
            trap: "Ловушка ЦПМК",
          };
          return (
            <div key={blockKey} className={`sirius-callout is-${cVariant}`}>
              <div className="sirius-callout-head">
                {cVariant === "trap" && <AlertTriangle size={17} strokeWidth={2.5} />}
                {cVariant === "algorithm" && <Compass size={17} strokeWidth={2.5} />}
                {cVariant === "remember" && <BookMarked size={17} strokeWidth={2.5} />}
                <span>
                  <ChemRichText text={block.title || defaultTitles[cVariant]} />
                </span>
              </div>
              <div className="sirius-callout-body">
                <ChemRichText text={block.text} promoteFractions={isPhysical} />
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
