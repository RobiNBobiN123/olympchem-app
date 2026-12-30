import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sanitizeHttpsUrl } from "./ics.mjs";

export const CALENDAR_NAMESPACE = "valent.chem";
export const DEFAULT_SCHOOL_ID = "valent_default";
export const DEFAULT_TIMEZONE = (process.env.DEFAULT_SCHOOL_TZ || "Asia/Yekaterinburg").trim();
export const ALL_GRADES_STR = ["8", "9", "10", "11"];
export const ALL_TRACKS_LIST = ["zero_munic", "vsosh_re", "vsosh_ze"];
export const VALID_STATUSES = new Set(["archive", "listed", "verified", "tentative"]);
export const VALID_KINDS = new Set([
  "registration",
  "opening",
  "stage",
  "deadline",
  "venue",
  "review",
  "results",
]);

const EDITORIAL_SENTENCE_RE =
  /(проверить\s+до\s+публикац|в\s+таблице\s+указано|исправлен\s+год|проверить\s+конкретн|расхождени|уточнить\s+у\s+организатора|срок\s+регистрации\s+по\s+таблице)/i;

const FINAL_STAGE_RE =
  /(финал|заключительн|теоретический\s+тур|практический\s+тур|весенний\s+тур|очный\s+тур)/i;

export function isValidIsoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidTz(tz) {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("ru-RU", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

export function getTodayDateStr(zone = "Europe/Moscow") {
  const safeZone = isValidTz(zone) ? zone : "UTC";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function dateDiffDays(a, b) {
  const ma = Date.parse(`${a}T00:00:00Z`);
  const mb = Date.parse(`${b}T00:00:00Z`);
  return Math.round((mb - ma) / 86400_000);
}

function mapKindToEventType(kind) {
  if (kind === "registration" || kind === "opening") return 0;
  if (kind === "stage") return 2;
  return 1; // deadline, venue, review, results
}

function sanitizeStudentNote(rawNote, kind, title, status) {
  const raw = String(rawNote || "").trim();
  const sentences = raw
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const clean = sentences.filter((s) => !EDITORIAL_SENTENCE_RE.test(s));
  let note = clean.join(" ").trim();
  if (kind === "stage" && FINAL_STAGE_RE.test(title) && !/допущен/i.test(note) && !/приглаш/i.test(note)) {
    note = note ? `Для допущенных участников. ${note}` : "Для допущенных участников.";
  }
  if (status === "listed" && !note) {
    note = "Дата по сводному расписанию. Сверь актуальный график на сайте организатора.";
  }
  if (status === "tentative" && !note) {
    note = "Предварительная дата. Возможны изменения.";
  }
  return note.slice(0, 1000);
}

function buildAdminNote(raw) {
  const parts = [];
  if (raw.note && String(raw.note).trim()) parts.push(String(raw.note).trim());
  if (raw.sheetCell) parts.push(`[Ячейка таблицы: ${raw.sheetCell}]`);
  if (raw.status === "listed") parts.push("[По сводному расписанию — проверить у организатора]");
  if (raw.status === "tentative") parts.push("[Предварительная дата — без рассылки]");
  return parts.join(" ").slice(0, 1400);
}

function normalizeOlympiadName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/«|»|"/g, "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function validateCalendarPackage(pkg) {
  const errors = [];
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) {
    return { ok: false, errors: ["Пакет календаря должен быть JSON-объектом"] };
  }
  if (!pkg.season || typeof pkg.season !== "string") {
    errors.push("Отсутствует поле season");
  }
  if (!pkg.asOf || !isValidIsoDate(pkg.asOf)) {
    errors.push("Некорректная дата среза asOf (ожидается YYYY-MM-DD)");
  }
  if (pkg.sheet && !sanitizeHttpsUrl(pkg.sheet)) {
    errors.push("Поле sheet должно быть корректной https:// ссылкой");
  }
  if (!Array.isArray(pkg.olympiads) || pkg.olympiads.length === 0) {
    errors.push("Список olympiads пуст");
  }
  if (!Array.isArray(pkg.events) || pkg.events.length === 0) {
    errors.push("Список events пуст");
  }
  if (errors.length > 0) return { ok: false, errors };

  const orgMap = new Map();
  for (const o of pkg.olympiads) {
    if (!o || typeof o.id !== "string" || !o.id.trim()) {
      errors.push("Олимпиада без валидного id");
      continue;
    }
    if (orgMap.has(o.id)) {
      errors.push(`Дубликат id олимпиады: ${o.id}`);
      continue;
    }
    if (typeof o.name !== "string" || !o.name.trim()) {
      errors.push(`Олимпиада ${o.id}: отсутствует name`);
    }
    if (!Array.isArray(o.grades) || o.grades.length === 0) {
      errors.push(`Олимпиада ${o.id}: пустой grades`);
    }
    if (o.website && !sanitizeHttpsUrl(o.website)) {
      errors.push(`Олимпиада ${o.id}: website должен быть https://`);
    }
    if (o.source && !sanitizeHttpsUrl(o.source)) {
      errors.push(`Олимпиада ${o.id}: source должен быть https://`);
    }
    orgMap.set(o.id, o);
  }

  const seenIds = new Set();
  for (const e of pkg.events) {
    if (!e || typeof e.id !== "string" || !e.id.trim()) {
      errors.push("Событие без валидного id");
      continue;
    }
    if (seenIds.has(e.id)) {
      errors.push(`Дубликат id события: ${e.id}`);
      continue;
    }
    seenIds.add(e.id);
    if (!orgMap.has(e.olympiad)) {
      errors.push(`Событие ${e.id}: неизвестная олимпиада ${e.olympiad}`);
      continue;
    }
    const org = orgMap.get(e.olympiad);
    if (!e.title || typeof e.title !== "string") {
      errors.push(`Событие ${e.id}: отсутствует title`);
    }
    if (!VALID_KINDS.has(e.kind)) {
      errors.push(`Событие ${e.id}: неизвестный kind "${e.kind}"`);
    }
    if (!isValidIsoDate(e.startDate) || !isValidIsoDate(e.endDateInclusive) || !isValidIsoDate(e.actionDate)) {
      errors.push(`Событие ${e.id}: некорректные даты`);
    } else if (!(e.startDate <= e.actionDate && e.actionDate <= e.endDateInclusive)) {
      errors.push(`Событие ${e.id}: нарушен порядок startDate <= actionDate <= endDateInclusive`);
    }
    if (!VALID_STATUSES.has(e.status)) {
      errors.push(`Событие ${e.id}: неизвестный status "${e.status}"`);
    }
    const safeUrl = sanitizeHttpsUrl(e.source);
    if (!safeUrl) {
      errors.push(`Событие ${e.id}: пустой или небезопасный source (нужен https://)`);
    }
    if (!Array.isArray(e.grades) || e.grades.some((g) => !org.grades.includes(g))) {
      errors.push(`Событие ${e.id}: некорректный список grades`);
    }
    if (e.clock !== null && e.clock !== undefined && e.clock !== "") {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.clock)) {
        errors.push(`Событие ${e.id}: некорректное время clock "${e.clock}"`);
      }
      if (!isValidTz(e.zone)) {
        errors.push(`Событие ${e.id}: отсутствует или некорректна зона zone "${e.zone}"`);
      }
    } else if (e.zone) {
      errors.push(`Событие ${e.id}: zone указана при пустом clock`);
    }
  }

  return { ok: errors.length === 0, errors, orgMap };
}

