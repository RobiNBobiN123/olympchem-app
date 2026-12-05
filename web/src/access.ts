import {
  AllowedGrade,
  AuthSession,
  GradeLevel,
  KeyAccessConfig,
  RealOlympiadKey,
  SubscriptionPresetId,
} from "./types";

export const ALL_TRACK_OPTIONS: { id: string; label: string; short: string }[] = [
  { id: "zero_munic", label: "0 → Муник", short: "0→МЭ" },
  { id: "vsosh_re", label: "ВсОШ РЭ (Муник → Рег)", short: "РЭ" },
  { id: "vsosh_ze", label: "ВсОШ ЗЭ (Рег → Закл)", short: "ЗЭ" },
  { id: "perechnevye_ze", label: "Всесиб и МОШ (БВИ)", short: "Всесиб/МОШ" },
];

export const ALL_GRADES: AllowedGrade[] = ["8", "9", "10", "11"];

export const FULL_ACCESS_CONFIG: KeyAccessConfig = {
  presetId: "zero_vseros",
  allowedTracks: ALL_TRACK_OPTIONS.map((t) => t.id),
  allowedGrades: [...ALL_GRADES],
  bankQuick: true,
  bankReal: true,
  bankRealAll: true,
  trapsAccess: true,
  expiresAt: null,
};

export const SUBSCRIPTION_PRESETS: Record<
  Exclude<SubscriptionPresetId, "custom">,
  { label: string; badge: string; config: KeyAccessConfig }
> = {
  zero_munic: {
    label: "0 → Муник",
    badge: "0→МЭ",
    config: {
      presetId: "zero_munic",
      allowedTracks: ["zero_munic"],
      allowedGrades: ["8", "9", "10", "11"],
      bankQuick: true,
      bankReal: false,
      bankRealAll: false,
      trapsAccess: true,
      expiresAt: null,
    },
  },
  munic_re: {
    label: "Муник → Рег",
    badge: "М→РЭ",
    config: {
      presetId: "munic_re",
      allowedTracks: ["vsosh_re"],
      allowedGrades: ["8", "9", "10", "11"],
      bankQuick: true,
      bankReal: true,
      bankRealAll: false,
      trapsAccess: true,
      expiresAt: null,
    },
  },
  re_ze: {
    label: "Рег → Закл",
    badge: "РЭ→ЗЭ",
    config: {
      presetId: "re_ze",
      allowedTracks: ["vsosh_ze", "perechnevye_ze"],
      allowedGrades: ["8", "9", "10", "11"],
      bankQuick: false,
      bankReal: true,
      bankRealAll: false,
      trapsAccess: true,
      expiresAt: null,
    },
  },
  munic_ze: {
    label: "Муник → Закл",
    badge: "М→ЗЭ",
    config: {
      presetId: "munic_ze",
      allowedTracks: ["vsosh_re", "vsosh_ze", "perechnevye_ze"],
      allowedGrades: ["8", "9", "10", "11"],
      bankQuick: true,
      bankReal: true,
      bankRealAll: false,
      trapsAccess: true,
      expiresAt: null,
    },
  },
  zero_vseros: {
    label: "0 → Всерос",
    badge: "0→Всерос",
    config: { ...FULL_ACCESS_CONFIG },
  },
};

export function clonePresetConfig(
  presetId: Exclude<SubscriptionPresetId, "custom">
): KeyAccessConfig {
  const base = SUBSCRIPTION_PRESETS[presetId].config;
  return {
    ...base,
    allowedTracks: [...base.allowedTracks],
    allowedGrades: [...base.allowedGrades],
  };
}

export function detectMatchingPreset(cfg: KeyAccessConfig): SubscriptionPresetId {
  const tracksSorted = [...cfg.allowedTracks].sort().join(",");
  const gradesSorted = [...cfg.allowedGrades].sort().join(",");
  for (const [id, entry] of Object.entries(SUBSCRIPTION_PRESETS)) {
    const p = entry.config;
    if (
      [...p.allowedTracks].sort().join(",") === tracksSorted &&
      [...p.allowedGrades].sort().join(",") === gradesSorted &&
      p.bankQuick === cfg.bankQuick &&
      p.bankReal === cfg.bankReal &&
      p.bankRealAll === cfg.bankRealAll &&
      p.trapsAccess === cfg.trapsAccess
    ) {
      return id as Exclude<SubscriptionPresetId, "custom">;
    }
  }
  return "custom";
}

