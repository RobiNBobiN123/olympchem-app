import { ArrowDown } from "lucide-react";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";

interface SchemeParticipant {
  smiles?: string;
  label: string;
}

interface ReactionSchemeProps {
  reactants: SchemeParticipant[];
  arrowText?: string;
  conditions?: string;
  products: SchemeParticipant[];
}

export function ReactionScheme({
  reactants,
  arrowText,
  conditions,
  products,
}: ReactionSchemeProps) {
  return (
    <div className="reaction-scheme-wrap">
      <div className="reaction-scheme">
        <div className="scheme-side">
          {reactants.map((r, i) => (
            <div key={i} className="scheme-node">
              {r.smiles ? (
                <MoleculeSvg smiles={r.smiles} name={r.label} width={116} height={82} compact />
              ) : (
                <div className="scheme-text-pill">
                  <ChemRichText text={r.label} />
                </div>
              )}
              {i < reactants.length - 1 && <span className="scheme-plus">+</span>}
            </div>
          ))}
        </div>

        <div className="scheme-arrow-vert">
          <div className="scheme-vert-line" aria-hidden="true">
            <span className="scheme-vert-shaft" />
            <ArrowDown size={18} strokeWidth={2.75} />
          </div>
          {(arrowText || conditions) && (
            <div className="scheme-vert-labels">
              {arrowText && (
                <div className="scheme-cond-top">
                  <ChemRichText text={arrowText} />
                </div>
              )}
              {conditions && (
                <div className="scheme-cond-bot">
                  <ChemRichText text={conditions} />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="scheme-side">
          {products.map((p, i) => (
            <div key={i} className="scheme-node">
              {p.smiles ? (
                <MoleculeSvg smiles={p.smiles} name={p.label} width={132} height={90} compact />
              ) : (
                <div className="scheme-text-pill">
                  <ChemRichText text={p.label} />
                </div>
              )}
              {i < products.length - 1 && <span className="scheme-plus">+</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
