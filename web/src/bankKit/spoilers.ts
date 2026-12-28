import { BankProblem, RealProblemCatalogItem, SectionId } from "../types";
import {
  getGroupLabel,
  getOlympiadLabel,
  getSectionLabel,
  getTourLabel,
  getTrackShortLabel,
} from "../components/bankMeta";
import { getChainStages, getQuickKind, pluralizeStages } from "./catalogLogic";

export type TopicTone = "green" | "blue" | "orange" | "teal" | "purple" | "pink";

function sectionToTone(sec: SectionId): TopicTone {
  if (sec === "inorganic") return "green";
  if (sec === "physical") return "blue";
  if (sec === "organic") return "orange";
  if (sec === "analytical") return "teal";
  if (sec === "biochem_polymers") return "pink";
  return "purple";
}

function quickBadgeLabel(kind: string): { label: string; kind: "chain" | "multi" | "num" | "test" } {
  if (kind === "organic_chain") return { label: "2D-цепочка", kind: "chain" };
  if (kind === "inorganic_chain") return { label: "Цепочка Химэл", kind: "chain" };
  if (kind === "multi_part") return { label: "По пунктам", kind: "multi" };
  if (kind === "numeric" || kind === "short_text") return { label: "Расчёт", kind: "num" };
  return { label: "Тест", kind: "test" };
}

export interface ProjectedRealCard {
  olympiadLabel: string;
  metaParts: string[];
  title: string;
  summaryRu: string | null;
  sectionLabel: string | null;
  groupLabel: string | null;
  topicTone: TopicTone | null;
  difficulty: number;
  hasSolution: boolean;
  hasPdf: boolean;
  substances: string[];
  ariaLabel: string;
}

export function projectRealCard(
  rp: RealProblemCatalogItem,
  blindMode: boolean,
  done: boolean
): ProjectedRealCard {
  const olyLabel = getOlympiadLabel(rp.olympiadKey);
  const tourLabel = rp.tour !== "1" ? getTourLabel(rp.tour) : null;
  const metaParts = [
    String(rp.year),
    rp.grade > 0 ? `${rp.grade} кл.` : null,
    tourLabel,
  ].filter((x): x is string => Boolean(x));

  const hasPdf = rp.statementImageCount > 0;
  const neutralTitle = rp.problemNum ? `Задача №${rp.problemNum}` : "Задача";

  if (blindMode) {
    const ariaParts = [
      olyLabel,
      ...metaParts,
      neutralTitle,
      `сложность ${rp.difficulty} из 5`,
      rp.hasSolution ? "с разбором" : "только условие",
      hasPdf ? "PDF" : null,
      done ? "решена" : null,
    ].filter(Boolean);

    return {
      olympiadLabel: olyLabel,
      metaParts,
      title: neutralTitle,
      summaryRu: null,
      sectionLabel: null,
      groupLabel: null,
      topicTone: null,
      difficulty: rp.difficulty,
      hasSolution: rp.hasSolution,
      hasPdf,
      substances: [],
      ariaLabel: ariaParts.join(", "),
    };
  }

  const sectionLabel = getSectionLabel(rp.section);
  const groupLabel = getGroupLabel(rp.inorganicGroup);
  const ariaParts = [
    olyLabel,
    ...metaParts,
    rp.title,
    sectionLabel,
    groupLabel,
    `сложность ${rp.difficulty} из 5`,
    rp.hasSolution ? "с разбором" : "только условие",
    hasPdf ? "PDF" : null,
    done ? "решена" : null,
  ].filter(Boolean);

  return {
    olympiadLabel: olyLabel,
    metaParts,
    title: rp.title,
    summaryRu: rp.summaryRu || null,
    sectionLabel,
    groupLabel,
    topicTone: sectionToTone(rp.section),
    difficulty: rp.difficulty,
    hasSolution: rp.hasSolution,
    hasPdf,
    substances: rp.keySubstances.slice(0, 3),
    ariaLabel: ariaParts.join(", "),
  };
}

export interface ProjectedQuickCard {
  formatLabel: string;
  formatKind: "chain" | "multi" | "num" | "test";
  metaParts: string[];
  title: string;
  sectionLabel: string | null;
  groupLabel: string | null;
  topicTone: TopicTone | null;
  difficulty: number;
  tags: string[];
  ariaLabel: string;
}

export function projectQuickCard(
  pb: BankProblem,
  blindMode: boolean,
  done: boolean
): ProjectedQuickCard {
  const kind = getQuickKind(pb);
  const badge = quickBadgeLabel(kind);
  const trackLabel = kind === "organic_chain" ? getTrackShortLabel(pb.trackId) : null;
  const stages = getChainStages(pb);
  const stageLabel = stages > 0 ? pluralizeStages(stages) : null;
  const gradeLabel = pb.gradeLevel && pb.gradeLevel !== "all" ? `${pb.gradeLevel} кл.` : null;

  const metaParts = [trackLabel, stageLabel, gradeLabel].filter((x): x is string => Boolean(x));

  if (blindMode) {
    const ariaParts = [
      badge.label,
      ...metaParts,
      "Задание",
      `сложность ${pb.difficulty} из 5`,
      done ? "решена" : null,
    ].filter(Boolean);

    return {
      formatLabel: badge.label,
      formatKind: badge.kind,
      metaParts,
      title: "Задание",
      sectionLabel: null,
      groupLabel: null,
      topicTone: null,
      difficulty: pb.difficulty,
      tags: [],
      ariaLabel: ariaParts.join(", "),
    };
  }

  const sectionLabel = getSectionLabel(pb.section);
  const groupLabel = getGroupLabel(pb.inorganicGroup);
  const ariaParts = [
    badge.label,
    ...metaParts,
    pb.title,
    sectionLabel,
    groupLabel,
    `сложность ${pb.difficulty} из 5`,
    done ? "решена" : null,
  ].filter(Boolean);

  return {
    formatLabel: badge.label,
    formatKind: badge.kind,
    metaParts,
    title: pb.title,
    sectionLabel,
    groupLabel,
    topicTone: sectionToTone(pb.section),
    difficulty: pb.difficulty,
    tags: (pb.tags ?? []).slice(0, 3),
    ariaLabel: ariaParts.join(", "),
  };
}
