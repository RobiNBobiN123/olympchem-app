import { useEffect, useId, useMemo, useState } from "react";
import { Maximize2 } from "lucide-react";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { getCachedOpenChemLib, loadOpenChemLib } from "../utils/openChemLibLoader";
import { ChemRichText } from "./ChemRichText";

interface MoleculeSvgProps {
  smiles: string;
  name?: string;
  formula?: string;
  width?: number;
  height?: number;
  compact?: boolean;
  disableZoom?: boolean;
}

export function MoleculeSvg({
  smiles,
  name,
  formula,
  width = 148,
  height = 104,
  compact = false,
  disableZoom = false,
}: MoleculeSvgProps) {
  const { taskUiV4, openMoleculeZoom } = useTaskUi();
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

  const card = (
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

  if (taskUiV4 && !disableZoom) {
    return (
      <div className="vt-mol-wrap">
        {card}
        <button
          type="button"
          className="vt-mol-zoom-btn"
          aria-label={`Увеличить структуру${name ? `: ${name}` : ""}`}
          data-testid="vt-mol-zoom-btn"
          onClick={() => openMoleculeZoom({ smiles, name, formula })}
        >
          <Maximize2 size={14} />
        </button>
      </div>
    );
  }

  return card;
}