export function normalizeImportedEvent(raw, orgMap, asOf, todayStr, helpers) {
  const { startOfLocalDayUtc, localDateTimeToUtcMs } = helpers;
  const org = orgMap.get(raw.olympiad);
  const allDay = !raw.clock;
  const sourceTimezone = allDay ? DEFAULT_TIMEZONE : String(raw.zone).trim();
  const anchorDate = allDay
    ? raw.actionDate
    : raw.clockRole === "start"
      ? raw.startDate
      : raw.endDateInclusive;
  const timeStr = allDay ? "" : String(raw.clock).trim();
  const dueMs = allDay
    ? startOfLocalDayUtc(anchorDate, sourceTimezone)
    : localDateTimeToUtcMs(anchorDate, timeStr, sourceTimezone);

  const effectiveStatus =
    raw.endDateInclusive < todayStr || raw.status === "archive"
      ? "archive"
      : raw.status;

  const state = effectiveStatus === "archive" ? "archived" : "published";
  const notifyEligible = effectiveStatus === "verified";
  const needsAdminReview =
    effectiveStatus === "listed" ||
    effectiveStatus === "tentative" ||
    EDITORIAL_SENTENCE_RE.test(raw.note || "");
  const forAdmittedOnly = raw.kind === "stage" && FINAL_STAGE_RE.test(raw.title || "");
  const sourceUrl = sanitizeHttpsUrl(raw.source);
  const sourceKind = /\.pdf(\?|#|$)/i.test(sourceUrl) ? "pdf" : "web";
  const studentNote = sanitizeStudentNote(raw.note, raw.kind, raw.title, effectiveStatus);
  const adminNote = buildAdminNote(raw);

  // Pure imported payload snapshot for idempotent deep-equality comparison
  const importedSnapshot = {
    id: raw.id,
    olympiad: raw.olympiad,
    title: raw.title,
    kind: raw.kind,
    startDate: raw.startDate,
    endDateInclusive: raw.endDateInclusive,
    actionDate: raw.actionDate,
    action: raw.action || "Событие",
    clock: raw.clock || null,
    clockRole: raw.clockRole || null,
    zone: raw.zone || null,
    grades: [...raw.grades].sort((a, b) => a - b),
    status: raw.status,
    source: sourceUrl,
    sheetCell: raw.sheetCell || null,
    note: String(raw.note || "").trim(),
  };

  return {
    externalNamespace: CALENDAR_NAMESPACE,
    externalId: raw.id,
    olympiadId: org.id,
    olympiad: org.name,
    olympiadLevel: org.levelInSheet || "",
    olympiadWebsite: sanitizeHttpsUrl(org.website || ""),
    stage: raw.action || "Событие",
    kind: raw.kind,
    action: raw.action || "Событие",
    type: mapKindToEventType(raw.kind),
    title: raw.title.trim().slice(0, 140),
    note: studentNote,
    studentNote,
    adminNote,
    sourceUrl,
    sourceKind,
    sheetCell: raw.sheetCell || null,
    sourceStatus: effectiveStatus,
    declaredStatus: raw.status,
    notifyEligible,
    needsAdminReview,
    forAdmittedOnly,
    grades: [...raw.grades].sort((a, b) => a - b),
    startDate: raw.startDate,
    endDateInclusive: raw.endDateInclusive,
    actionDate: raw.actionDate,
    allDay,
    localDate: anchorDate,
    timeStr,
    clockRole: raw.clockRole || null,
    sourceTimezone,
    dueAtUtc: new Date(dueMs).toISOString(),
    durationMinutes: allDay ? 60 : 60,
    audience: {
      all: true,
      grades: [...ALL_GRADES_STR],
      tracks: [...ALL_TRACKS_LIST],
    },
    state,
    verifiedAt: effectiveStatus === "verified" ? `${asOf}T12:00:00Z` : null,
    verifiedBy: effectiveStatus === "verified" ? "Пакет расписания Valent" : "",
    asOf,
    importedSnapshot,
  };
}

export function buildScheduleMeta(pkg, todayStr) {
  const activeCountByOrg = new Map();
  const futureCountByOrg = new Map();
  for (const e of pkg.events || []) {
    const isArch = e.endDateInclusive < todayStr || e.status === "archive";
    if (!isArch) {
      futureCountByOrg.set(e.olympiad, (futureCountByOrg.get(e.olympiad) || 0) + 1);
    }
    activeCountByOrg.set(e.olympiad, (activeCountByOrg.get(e.olympiad) || 0) + 1);
  }
  const olympiads = (pkg.olympiads || []).map((o) => ({
    id: o.id,
    name: o.name,
    levelInSheet: o.levelInSheet || "",
    grades: Array.isArray(o.grades) ? [...o.grades] : [],
    website: sanitizeHttpsUrl(o.website || ""),
    source: sanitizeHttpsUrl(o.source || ""),
    row: Number(o.row || 0),
    watch: String(o.watch || "").trim(),
    totalEvents: activeCountByOrg.get(o.id) || 0,
    upcomingEvents: futureCountByOrg.get(o.id) || 0,
    awaitingDates: (futureCountByOrg.get(o.id) || 0) === 0 || o.id === "bibn",
  }));
  return {
    season: pkg.season || "2026/27",
    subject: pkg.subject || "Химия",
    asOf: pkg.asOf,
    sheet: sanitizeHttpsUrl(pkg.sheet || ""),
    sheetModifiedUTC: pkg.sheetModifiedUTC || null,
    olympiads,
  };
}

function isSameOlympiadName(a, b) {
  const na = normalizeOlympiadName(a);
  const nb = normalizeOlympiadName(b);
  if (!na || !nb) return false;
  // Strict distinction between Ломоносов, Ломоносов · Высокие технологии, and Турнир имени М. В. Ломоносова
  if (na === nb) return true;
  if (na.includes("турнир") !== nb.includes("турнир")) return false;
  if (na.includes("высок") !== nb.includes("высок")) return false;
  return false;
}

function findLegacyMatch(normEv, schoolEvents, schoolId) {
  const candidates = schoolEvents.filter((ev) => {
    if (ev.schoolId !== schoolId) return false;
    if (ev.externalId) return false;
    if (ev.scope !== "school") return false;
    // Match olympiad name strictly
    const orgMatch =
      isSameOlympiadName(ev.olympiad, normEv.olympiad) ||
      isSameOlympiadName((ev.title || "").split("·")[0], normEv.olympiad);
    if (!orgMatch) return false;
    // Match event type or kind/stage similarity
    const sameType = Number(ev.type) === Number(normEv.type);
    const stageA = normalizeOlympiadName(ev.stage || ev.title);
    const stageB = normalizeOlympiadName(normEv.stage || normEv.title);
    const stageHint =
      (stageA.includes("регистр") && stageB.includes("регистр")) ||
      (stageA.includes("финал") && stageB.includes("финал")) ||
      (stageA.includes("отбор") && stageB.includes("отбор")) ||
      (stageA.includes("заключ") && stageB.includes("заключ")) ||
      sameType;
    if (!stageHint) return false;
    // Date overlap or within ±7 days
    const evStart = ev.startDate || ev.localDate;
    const evEnd = ev.endDateInclusive || ev.localDate;
    if (!isValidIsoDate(evStart) || !isValidIsoDate(evEnd)) return false;
    const overlaps = evStart <= normEv.endDateInclusive && evEnd >= normEv.startDate;
    const nearAction = Math.abs(dateDiffDays(ev.localDate || evEnd, normEv.actionDate)) <= 7;
    return overlaps || nearAction;
  });

  if (candidates.length === 1) return { status: "unique", event: candidates[0] };
  if (candidates.length > 1) return { status: "ambiguous", candidates };
  return { status: "none" };
}

const COMPARABLE_MANUAL_FIELDS = [
  "title",
  "startDate",
  "endDateInclusive",
  "actionDate",
  "localDate",
  "timeStr",
  "allDay",
  "sourceTimezone",
  "sourceUrl",
  "note",
  "olympiad",
  "stage",
  "type",
];

function pickFields(obj, keys) {
  const out = {};
  for (const k of keys) {
    out[k] = obj[k] === undefined ? null : structuredClone(obj[k]);
  }
  return out;
}

export function planCalendarImport(calendarData, pkg, opts = {}) {
  const validation = validateCalendarPackage(pkg);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }
  const schoolId = opts.schoolId || DEFAULT_SCHOOL_ID;
  const todayStr = isValidIsoDate(opts.todayStr) ? opts.todayStr : getTodayDateStr("Europe/Moscow");
  const { helpers } = opts;

  const byExternalKey = new Map();
  for (const ev of calendarData.schoolEvents) {
    if (ev.schoolId === schoolId && ev.externalNamespace === CALENDAR_NAMESPACE && ev.externalId) {
      byExternalKey.set(ev.externalId, ev);
    }
  }

  const items = [];
  const summary = {
    total: pkg.events.length,
    insert: 0,
    link: 0,
    skip: 0,
    update: 0,
    conflict: 0,
    ambiguous: 0,
    archive: 0,
    verified: 0,
    listed: 0,
    tentative: 0,
    awaitingReview: 0,
  };

  for (const raw of pkg.events) {
    const norm = normalizeImportedEvent(raw, validation.orgMap, pkg.asOf, todayStr, helpers);
    if (norm.sourceStatus === "archive") summary.archive++;
    else if (norm.sourceStatus === "verified") summary.verified++;
    else if (norm.sourceStatus === "listed") summary.listed++;
    else if (norm.sourceStatus === "tentative") summary.tentative++;
    if (norm.needsAdminReview && norm.sourceStatus !== "archive") summary.awaitingReview++;

    const existing = byExternalKey.get(norm.externalId);
    if (existing) {
      const sameSnap = isDeepStrictEqual(existing.importedSnapshot, norm.importedSnapshot);
      const sameState =
        existing.sourceStatus === norm.sourceStatus &&
        existing.state === (norm.sourceStatus === "archive" ? "archived" : existing.state === "cancelled" ? "cancelled" : "published");
      if (sameSnap && sameState) {
        summary.skip++;
        items.push({ change: "skip", eventId: existing.id, externalId: norm.externalId, title: norm.title, mode: norm.sourceStatus, norm });
        continue;
      }

      const manualFields = Array.isArray(existing.manualEditedFields) ? existing.manualEditedFields : [];
      const changedKeys = [];
      for (const k of COMPARABLE_MANUAL_FIELDS) {
        if (existing.importedSnapshot && !isDeepStrictEqual(existing[k], norm[k])) {
          changedKeys.push(k);
        }
      }
      const conflictingKeys = changedKeys.filter((k) => manualFields.includes(k));
      if (conflictingKeys.length > 0) {
        summary.conflict++;
        items.push({
          change: "conflict",
          eventId: existing.id,
          externalId: norm.externalId,
          title: norm.title,
          mode: norm.sourceStatus,
          conflictingKeys,
          before: pickFields(existing, conflictingKeys),
          after: pickFields(norm, conflictingKeys),
          norm,
        });
      } else {
        summary.update++;
        items.push({
          change: "update",
          eventId: existing.id,
          externalId: norm.externalId,
          title: norm.title,
          mode: norm.sourceStatus,
          changedKeys,
          before: pickFields(existing, ["localDate", "timeStr", "startDate", "endDateInclusive", "state", "sourceStatus"]),
          after: pickFields(norm, ["localDate", "timeStr", "startDate", "endDateInclusive", "state", "sourceStatus"]),
          norm,
        });
      }
      continue;
    }

    const match = findLegacyMatch(norm, calendarData.schoolEvents, schoolId);
    if (match.status === "unique") {
      summary.link++;
      items.push({
        change: "link",
        eventId: match.event.id,
        externalId: norm.externalId,
        title: norm.title,
        mode: norm.sourceStatus,
        existingTitle: match.event.title,
        norm,
      });
    } else if (match.status === "ambiguous") {
      summary.ambiguous++;
      items.push({
        change: "ambiguous",
        externalId: norm.externalId,
        title: norm.title,
        mode: norm.sourceStatus,
        candidateIds: match.candidates.map((c) => c.id),
        norm,
      });
    } else {
      summary.insert++;
      items.push({
        change: "insert",
        externalId: norm.externalId,
        title: norm.title,
        mode: norm.sourceStatus,
        norm,
      });
    }
  }

  return {
    ok: true,
    season: pkg.season,
    asOf: pkg.asOf,
    todayStr,
    summary,
    scheduleMeta: buildScheduleMeta(pkg, todayStr),
    items: items.map(({ norm, ...rest }) => rest),
    _planned: items,
  };
}

