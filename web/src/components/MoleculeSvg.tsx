import { useEffect, useId, useMemo, useState } from "react";
import { getCachedOpenChemLib, loadOpenChemLib } from "../utils/openChemLibLoader";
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
  const [ocl, setOcl] = useState(() => getCachedOpenChemLib());

  useEffect(() => {
    if (ocl || !smiles.trim()) return;
    let cancelled = false;
    loadOpenChemLib()
      .then((mod) => {
        if (!cancelled) setOcl(mod);
      })
      .catch(() => {
        // ignore transient network errors
      });
    return () => {
      cancelled = true;
    };
  }, [ocl, smiles]);

  const svgMarkup = useMemo(() => {
    if (!ocl) return null;
    try {
      const mol = ocl.Molecule.fromSmiles(smiles.trim());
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
  }, [ocl, smiles, width, height, uid]);

  if (!smiles.trim()) return null;

  if (!ocl) {
    return (
      <div className={`molecule-card ${compact ? "is-compact" : ""}`}>
        <div
          className="molecule-svg-box"
          style={{ width: "100%", maxWidth: width, minHeight: height }}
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
