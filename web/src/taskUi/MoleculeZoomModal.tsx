import { useEffect, useId, useMemo, useState } from "react";
import { X } from "lucide-react";
import { ChemRichText } from "../components/ChemRichText";
import { getCachedOpenChemLib, loadOpenChemLib } from "../utils/openChemLibLoader";
import { useTaskUi } from "./TaskUiContext";

export function MoleculeZoomModal() {
  const { zoomMolecule, closeMoleculeZoom } = useTaskUi();
  const uid = useId().replace(/:/g, "");
  const [ocl, setOcl] = useState(() => getCachedOpenChemLib());

  useEffect(() => {
    if (!zoomMolecule || ocl) return;
    let alive = true;
    loadOpenChemLib()
      .then((mod) => {
        if (alive) setOcl(mod);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      alive = false;
    };
  }, [zoomMolecule, ocl]);

  const svgMarkup = useMemo(() => {
    if (!ocl || !zoomMolecule?.smiles.trim()) return null;
    try {
      const mol = ocl.Molecule.fromSmiles(zoomMolecule.smiles.trim());
      if (mol.getAllAtoms() === 0) return null;
      return mol.toSVG(520, 340, `zmol_${uid}`, {
        autoCrop: true,
        autoCropMargin: 16,
        suppressChiralText: true,
        suppressCIPParity: true,
        suppressESR: true,
        noImplicitAtomLabelColors: false,
      });
    } catch {
      return null;
    }
  }, [ocl, zoomMolecule, uid]);

  if (!zoomMolecule) return null;

  return (
    <div
      className="vt-zoom-backdrop"
      data-task-ui="v4"
      role="dialog"
      aria-modal="true"
      aria-label={zoomMolecule.name ? `Структура: ${zoomMolecule.name}` : "Увеличенная структура"}
      data-testid="vt-molecule-zoom"
      onClick={closeMoleculeZoom}
    >
      <div className="vt-zoom-card" onClick={(e) => e.stopPropagation()}>
        <div className="vt-zoom-head">
          <div className="vt-zoom-title">
            {zoomMolecule.name ? (
              <ChemRichText text={zoomMolecule.name} />
            ) : (
              "Структурная формула"
            )}
          </div>
          <button
            type="button"
            className="vt-round"
            aria-label="Закрыть увеличение"
            onClick={closeMoleculeZoom}
          >
            <X size={19} strokeWidth={2.5} />
          </button>
        </div>
        <div className="vt-zoom-stage">
          {svgMarkup ? (
            <div dangerouslySetInnerHTML={{ __html: svgMarkup }} />
          ) : (
            <div className="vt-zoom-loading">Загрузка структуры…</div>
          )}
        </div>
        {zoomMolecule.formula && (
          <div className="vt-zoom-formula">
            <ChemRichText text={zoomMolecule.formula} />
          </div>
        )}
      </div>
    </div>
  );
}
