import { InorganicGroup, RealOlympiadKey, SectionId } from "../types";

export const INORGANIC_GROUPS: { id: InorganicGroup | "all"; label: string }[] = [
  { id: "all", label: "Все группы" },
  { id: "s_elements", label: "s-элементы (IA–IIA)" },
  { id: "p_group_3_4", label: "p III–IV (B, Al, C, Si, Sn, Pb)" },
  { id: "pnictogens", label: "Пниктогены (N, P, As, Sb, Bi)" },
  { id: "chalcogens", label: "Халькогены (O, S, Se, Te)" },
  { id: "halogens", label: "Галогены (F, Cl, Br, I)" },
  { id: "d_3d_metals", label: "3d-металлы (Ti–Zn)" },
  { id: "d_heavy_metals", label: "Тяжёлые d (Ag, Au, Hg, Pt, W)" },
  { id: "complexes_solid", label: "Комплексы и решётки" },
];

export type QuickSectionFilter = SectionId | "all" | "organic_chains";
export type ChainLevelFilter = "all" | "zero_munic" | "vsosh_re" | "vsosh_ze";

export const SECTION_CHIPS_QUICK: { id: QuickSectionFilter; label: string }[] = [
  { id: "all", label: "Все разделы" },
  { id: "organic_chains", label: "Орг. цепочки" },
  { id: "inorganic", label: "Неорганика" },
  { id: "physical", label: "Физхимия" },
  { id: "organic", label: "Органика" },
  { id: "analytical", label: "Аналитика" },
  { id: "general", label: "Общая химия" },
];

export const CHAIN_LEVEL_CHIPS: { id: ChainLevelFilter; label: string }[] = [
  { id: "all", label: "Все уровни" },
  { id: "zero_munic", label: "0 → МЭ" },
  { id: "vsosh_re", label: "ВсОШ РЭ" },
  { id: "vsosh_ze", label: "ВсОШ ЗЭ" },
];

export function getTrackShortLabel(trackId?: string): string | null {
  if (trackId === "zero_munic") return "0→МЭ";
  if (trackId === "vsosh_re") return "ВсОШ РЭ";
  if (trackId === "vsosh_ze") return "ВсОШ ЗЭ";
  return null;
}

export const SECTION_CHIPS_REAL: { id: SectionId | "all"; label: string }[] = [
  { id: "all", label: "Все разделы" },
  { id: "inorganic", label: "Неорганика" },
  { id: "physical", label: "Физхимия" },
  { id: "organic", label: "Органика" },
  { id: "analytical", label: "Аналитика" },
  { id: "biochem_polymers", label: "Биохимия" },
  { id: "general", label: "Общая" },
];

export const OLYMPIAD_CHIPS: { id: RealOlympiadKey | "all"; label: string }[] = [
  { id: "all", label: "Все олимпиады" },
  { id: "vsosh_re", label: "ВсОШ РЭ" },
  { id: "vsosh_ze", label: "ВсОШ ЗЭ" },
  { id: "vsesib_ze", label: "Всесиб ЗЭ" },
  { id: "mosh_ze", label: "МОШ ЗЭ" },
];

export function getSectionLabel(sec: SectionId): string {
  return (
    SECTION_CHIPS_REAL.find((s) => s.id === sec)?.label ??
    SECTION_CHIPS_QUICK.find((s) => s.id === sec)?.label ??
    sec
  );
}

export function getGroupLabel(grp?: InorganicGroup): string | null {
  if (!grp) return null;
  return INORGANIC_GROUPS.find((g) => g.id === grp)?.label ?? null;
}

export function getOlympiadLabel(key: RealOlympiadKey): string {
  return OLYMPIAD_CHIPS.find((o) => o.id === key)?.label ?? key;
}

export function getTourLabel(tour: string): string {
  if (tour === "prac") return "Практур";
  if (tour === "2") return "Тур 2";
  return "Тур 1";
}