export function isAccessExpired(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  return Number.isFinite(ts) && Date.now() > ts;
}

export function resolveSessionAccess(session: AuthSession | null): KeyAccessConfig {
  if (!session) return FULL_ACCESS_CONFIG;
  if (session.role === "root_admin" || session.role === "admin") {
    return FULL_ACCESS_CONFIG;
  }
  if (!session.access) {
    return FULL_ACCESS_CONFIG;
  }
  const tracks = Array.isArray(session.access.allowedTracks)
    ? session.access.allowedTracks.filter((t) =>
        ALL_TRACK_OPTIONS.some((opt) => opt.id === t)
      )
    : [];
  const grades = Array.isArray(session.access.allowedGrades)
    ? session.access.allowedGrades.filter((g): g is AllowedGrade =>
        ALL_GRADES.includes(g)
      )
    : [...ALL_GRADES];
  return {
    presetId: session.access.presetId ?? "custom",
    allowedTracks: tracks.length > 0 ? tracks : ["vsosh_re"],
    allowedGrades: grades.length > 0 ? grades : [...ALL_GRADES],
    bankQuick: Boolean(session.access.bankQuick),
    bankReal: Boolean(session.access.bankReal),
    bankRealAll: Boolean(session.access.bankRealAll),
    trapsAccess: session.access.trapsAccess !== false,
    expiresAt: session.access.expiresAt ?? null,
  };
}

export function isGradeAllowed(
  gradeLevel: GradeLevel | number | undefined,
  access: KeyAccessConfig
): boolean {
  if (access.allowedGrades.length >= ALL_GRADES.length) return true;
  if (gradeLevel === undefined || gradeLevel === null || gradeLevel === "all" || gradeLevel === 0) {
    return true;
  }
  const str = String(gradeLevel) as AllowedGrade;
  if (!ALL_GRADES.includes(str)) return true;
  return access.allowedGrades.includes(str);
}

export function isQuickProblemAllowed(
  pbTrackId: string | undefined,
  gradeLevel: GradeLevel | undefined,
  access: KeyAccessConfig
): boolean {
  if (!access.bankQuick) return false;
  if (!isGradeAllowed(gradeLevel, access)) return false;
  const tr = pbTrackId ?? "vsosh_re";
  if (access.allowedTracks.includes(tr)) return true;
  // Re/Ze buyers with bankQuick enabled can still train RЭ quick tasks
  if (
    tr === "vsosh_re" &&
    (access.allowedTracks.includes("vsosh_ze") || access.allowedTracks.includes("perechnevye_ze"))
  ) {
    return true;
  }
  if (tr === "vsosh_ze" && access.allowedTracks.includes("perechnevye_ze")) {
    return true;
  }
  return false;
}

export function isRealOlympiadAllowed(
  olympiadKey: RealOlympiadKey,
  access: KeyAccessConfig
): boolean {
  if (!access.bankReal) return false;
  if (access.bankRealAll) return true;
  if (olympiadKey === "vsosh_re") return access.allowedTracks.includes("vsosh_re");
  if (olympiadKey === "vsosh_ze") return access.allowedTracks.includes("vsosh_ze");
  if (olympiadKey === "vsesib_ze" || olympiadKey === "mosh_ze") {
    return access.allowedTracks.includes("perechnevye_ze");
  }
  return false;
}

export function formatAccessSummary(access?: KeyAccessConfig): string {
  if (!access) return "Полный доступ";
  const trackNames = access.allowedTracks
    .map((id) => ALL_TRACK_OPTIONS.find((t) => t.id === id)?.short ?? id)
    .join(", ");
  const gradesStr =
    access.allowedGrades.length >= ALL_GRADES.length
      ? "все кл."
      : `${access.allowedGrades.join(", ")} кл.`;
  const bankParts: string[] = [];
  if (access.bankQuick) bankParts.push("Быстрые");
  if (access.bankReal) bankParts.push(access.bankRealAll ? "Все 773" : "Реальные");
  if (access.trapsAccess) bankParts.push("Ловушки");
  return `${trackNames || "без треков"} · ${gradesStr} · ${bankParts.join("+") || "только курс"}`;
}