export function applyCalendarImport(calendarData, pkg, opts = {}) {
  const plan = planCalendarImport(calendarData, pkg, opts);
  if (!plan.ok) return plan;

  const schoolId = opts.schoolId || DEFAULT_SCHOOL_ID;
  const actorLabel = opts.actor?.label || opts.actor?.code || "system:calendar_import";
  const nowIso = new Date(opts.nowMs ?? Date.now()).toISOString();
  const batchId = `imp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const migrationKey = opts.migrationKey || `${CALENDAR_NAMESPACE}:${pkg.season}:${pkg.asOf}`;

  // Pure dry-run exit
  if (opts.dryRun) {
    const { _planned, ...publicPlan } = plan;
    return { ok: true, dryRun: true, batchId: null, ...publicPlan };
  }

  // Write pre-change snapshot for rollback safety
  let snapshotPath = null;
  if (opts.dataStoreDir) {
    try {
      const snapDir = path.join(opts.dataStoreDir, "calendar_snapshots");
      fs.mkdirSync(snapDir, { recursive: true });
      snapshotPath = path.join(snapDir, `${batchId}.json`);
      fs.writeFileSync(snapshotPath, JSON.stringify({
        batchId,
        createdAt: nowIso,
        schoolEvents: calendarData.schoolEvents,
        scheduleMeta: calendarData.scheduleMeta || null,
        conflicts: calendarData.conflicts || [],
      }), "utf8");
    } catch {
      snapshotPath = null;
    }
  }

  if (!Array.isArray(calendarData.importLog)) calendarData.importLog = [];
  if (!Array.isArray(calendarData.conflicts)) calendarData.conflicts = [];

  const createdIds = [];
  const linkedPatches = [];
  const updatedPatches = [];
  const conflictIds = [];

  const byId = new Map(calendarData.schoolEvents.map((e) => [e.id, e]));

  for (const item of plan._planned) {
    const norm = item.norm;
    if (item.change === "skip" || item.change === "ambiguous") continue;

    if (item.change === "insert") {
      const id = `sch-${norm.externalId}`;
      const uniqueId = byId.has(id) ? `${id}-${crypto.randomBytes(2).toString("hex")}` : id;
      const ev = {
        id: uniqueId,
        scope: "school",
        schoolId,
        authorCode: opts.actor?.code || "system",
        authorName: actorLabel,
        ...norm,
        publishAt: norm.state === "published" ? nowIso : null,
        revision: 1,
        significantRevision: 1,
        importBatchId: batchId,
        suppressBatchNotify: true,
        manualEditedFields: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        revisions: [
          {
            revision: 1,
            at: nowIso,
            actor: actorLabel,
            action: "imported",
            summary: `Импортировано из пакета ${pkg.season} (${pkg.asOf}) [${norm.sourceStatus}]`,
          },
        ],
      };
      calendarData.schoolEvents.push(ev);
      byId.set(ev.id, ev);
      createdIds.push(ev.id);
      continue;
    }

    if (item.change === "link") {
      const ev = byId.get(item.eventId);
      if (!ev) continue;
      linkedPatches.push({
        eventId: ev.id,
        previous: {
          externalNamespace: ev.externalNamespace ?? null,
          externalId: ev.externalId ?? null,
          importedSnapshot: ev.importedSnapshot ? structuredClone(ev.importedSnapshot) : null,
          importBatchId: ev.importBatchId ?? null,
          olympiadId: ev.olympiadId ?? null,
          olympiadLevel: ev.olympiadLevel ?? null,
          olympiadWebsite: ev.olympiadWebsite ?? null,
          sourceStatus: ev.sourceStatus ?? null,
          sourceKind: ev.sourceKind ?? null,
          sheetCell: ev.sheetCell ?? null,
          forAdmittedOnly: ev.forAdmittedOnly ?? null,
          startDate: ev.startDate ?? null,
          endDateInclusive: ev.endDateInclusive ?? null,
          actionDate: ev.actionDate ?? null,
          grades: ev.grades ?? null,
          asOf: ev.asOf ?? null,
          notifyEligible: ev.notifyEligible ?? null,
          needsAdminReview: ev.needsAdminReview ?? null,
          adminNote: ev.adminNote ?? null,
        },
        appliedKeys: [
          "externalNamespace",
          "externalId",
          "importedSnapshot",
          "importBatchId",
          "olympiadId",
          "olympiadLevel",
          "olympiadWebsite",
          "sourceStatus",
          "sourceKind",
          "sheetCell",
          "forAdmittedOnly",
          "startDate",
          "endDateInclusive",
          "actionDate",
          "grades",
          "asOf",
          "notifyEligible",
          "needsAdminReview",
          "adminNote",
        ],
      });
      ev.externalNamespace = norm.externalNamespace;
      ev.externalId = norm.externalId;
      ev.importedSnapshot = norm.importedSnapshot;
      ev.importBatchId = batchId;
      ev.olympiadId = norm.olympiadId;
      ev.olympiadLevel = norm.olympiadLevel;
      ev.olympiadWebsite = norm.olympiadWebsite;
      ev.sourceStatus = norm.sourceStatus;
      ev.sourceKind = norm.sourceKind;
      ev.sheetCell = norm.sheetCell;
      ev.forAdmittedOnly = norm.forAdmittedOnly;
      ev.startDate = ev.startDate || norm.startDate;
      ev.endDateInclusive = ev.endDateInclusive || norm.endDateInclusive;
      ev.actionDate = ev.actionDate || norm.actionDate;
      ev.grades = ev.grades || norm.grades;
      ev.asOf = norm.asOf;
      ev.notifyEligible = norm.notifyEligible;
      ev.needsAdminReview = norm.needsAdminReview;
      ev.adminNote = ev.adminNote || norm.adminNote;
      ev.updatedAt = nowIso;
      ev.revisions = [
        ...(ev.revisions || []),
        {
          revision: ev.revision,
          at: nowIso,
          actor: actorLabel,
          action: "linked",
          summary: `Связано с пакетом ${norm.externalId} (исходный ID и отметки сохранены)`,
        },
      ];
      continue;
    }

    if (item.change === "conflict") {
      const ev = byId.get(item.eventId);
      if (!ev) continue;
      // Keep manual edits untouched; record pending conflict for admin review
      const existingConflict = calendarData.conflicts.find(
        (c) => c.eventId === ev.id && c.externalId === norm.externalId && c.status === "open"
      );
      const conflictObj = {
        id: existingConflict?.id || `cnf-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
        eventId: ev.id,
        externalId: norm.externalId,
        batchId,
        title: ev.title,
        status: "open",
        conflictingKeys: item.conflictingKeys,
        currentValues: item.before,
        incomingValues: item.after,
        incomingFull: norm,
        detectedAt: nowIso,
      };
      if (existingConflict) {
        Object.assign(existingConflict, conflictObj);
      } else {
        calendarData.conflicts.push(conflictObj);
      }
      conflictIds.push(conflictObj.id);
      continue;
    }

    if (item.change === "update") {
      const ev = byId.get(item.eventId);
      if (!ev) continue;
      const patchKeys = [
        "title", "olympiad", "olympiadId", "olympiadLevel", "olympiadWebsite",
        "stage", "kind", "action", "type", "note", "studentNote", "adminNote",
        "sourceUrl", "sourceKind", "sheetCell", "sourceStatus", "declaredStatus",
        "notifyEligible", "needsAdminReview", "forAdmittedOnly", "grades",
        "startDate", "endDateInclusive", "actionDate", "allDay", "localDate",
        "timeStr", "clockRole", "sourceTimezone", "dueAtUtc", "state",
        "verifiedAt", "verifiedBy", "asOf", "importedSnapshot", "revision",
        "significantRevision", "importBatchId",
      ];
      const prev = pickFields(ev, patchKeys);
      const dateChanged =
        ev.localDate !== norm.localDate ||
        ev.timeStr !== norm.timeStr ||
        ev.startDate !== norm.startDate ||
        ev.endDateInclusive !== norm.endDateInclusive ||
        ev.allDay !== norm.allDay ||
        ev.sourceTimezone !== norm.sourceTimezone;

      Object.assign(ev, {
        title: norm.title,
        olympiad: norm.olympiad,
        olympiadId: norm.olympiadId,
        olympiadLevel: norm.olympiadLevel,
        olympiadWebsite: norm.olympiadWebsite,
        stage: norm.stage,
        kind: norm.kind,
        action: norm.action,
        type: norm.type,
        note: norm.note,
        studentNote: norm.studentNote,
        adminNote: norm.adminNote,
        sourceUrl: norm.sourceUrl,
        sourceKind: norm.sourceKind,
        sheetCell: norm.sheetCell,
        sourceStatus: norm.sourceStatus,
        declaredStatus: norm.declaredStatus,
        notifyEligible: norm.notifyEligible,
        needsAdminReview: norm.needsAdminReview,
        forAdmittedOnly: norm.forAdmittedOnly,
        grades: norm.grades,
        startDate: norm.startDate,
        endDateInclusive: norm.endDateInclusive,
        actionDate: norm.actionDate,
        allDay: norm.allDay,
        localDate: norm.localDate,
        timeStr: norm.timeStr,
        clockRole: norm.clockRole,
        sourceTimezone: norm.sourceTimezone,
        dueAtUtc: norm.dueAtUtc,
        state: norm.state,
        verifiedAt: norm.verifiedAt,
        verifiedBy: norm.verifiedBy,
        asOf: norm.asOf,
        importedSnapshot: norm.importedSnapshot,
        importBatchId: batchId,
        suppressBatchNotify: true,
        revision: (ev.revision || 1) + 1,
        significantRevision: dateChanged ? (ev.significantRevision || 1) + 1 : (ev.significantRevision || 1),
        updatedAt: nowIso,
      });

      if (dateChanged) {
        // Preserve student marks with needsReconfirm flag + clear stale future queued deliveries
        for (const uCode of Object.keys(calendarData.marks || {})) {
          const m = calendarData.marks[uCode]?.[ev.id];
          if (m?.marked) {
            m.needsReconfirm = true;
            m.previousLocalDate = prev.localDate;
            m.previousTimeStr = prev.timeStr;
          }
        }
        calendarData.deliveries = (calendarData.deliveries || []).filter(
          (d) => !(d.eventId === ev.id && d.status === "queued")
        );
      }

      ev.revisions = [
        ...(ev.revisions || []),
        {
          revision: ev.revision,
          at: nowIso,
          actor: actorLabel,
          action: dateChanged ? "import_rescheduled" : "import_updated",
          summary: dateChanged
            ? `Обновление пакета: ${prev.localDate} ${prev.timeStr || ""} → ${norm.localDate} ${norm.timeStr || ""}`.trim()
            : `Обновление метаданных из пакета ${pkg.asOf}`,
        },
      ];
      updatedPatches.push({ eventId: ev.id, previous: prev, appliedKeys: patchKeys });
    }
  }

  const prevScheduleMeta = calendarData.scheduleMeta ? structuredClone(calendarData.scheduleMeta) : null;
  calendarData.scheduleMeta = plan.scheduleMeta;

  const batchEntry = {
    batchId,
    migrationKey,
    season: pkg.season,
    asOf: pkg.asOf,
    todayStr: plan.todayStr,
    at: nowIso,
    actor: actorLabel,
    snapshotPath,
    summary: plan.summary,
    createdIds,
    linkedPatches,
    updatedPatches,
    conflictIds,
    prevScheduleMeta,
    rolledBackAt: null,
  };
  calendarData.importLog.push(batchEntry);
  if (calendarData.importLog.length > 50) {
    calendarData.importLog = calendarData.importLog.slice(-50);
  }

  const { _planned, ...publicPlan } = plan;
  return {
    ok: true,
    dryRun: false,
    batchId,
    batch: {
      batchId: batchEntry.batchId,
      migrationKey: batchEntry.migrationKey,
      season: batchEntry.season,
      asOf: batchEntry.asOf,
      at: batchEntry.at,
      actor: batchEntry.actor,
      summary: batchEntry.summary,
      rolledBackAt: null,
    },
    ...publicPlan,
  };
}

