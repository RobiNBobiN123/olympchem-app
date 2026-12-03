import { useId, useMemo } from "react";
import { Molecule } from "openchemlib";
import { ChemRichText } from "./ChemRichText";

interface MoleculeSvgProps {
  smiles: string;
  name?: string;
  formula?: string;
  width?: number;
  height?: number;
  compact?: boolean;
}

export function MoleculeSvg({
  smiles,
  name,
  formula,
  width = 148,
  height = 104,
  compact = false,
}: MoleculeSvgProps) {
  const uid = useId().replace(/:/g, "");

  const svgMarkup = useMemo(() => {
    try {
      const mol = Molecule.fromSmiles(smiles.trim());
      if (mol.getAllAtoms() === 0) return null;
      return mol.toSVG(width, height, `mol_${uid}`, {
        autoCrop: true,
        autoCropMargin: 10,
        suppressChiralText: true,
        suppressCIPParity: true,
        suppressESR: true,
        noImplicitAtomLabelColors: false,
      });
    } catch {
      return null;
    }
  }, [smiles, width, height, uid]);

  if (!svgMarkup) return null;

  return (
    <div className={`molecule-card ${compact ? "is-compact" : ""}`}>
      <div
        className="molecule-svg-box"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
      {(name || formula) && (
        <div className="molecule-caption">
          {name && (
            <div className="molecule-name">
              <ChemRichText text={name} />
            </div>
          )}
          {formula && (
            <div className="molecule-formula">
              <ChemRichText text={formula} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