export function rollbackCalendarBatch(calendarData, batchId, actorLabel = "admin") {
  const log = Array.isArray(calendarData.importLog) ? calendarData.importLog : [];
  const batch = log.find((b) => b.batchId === batchId);
  if (!batch) {
    return { ok: false, status: 404, error: `Пакет ${batchId} не найден` };
  }
  if (batch.rolledBackAt) {
    return { ok: false, status: 409, error: `Пакет ${batchId} уже был откатан` };
  }

  const nowIso = new Date().toISOString();
  let removed = 0;
  let restored = 0;
  let keptManual = 0;

  // 1. Remove newly created events from this batch ONLY if they have zero post-batch manual edits
  const createdSet = new Set(batch.createdIds || []);
  calendarData.schoolEvents = calendarData.schoolEvents.filter((ev) => {
    if (!createdSet.has(ev.id)) return true;
    const hasManual = Array.isArray(ev.manualEditedFields) && ev.manualEditedFields.length > 0;
    if (hasManual || ev.importBatchId !== batchId) {
      keptManual++;
      return true;
    }
    removed++;
    return false;
  });

  // 2. Restore untouched linked patches
  const byId = new Map(calendarData.schoolEvents.map((e) => [e.id, e]));
  for (const patch of batch.linkedPatches || []) {
    const ev = byId.get(patch.eventId);
    if (!ev) continue;
    const manualSet = new Set(Array.isArray(ev.manualEditedFields) ? ev.manualEditedFields : []);
    for (const [k, v] of Object.entries(patch.previous || {})) {
      if (manualSet.has(k)) {
        keptManual++;
        continue;
      }
      if (v === null) delete ev[k];
      else ev[k] = structuredClone(v);
    }
    ev.updatedAt = nowIso;
    ev.revisions = [
      ...(ev.revisions || []),
      { revision: ev.revision, at: nowIso, actor: actorLabel, action: "rollback_link", summary: `Откат привязки пакета ${batchId}` },
    ];
    restored++;
  }

  // 3. Restore untouched updated patches
  for (const patch of batch.updatedPatches || []) {
    const ev = byId.get(patch.eventId);
    if (!ev) continue;
    const manualSet = new Set(Array.isArray(ev.manualEditedFields) ? ev.manualEditedFields : []);
    let touchedAny = false;
    for (const [k, v] of Object.entries(patch.previous || {})) {
      if (manualSet.has(k)) {
        keptManual++;
        continue;
      }
      ev[k] = structuredClone(v);
      touchedAny = true;
    }
    if (touchedAny) {
      ev.updatedAt = nowIso;
      ev.revisions = [
        ...(ev.revisions || []),
        { revision: ev.revision, at: nowIso, actor: actorLabel, action: "rollback_update", summary: `Откат обновления пакета ${batchId}` },
      ];
      restored++;
    }
  }

  // 4. Close conflicts opened by this batch
  for (const c of calendarData.conflicts || []) {
    if (c.batchId === batchId && c.status === "open") {
      c.status = "rolled_back";
      c.resolvedAt = nowIso;
    }
  }

  // Restore previous scheduleMeta if this was the latest non-rolled-back batch
  if (batch.prevScheduleMeta !== undefined) {
    calendarData.scheduleMeta = batch.prevScheduleMeta ? structuredClone(batch.prevScheduleMeta) : null;
  }

  batch.rolledBackAt = nowIso;
  batch.rolledBackBy = actorLabel;
  return { ok: true, batchId, removed, restored, keptManual };
}

export async function checkGoogleSheetsChemistry(opts = {}) {
  const enabled = opts.enabled ?? process.env.VALENT_SHEETS_SYNC_ENABLED === "1";
  if (!enabled) {
    return {
      ok: false,
      disabled: true,
      error: "Проверка Google Sheets выключена (VALENT_SHEETS_SYNC_ENABLED=0). Работает автономный импорт JSON.",
    };
  }
  const sheetId = opts.sheetId || process.env.VALENT_SHEETS_ID || "1l_1J5hsVWJMV1kSME5SWiq6z5nzdlSznn-0ACvqsS-c";
  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv&gid=0`;
  try {
    const resp = await fetch(csvUrl, { signal: AbortSignal.timeout(10_000) });
    if (!resp.ok) {
      return { ok: false, error: `Google Sheets вернул HTTP ${resp.status}. Рабочий календарь не изменён.` };
    }
    const text = await resp.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      return { ok: false, error: "Лист «Химия» пуст или не содержит строк. Рабочий календарь не изменён." };
    }
    const header = lines[0].toLowerCase();
    if (!header.includes("олимпиад") && !header.includes("назван") && !header.includes("уровень")) {
      return { ok: false, error: "Изменилась структура столбцов листа «Химия». Рабочий календарь не изменён." };
    }
    return {
      ok: true,
      rowsCount: lines.length - 1,
      checkedAt: new Date().toISOString(),
      message: `Лист прочитан (${lines.length - 1} строк). Расхождения проверяются вручную без автоматической перезаписи.`,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Не удалось прочитать Google Sheets (${err instanceof Error ? err.message : "сеть"}). Рабочий календарь не изменён.`,
    };
  }
}
