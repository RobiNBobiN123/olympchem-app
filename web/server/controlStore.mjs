import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  applyCalendarImport as runApplyCalendarImport,
  CALENDAR_NAMESPACE,
  getTodayDateStr,
  planCalendarImport as runPlanCalendarImport,
  rollbackCalendarBatch as runRollbackCalendarBatch,
} from "./calendarImport.mjs";
import { sanitizeHttpsUrl } from "./ics.mjs";

export const DEFAULT_SCHOOL_ID = "valent_default";
export const DEFAULT_TIMEZONE = (process.env.DEFAULT_SCHOOL_TZ || "Asia/Yekaterinburg").trim();
export const ONLINE_TTL_MS = 90 * 1000; // 90 seconds per 02-MONITORING.md
export const IDLE_CAP_MS = 90 * 1000;
export const SCHEMA_VERSION = 1;

export const ALL_PERMISSIONS = [
  "viewMonitoring",
  "support",
  "publishCalendar",
  "manageOps",
  "manageAccess",
];

export const FULL_PERMISSIONS = {
  viewMonitoring: true,
  support: true,
  publishCalendar: true,
  manageOps: true,
  manageAccess: true,
};

export const AWARDS_SPEC = [
  { code: "H", name: "Водород", z: 1, rule: "Решить первую задачу", target: 1, available: true, tint: "#a4defb", edge: "#549bc6", txt: "#25456c" },
  { code: "He", name: "Гелий", z: 2, rule: "Пройти модуль без ошибок (с полной историей)", target: 1, available: true, tint: "#c9b5fa", edge: "#9276d4", txt: "#473687" },
  { code: "C", name: "Углерод", z: 6, rule: "Решить 20 задач по органике", target: 20, available: true, tint: "#91e0bd", edge: "#4ab891", txt: "#165945" },
  { code: "Na", name: "Натрий", z: 11, rule: "Заниматься 3 разных дня одной недели", target: 3, available: true, tint: "#ffbfa2", edge: "#ed8c68", txt: "#8b4326" },
  { code: "O", name: "Кислород", z: 8, rule: "Решить 10 задач без подсказок", target: 10, available: true, tint: "#a4defb", edge: "#549bc6", txt: "#25456c" },
  { code: "Cu", name: "Медь", z: 29, rule: "Решить 5 задач по электролизу", target: 5, available: true, tint: "#ffbfa2", edge: "#ed8c68", txt: "#8b4326" },
  { code: "N", name: "Азот", z: 7, rule: "Пройти первый пробный тур (скоро)", target: 1, available: false, tint: "#c9b5fa", edge: "#9276d4", txt: "#473687" },
  { code: "Fe", name: "Железо", z: 26, rule: "Повторить без подсказок 3 задачи", target: 3, available: true, tint: "#91e0bd", edge: "#4ab891", txt: "#165945" },
  { code: "Ag", name: "Серебро", z: 47, rule: "Решить 50 задач по аналитике", target: 50, available: true, tint: "#a4defb", edge: "#549bc6", txt: "#25456c" },
  { code: "Si", name: "Кремний", z: 14, rule: "Закрыть раздел неорганики (активный трек)", target: 1, available: true, tint: "#91e0bd", edge: "#4ab891", txt: "#165945" },
  { code: "Au", name: "Золото", z: 79, rule: "Решить 10 задач заключительного этапа", target: 10, available: true, tint: "#ffcf50", edge: "#d69324", txt: "#593700" },
  { code: "Pt", name: "Платина", z: 78, rule: "Решить 25 задач заключительного этапа", target: 25, available: true, tint: "#ffcf50", edge: "#d69324", txt: "#593700" },
];

export const VALID_EVENT_TYPES = new Set([0, 1, 2, 3]); // 0=Регистрация, 1=Сдать работу, 2=Очный тур, 3=Тренировка
export const ALL_GRADES = ["8", "9", "10", "11"];
export const ALL_TRACKS = ["zero_munic", "vsosh_re", "vsosh_ze"];

export function isValidTimezone(tz) {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("ru-RU", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

export function formatLocalDate(ms, zone = DEFAULT_TIMEZONE) {
  const safeZone = isValidTimezone(zone) ? zone : DEFAULT_TIMEZONE;
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date(ms));
}

export function formatLocalTime(ms, zone = DEFAULT_TIMEZONE) {
  const safeZone = isValidTimezone(zone) ? zone : DEFAULT_TIMEZONE;
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: safeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return fmt.format(new Date(ms));
}

export function startOfLocalDayUtc(dateStr, zone = DEFAULT_TIMEZONE) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return Date.now();
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const safeZone = isValidTimezone(zone) ? zone : DEFAULT_TIMEZONE;
  // Iterative offset resolution handles DST cleanly
  let guess = Date.UTC(y, mo - 1, d, 0, 0, 0);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  for (let i = 0; i < 3; i++) {
    const parts = {};
    for (const p of fmt.formatToParts(new Date(guess))) {
      parts[p.type] = Number(p.value);
    }
    const h = parts.hour === 24 ? 0 : parts.hour;
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, h, parts.minute, parts.second);
    const desiredUtc = Date.UTC(y, mo - 1, d, 0, 0, 0);
    const diff = desiredUtc - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function localDateTimeToUtcMs(dateStr, timeStr, zone = DEFAULT_TIMEZONE) {
  const dm = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return null;
  const y = Number(dm[1]);
  const mo = Number(dm[2]);
  const d = Number(dm[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null; // Invalid calendar date (e.g., Feb 30 or Feb 29 on non-leap year)
  }
  const tm = String(timeStr || "00:00").match(/^(\d{2}):(\d{2})$/);
  const hh = tm ? Math.min(23, Math.max(0, Number(tm[1]))) : 0;
  const mm = tm ? Math.min(59, Math.max(0, Number(tm[2]))) : 0;
  const safeZone = isValidTimezone(zone) ? zone : DEFAULT_TIMEZONE;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  let guess = Date.UTC(y, mo - 1, d, hh, mm, 0);
  for (let i = 0; i < 3; i++) {
    const parts = {};
    for (const p of fmt.formatToParts(new Date(guess))) {
      parts[p.type] = Number(p.value);
    }
    const ph = parts.hour === 24 ? 0 : parts.hour;
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, ph, parts.minute, parts.second);
    const desiredUtc = Date.UTC(y, mo - 1, d, hh, mm, 0);
    const diff = desiredUtc - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function addDaysToDateStr(dateStr, delta) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function startOfWeekDateStr(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDaysToDateStr(dateStr, -dow);
}

// Exact reference-compatible summary() matching Valent-Control/kit/metrics.mjs
const compositeKey = (...x) => JSON.stringify(x);

export function computeSummaryFromFacts(history, user, from, to, zone = DEFAULT_TIMEZONE) {
  if (!user || !(from < to)) {
    throw new Error("scope or range");
  }
  const safeZone = isValidTimezone(zone) ? zone : DEFAULT_TIMEZONE;
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const seen = new Set();
  const attempts = new Set();
  const first = new Set();
  const solved = new Set();
  const marked = new Set();
  const usedHelp = new Set();
  const assisted = new Set();
  const recovered = new Set();
  const days = new Set();
  let n = 0;
  let ok = 0;
  let newSolved = 0;
  let wrong = 0;

  const rows = history
    .filter((e) => e && e.user === user && e.verified === true && !e.preview && e.at < to)
    .sort((a, b) => a.at - b.at || a.seq - b.seq);

  for (const e of rows) {
    if (!e.id || seen.has(e.id) || !e.item) continue;
    seen.add(e.id);
    const k = compositeKey(e.source, e.item);
    const r = compositeKey(k, e.run);
    const inside = e.at >= from;

    if (e.kind === "mark" && e.source === "real") {
      if (e.on === true) marked.add(k);
      if (e.on === false) marked.delete(k);
      continue;
    }
    if (e.kind === "theory") {
      if (inside) days.add(fmt.format(e.at));
      continue;
    }
    if (!e.run) continue;
    if (e.kind === "hint" || e.kind === "reveal") {
      usedHelp.add(r);
      assisted.add(k);
      continue;
    }
    if (e.kind !== "answer" || !e.attempt || typeof e.ok !== "boolean") continue;
    const a = compositeKey(k, e.attempt);
    if (attempts.has(a)) continue;
    attempts.add(a);
    if (inside) {
      days.add(fmt.format(e.at));
      if (!first.has(k)) {
        n++;
        ok += Number(e.ok);
      }
      if (!e.ok) wrong++;
    }
    first.add(k);
    if (e.ok) {
      if (!solved.has(k) && inside) newSolved++;
      solved.add(k);
      if (assisted.has(k) && !usedHelp.has(r)) recovered.add(k);
    }
  }

  return {
    firstRate: n ? ok / n : null,
    denominator: n,
    firstCorrect: ok,
    wrong,
    newSolved,
    solved: solved.size,
    marked: marked.size,
    recovered: recovered.size,
    days: [...days].sort(),
    _sets: { solved, marked, assisted, recovered, first },
  };
}

// Exact reference-compatible activeMs() matching Valent-Control/kit/metrics.mjs
export function computeActiveMs(intervals, from, to) {
  let edge = from;
  let total = 0;
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    total += Math.max(0, Math.min(to, b) - Math.max(edge, a));
    edge = Math.max(edge, b);
  }
  return total;
}

// Exact reference-compatible event visibility matching Valent-Control/kit/metrics.mjs
export function isEventVisible(event, viewer, nowMs) {
  if (!viewer?.id || !event) return false;
  if (event.scope === "private") {
    return event.owner === viewer.id && !event.deleted;
  }
  if (event.scope !== "school" || event.schoolId !== viewer.schoolId || !viewer.schoolId) {
    return false;
  }
  if (event.state !== "published" || !(Date.parse(event.publishAt || event.createdAt || "") <= nowMs)) {
    return false;
  }
  const aud = event.audience || {};
  if (aud.all === true) return true;
  const grades = Array.isArray(aud.grades) ? aud.grades.map(String) : [];
  const tracks = Array.isArray(aud.tracks) ? aud.tracks : [];
  const viewerGrade = viewer.grade ? String(viewer.grade) : "";
  const viewerTracks = Array.isArray(viewer.tracks) ? viewer.tracks : viewer.track ? [viewer.track] : [];
  const gradeMatch = viewerGrade ? grades.includes(viewerGrade) : grades.length >= ALL_GRADES.length;
  const trackMatch = viewerTracks.some((t) => tracks.includes(t));
  return gradeMatch && trackMatch;
}

// RBAC Helpers
export function getRecordPermissions(record) {
  if (!record) {
    return {
      viewMonitoring: false,
      support: false,
      publishCalendar: false,
      manageOps: false,
      manageAccess: false,
    };
  }
  if (record.role === "root_admin") return { ...FULL_PERMISSIONS };
  if (record.role !== "admin") {
    return {
      viewMonitoring: false,
      support: false,
      publishCalendar: false,
      manageOps: false,
      manageAccess: false,
    };
  }
  const raw = record.permissions;
  if (!raw || typeof raw !== "object") {
    // Legacy admins keep full admin rights
    return { ...FULL_PERMISSIONS };
  }
  return {
    viewMonitoring: Boolean(raw.viewMonitoring),
    support: Boolean(raw.support),
    publishCalendar: Boolean(raw.publishCalendar),
    manageOps: Boolean(raw.manageOps),
    manageAccess: Boolean(raw.manageAccess),
  };
}

export function getRecordAdminScope(record) {
  const schoolId = (record?.schoolId && String(record.schoolId).trim()) || DEFAULT_SCHOOL_ID;
  if (!record || record.role === "root_admin") {
    return {
      schoolId,
      allSchool: true,
      allowedGrades: [...ALL_GRADES],
      allowedTracks: [...ALL_TRACKS],
    };
  }
  const raw = record.adminScope;
  if (!raw || typeof raw !== "object") {
    return {
      schoolId,
      allSchool: true,
      allowedGrades: [...ALL_GRADES],
      allowedTracks: [...ALL_TRACKS],
    };
  }
  const allowedGrades = Array.isArray(raw.allowedGrades) && raw.allowedGrades.length > 0
    ? raw.allowedGrades.map(String).filter((g) => ALL_GRADES.includes(g))
    : [...ALL_GRADES];
  const allowedTracks = Array.isArray(raw.allowedTracks) && raw.allowedTracks.length > 0
    ? raw.allowedTracks.filter((t) => ALL_TRACKS.includes(t))
    : [...ALL_TRACKS];
  const allSchool =
    allowedGrades.length >= ALL_GRADES.length &&
    allowedTracks.length >= ALL_TRACKS.length &&
    (!raw.schoolId || raw.schoolId === schoolId);
  return {
    schoolId: raw.schoolId || schoolId,
    allSchool,
    allowedGrades: allowedGrades.length > 0 ? allowedGrades : [...ALL_GRADES],
    allowedTracks: allowedTracks.length > 0 ? allowedTracks : [...ALL_TRACKS],
  };
}

export function sanitizePermissionsInput(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    viewMonitoring: Boolean(raw.viewMonitoring),
    support: Boolean(raw.support),
    publishCalendar: Boolean(raw.publishCalendar),
    manageOps: Boolean(raw.manageOps),
    manageAccess: Boolean(raw.manageAccess),
  };
}

export function sanitizeAdminScopeInput(raw, fallbackSchoolId = DEFAULT_SCHOOL_ID) {
  if (!raw || typeof raw !== "object") return undefined;
  const allowedGrades = Array.isArray(raw.allowedGrades)
    ? Array.from(new Set(raw.allowedGrades.map(String).filter((g) => ALL_GRADES.includes(g))))
    : [...ALL_GRADES];
  const allowedTracks = Array.isArray(raw.allowedTracks)
    ? Array.from(new Set(raw.allowedTracks.filter((t) => ALL_TRACKS.includes(t))))
    : [...ALL_TRACKS];
  return {
    schoolId:
      typeof raw.schoolId === "string" && raw.schoolId.trim()
        ? raw.schoolId.trim().slice(0, 64)
        : fallbackSchoolId,
    allowedGrades: allowedGrades.length > 0 ? allowedGrades : [...ALL_GRADES],
    allowedTracks: allowedTracks.length > 0 ? allowedTracks : [...ALL_TRACKS],
  };
}

export function normalizeSourceItem(rawSource, rawItem) {
  let source = String(rawSource || "course").trim().toLowerCase();
  let item = String(rawItem || "").trim();
  if (item.startsWith("bank:")) {
    source = "quick";
    item = item.slice(5);
  } else if (source === "bank") {
    source = "quick";
  }
  if (source === "real" && item && !item.startsWith("real:")) {
    const num = item.replace(/^#/, "");
    item = `real:${num}`;
  }
  if (!["course", "quick", "real"].includes(source)) {
    source = "course";
  }
  return { source, item: item.slice(0, 140) };
}

function stablePayloadFingerprint(obj) {
  return JSON.stringify({
    kind: obj.kind,
    source: obj.source,
    item: obj.item,
    run: obj.run || "",
    attempt: obj.attempt || "",
    ok: typeof obj.ok === "boolean" ? obj.ok : null,
    on: typeof obj.on === "boolean" ? obj.on : null,
  });
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function writeJsonAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), "utf8");
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    fs.writeFileSync(filePath, JSON.stringify(data), "utf8");
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function computeP95(durations) {
  if (!durations.length) return null;
  const sorted = [...durations].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return Math.round(sorted[idx]);
}

export function createControlStore(dataStoreDir) {
  const FACTS_FILE = path.join(dataStoreDir, "control_facts.json");
  const SESSIONS_FILE = path.join(dataStoreDir, "control_sessions.json");
  const PROFILES_FILE = path.join(dataStoreDir, "control_profiles.json");
  const AWARDS_FILE = path.join(dataStoreDir, "control_awards.json");
  const CALENDAR_FILE = path.join(dataStoreDir, "control_calendar.json");
  const TICKETS_FILE = path.join(dataStoreDir, "control_tickets.json");
  const AUDIT_FILE = path.join(dataStoreDir, "control_audit.json");
  const META_FILE = path.join(dataStoreDir, "control_meta.json");

  let meta = readJsonSafe(META_FILE, { schemaVersion: SCHEMA_VERSION, nextSeq: 1 });
  if (!meta.nextSeq) meta.nextSeq = 1;
  if (meta.schemaVersion !== SCHEMA_VERSION) {
    meta.schemaVersion = SCHEMA_VERSION;
    writeJsonAtomic(META_FILE, meta);
  }

  let factsData = readJsonSafe(FACTS_FILE, { facts: [] });
  if (!Array.isArray(factsData.facts)) factsData = { facts: [] };

  let sessionsData = readJsonSafe(SESSIONS_FILE, { intervals: {}, heartbeats: {} });
  if (!sessionsData.intervals) sessionsData.intervals = {};
  if (!sessionsData.heartbeats) sessionsData.heartbeats = {};

  let profilesData = readJsonSafe(PROFILES_FILE, { profiles: {} });
  if (!profilesData.profiles) profilesData.profiles = {};

  let awardsData = readJsonSafe(AWARDS_FILE, { awards: {} });
  if (!awardsData.awards) awardsData.awards = {};

  let calendarData = readJsonSafe(CALENDAR_FILE, {
    schoolEvents: [],
    privateEvents: [],
    marks: {}, // userCode -> { [eventId]: { revision, significantRevision, markedAt, needsReconfirm, alertMinutes, muted } }
    deliveries: [], // { id, eventId, significantRevision, recipientCode, channel, offsetMinutes, status, createdAt, sentAt, readAt, error, title, type, localDate, timeStr, dueAtUtc, state }
    importLog: [],
    scheduleMeta: null,
    conflicts: [],
  });
  if (!Array.isArray(calendarData.schoolEvents)) calendarData.schoolEvents = [];
  if (!Array.isArray(calendarData.privateEvents)) calendarData.privateEvents = [];
  if (!calendarData.marks) calendarData.marks = {};
  if (!Array.isArray(calendarData.deliveries)) calendarData.deliveries = [];
  if (!Array.isArray(calendarData.importLog)) calendarData.importLog = [];
  if (!Array.isArray(calendarData.conflicts)) calendarData.conflicts = [];
  if (calendarData.scheduleMeta === undefined) calendarData.scheduleMeta = null;

  let ticketsData = readJsonSafe(TICKETS_FILE, { tickets: {} });
  if (!ticketsData.tickets) ticketsData.tickets = {};

  let auditData = readJsonSafe(AUDIT_FILE, { entries: [] });
  if (!Array.isArray(auditData.entries)) auditData.entries = [];

  // In-memory idempotency indexes
  const factEventIndex = new Map(); // school|user|eventId -> fact
  const factAttemptIndex = new Map(); // school|user|source|item|attempt -> fact
  for (const f of factsData.facts) {
    if (f.eventId) factEventIndex.set(`${f.schoolId}|${f.user}|${f.eventId}`, f);
    if (f.kind === "answer" && f.attempt) {
      factAttemptIndex.set(`${f.schoolId}|${f.user}|${f.source}|${f.item}|${f.attempt}`, f);
    }
    if (f.seq >= meta.nextSeq) meta.nextSeq = f.seq + 1;
  }

  // In-memory 15-minute rolling telemetry window
  const TELEMETRY_WINDOW_MS = 15 * 60 * 1000;
  const telemetryBuckets = {
    api: [],
    sync: [],
    bank: [],
    ai: [],
    calendar: [],
  };
  let lastSyncAt = null;
  const injectedFaults = {}; // bucket -> { code, status, untilMs, latencyMs }

  function recordTelemetry(bucket, durationMs, status, opts = {}) {
    const b = telemetryBuckets[bucket];
    if (!b) return;
    const now = Date.now();
    b.push({
      at: now,
      ms: Math.max(0, Math.round(durationMs)),
      status: Number(status || 200),
      timeout: Boolean(opts.timeout),
      errorCode: opts.errorCode ? String(opts.errorCode).slice(0, 48) : undefined,
      reqId: opts.reqId ? String(opts.reqId).slice(0, 24) : undefined,
    });
    // Prune older than 15 min
    const cutoff = now - TELEMETRY_WINDOW_MS;
    while (b.length > 0 && b[0].at < cutoff) b.shift();
    if (b.length > 2000) b.splice(0, b.length - 2000);
    if (bucket === "sync" && status >= 200 && status < 400) {
      lastSyncAt = new Date(now).toISOString();
    }
  }

  function setTestFault(bucket, config) {
    if (!bucket || !(bucket in telemetryBuckets)) return false;
    if (!config || config.clear) {
      delete injectedFaults[bucket];
      return true;
    }
    injectedFaults[bucket] = {
      status: Number(config.status || 500),
      code: String(config.code || "SIMULATED_FAULT").slice(0, 48),
      untilMs: Date.now() + Math.min(300_000, Math.max(1000, Number(config.durationMs || 60_000))),
      latencyMs: Math.max(0, Number(config.latencyMs || 0)),
    };
    return true;
  }

  function getActiveFault(bucket) {
    const f = injectedFaults[bucket];
    if (!f) return null;
    if (Date.now() > f.untilMs) {
      delete injectedFaults[bucket];
      return null;
    }
    return f;
  }

  let flushTimer = null;
  let dirty = {
    meta: false,
    facts: false,
    sessions: false,
    profiles: false,
    awards: false,
    calendar: false,
    tickets: false,
    audit: false,
  };

  function flushSync() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (dirty.meta) { writeJsonAtomic(META_FILE, meta); dirty.meta = false; }
    if (dirty.facts) { writeJsonAtomic(FACTS_FILE, factsData); dirty.facts = false; }
    if (dirty.sessions) { writeJsonAtomic(SESSIONS_FILE, sessionsData); dirty.sessions = false; }
    if (dirty.profiles) { writeJsonAtomic(PROFILES_FILE, profilesData); dirty.profiles = false; }
    if (dirty.awards) { writeJsonAtomic(AWARDS_FILE, awardsData); dirty.awards = false; }
    if (dirty.calendar) { writeJsonAtomic(CALENDAR_FILE, calendarData); dirty.calendar = false; }
    if (dirty.tickets) { writeJsonAtomic(TICKETS_FILE, ticketsData); dirty.tickets = false; }
    if (dirty.audit) { writeJsonAtomic(AUDIT_FILE, auditData); dirty.audit = false; }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushSync();
    }, 3000);
    if (typeof flushTimer.unref === "function") flushTimer.unref();
  }

  function appendAudit({ actorCode, actorRole, action, target, result = "ok", meta: auditMeta }) {
    const entry = {
      id: `aud-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      at: new Date().toISOString(),
      actorCode: String(actorCode || "system").slice(0, 64),
      actorRole: String(actorRole || "system").slice(0, 24),
      action: String(action || "").slice(0, 64),
      target: String(target || "").slice(0, 100),
      result: String(result || "ok").slice(0, 48),
      ...(auditMeta && typeof auditMeta === "object" ? { meta: auditMeta } : {}),
    };
    auditData.entries.push(entry);
    if (auditData.entries.length > 2000) {
      auditData.entries = auditData.entries.slice(-2000);
    }
    dirty.audit = true;
    scheduleFlush();
    return entry;
  }

  function getProfile(userCode, fallbackName = "Участник") {
    const existing = profilesData.profiles[userCode];
    if (existing) {
      return {
        displayName: existing.displayName || fallbackName,
        grade: existing.grade || "",
        target: existing.target || "ВсОШ РЭ",
        avatarElement: existing.avatarElement || null,
        weeklyGoal: Math.min(7, Math.max(1, Number(existing.weeklyGoal || 5))),
        timezone: isValidTimezone(existing.timezone) ? existing.timezone : DEFAULT_TIMEZONE,
        updatedAt: existing.updatedAt || null,
      };
    }
    return {
      displayName: fallbackName,
      grade: "",
      target: "ВсОШ РЭ",
      avatarElement: null,
      weeklyGoal: 5,
      timezone: DEFAULT_TIMEZONE,
      updatedAt: null,
    };
  }

  function updateProfile(userCode, patch, earnedCodesSet) {
    const current = getProfile(userCode);
    const next = { ...current };
    if (typeof patch.displayName === "string") {
      const cleaned = patch.displayName.trim().slice(0, 60);
      if (cleaned) next.displayName = cleaned;
    }
    if (patch.grade !== undefined) {
      const g = String(patch.grade || "").trim();
      if (g === "" || ALL_GRADES.includes(g)) next.grade = g;
    }
    if (typeof patch.target === "string") {
      const t = patch.target.trim().slice(0, 60);
      if (t) next.target = t;
    }
    if (patch.weeklyGoal !== undefined) {
      const wg = Number(patch.weeklyGoal);
      if (Number.isFinite(wg)) next.weeklyGoal = Math.min(7, Math.max(1, Math.round(wg)));
    }
    if (typeof patch.timezone === "string" && isValidTimezone(patch.timezone)) {
      next.timezone = patch.timezone.trim();
    }
    if (patch.avatarElement !== undefined) {
      if (patch.avatarElement === null || patch.avatarElement === "") {
        next.avatarElement = null;
      } else {
        const code = String(patch.avatarElement).trim();
        if (!earnedCodesSet || !earnedCodesSet.has(code)) {
          return { ok: false, status: 403, error: "Этот элемент ещё не открыт в коллекции" };
        }
        next.avatarElement = code;
      }
    }
    next.updatedAt = new Date().toISOString();
    profilesData.profiles[userCode] = next;
    dirty.profiles = true;
    flushSync();
    return { ok: true, profile: next };
  }

  function recordFact(rawFact, actorRecord) {
    if (!actorRecord || !actorRecord.code) {
      return { ok: false, status: 401, error: "Требуется авторизация" };
    }
    if (rawFact.preview === true) {
      return { ok: true, ignored: true, reason: "preview" };
    }
    const kind = String(rawFact.kind || "").trim();
    if (!["answer", "hint", "reveal", "theory", "mark"].includes(kind)) {
      return { ok: false, status: 400, error: "Неподдерживаемый тип факта" };
    }
    const schoolId = getRecordAdminScope(actorRecord).schoolId;
    const user = actorRecord.code;
    const { source, item } = normalizeSourceItem(rawFact.source, rawFact.item);
    if (!item) {
      return { ok: false, status: 400, error: "Отсутствует item" };
    }
    const eventId =
      typeof rawFact.eventId === "string" && rawFact.eventId.trim()
        ? rawFact.eventId.trim().slice(0, 120)
        : `srv-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

    const run = typeof rawFact.run === "string" ? rawFact.run.trim().slice(0, 80) : "";
    const attempt = typeof rawFact.attempt === "string" ? rawFact.attempt.trim().slice(0, 80) : "";
    const ok = typeof rawFact.ok === "boolean" ? rawFact.ok : undefined;
    const on = typeof rawFact.on === "boolean" ? rawFact.on : undefined;
    const at =
      Number.isFinite(Number(rawFact.at)) && Number(rawFact.at) > 0
        ? Math.min(Date.now() + 60_000, Math.floor(Number(rawFact.at)))
        : Date.now();

    if (kind === "mark" && (source !== "real" || typeof on !== "boolean")) {
      return { ok: false, status: 400, error: "mark применим только к real с флагом on" };
    }
    if (kind === "answer" && typeof ok !== "boolean") {
      return { ok: false, status: 400, error: "answer требует boolean ok" };
    }

    const candidate = { kind, source, item, run, attempt, ok, on };
    const fp = stablePayloadFingerprint(candidate);

    const eKey = `${schoolId}|${user}|${eventId}`;
    const existingByEv = factEventIndex.get(eKey);
    if (existingByEv) {
      if (stablePayloadFingerprint(existingByEv) !== fp) {
        return { ok: false, status: 409, error: "Конфликт идемпотентности: eventId уже использован с другими данными" };
      }
      return { ok: true, deduped: true, fact: existingByEv };
    }

    if (kind === "answer" && attempt) {
      const aKey = `${schoolId}|${user}|${source}|${item}|${attempt}`;
      const existingByAtt = factAttemptIndex.get(aKey);
      if (existingByAtt) {
        return { ok: true, deduped: true, fact: existingByAtt };
      }
    }

    const fact = {
      seq: meta.nextSeq++,
      id: eventId,
      eventId,
      user,
      schoolId,
      at,
      kind,
      source,
      item,
      section: typeof rawFact.section === "string" ? rawFact.section.slice(0, 40) : "",
      trackId: typeof rawFact.trackId === "string" ? rawFact.trackId.slice(0, 40) : "",
      lessonId: typeof rawFact.lessonId === "string" ? rawFact.lessonId.slice(0, 100) : "",
      stepIndex: Number.isInteger(rawFact.stepIndex) ? rawFact.stepIndex : undefined,
      title: typeof rawFact.title === "string" ? rawFact.title.slice(0, 140) : "",
      run: run || (kind !== "mark" && kind !== "theory" ? `run-${eventId}` : ""),
      attempt: kind === "answer" ? attempt || eventId : "",
      ...(ok !== undefined ? { ok } : {}),
      ...(on !== undefined ? { on } : {}),
      verified: true,
      verificationSource: rawFact.verificationSource === "server" ? "server" : "app",
    };

    factsData.facts.push(fact);
    if (factsData.facts.length > 50000) {
      factsData.facts = factsData.facts.slice(-50000);
    }
    factEventIndex.set(eKey, fact);
    if (fact.kind === "answer" && fact.attempt) {
      factAttemptIndex.set(`${schoolId}|${user}|${source}|${item}|${fact.attempt}`, fact);
    }
    dirty.meta = true;
    dirty.facts = true;
    scheduleFlush();
    return { ok: true, deduped: false, fact };
  }

  function recordSessionHeartbeat(userCode, deviceId, payload = {}, nowMs = Date.now()) {
    const devKey = String(deviceId || "default").slice(0, 80);
    const active = Boolean(payload.active);
    const visible = payload.visible !== false;
    const rawStart = Number(payload.intervalStartMs);
    const rawEnd = Number(payload.intervalEndMs);

    sessionsData.heartbeats[userCode] = sessionsData.heartbeats[userCode] || {};
    sessionsData.heartbeats[userCode][devKey] = {
      at: nowMs,
      visible,
      active,
      tabId: typeof payload.tabId === "string" ? payload.tabId.slice(0, 48) : devKey,
    };

    if (active && visible && Number.isFinite(rawStart) && Number.isFinite(rawEnd) && rawEnd > rawStart) {
      const clampedStart = Math.max(nowMs - 5 * 60_000, rawStart);
      const clampedEnd = Math.min(nowMs + 5000, rawEnd, clampedStart + IDLE_CAP_MS);
      if (clampedEnd > clampedStart) {
        if (!sessionsData.intervals[userCode]) sessionsData.intervals[userCode] = [];
        const list = sessionsData.intervals[userCode];
        list.push([Math.floor(clampedStart), Math.floor(clampedEnd)]);
        // Retain last 35 days of intervals, keep merged if large
        const cutoff = nowMs - 35 * 86400 * 1000;
        const pruned = list.filter((pair) => pair[1] >= cutoff);
        if (pruned.length > 600) {
          pruned.sort((a, b) => a[0] - b[0]);
          const merged = [];
          for (const [a, b] of pruned) {
            if (merged.length && a <= merged[merged.length - 1][1] + 1000) {
              merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b);
            } else {
              merged.push([a, b]);
            }
          }
          sessionsData.intervals[userCode] = merged;
        } else {
          sessionsData.intervals[userCode] = pruned;
        }
      }
    }
    dirty.sessions = true;
    scheduleFlush();
    return { ok: true, serverTime: nowMs, ttlMs: ONLINE_TTL_MS };
  }

  function isUserOnlineByHeartbeat(userCode, nowMs = Date.now(), legacyLastSeenMs = 0) {
    const devMap = sessionsData.heartbeats[userCode];
    if (devMap) {
      for (const hb of Object.values(devMap)) {
        if (hb && hb.visible && nowMs - hb.at <= ONLINE_TTL_MS) return true;
      }
    }
    return legacyLastSeenMs > 0 && nowMs - legacyLastSeenMs <= ONLINE_TTL_MS;
  }

  function getUserActiveMs(userCode, from, to) {
    const intervals = sessionsData.intervals[userCode] || [];
    return computeActiveMs(intervals, from, to);
  }

  function getUserFacts(userCode) {
    return factsData.facts.filter((f) => f.user === userCode && !f.preview);
  }

  function buildStudentAnalytics(userCode, opts = {}) {
    const nowMs = opts.nowMs ?? Date.now();
    const profile = getProfile(userCode, opts.displayName);
    const zone = opts.timezone || profile.timezone || DEFAULT_TIMEZONE;
    const todayStr = formatLocalDate(nowMs, zone);
    const weekStartStr = startOfWeekDateStr(todayStr);
    const weekStartMs = startOfLocalDayUtc(weekStartStr, zone);
    const d28StartStr = addDaysToDateStr(todayStr, -27);
    const d28StartMs = startOfLocalDayUtc(d28StartStr, zone);
    const d7StartStr = addDaysToDateStr(todayStr, -6);
    const d7StartMs = startOfLocalDayUtc(d7StartStr, zone);
    const allTimeEnd = nowMs + 1000;

    const userFacts = getUserFacts(userCode);
    const allSum = computeSummaryFromFacts(userFacts, userCode, 0, allTimeEnd, zone);
    const sum28 = computeSummaryFromFacts(userFacts, userCode, d28StartMs, allTimeEnd, zone);
    const sum7 = computeSummaryFromFacts(userFacts, userCode, d7StartMs, allTimeEnd, zone);

    // Baseline from legacy undated progressDetail
    const legacyDetail = opts.legacyDetail || null;
    const legacyCompletedLessons = legacyDetail
      ? Object.values(legacyDetail.completedSteps || {}).filter((a) => Array.isArray(a) && a.length > 0).length
      : 0;
    const legacyCompletedSteps = legacyDetail
      ? Object.values(legacyDetail.completedSteps || {}).reduce((acc, a) => acc + (Array.isArray(a) ? a.length : 0), 0)
      : 0;
    const legacyQuickIds = new Set(Array.isArray(legacyDetail?.solvedBankIds) ? legacyDetail.solvedBankIds : []);
    const legacyRealIds = new Set(Array.isArray(legacyDetail?.solvedRealIds) ? legacyDetail.solvedRealIds : []);

    // Unique union of solved tasks across facts + legacy baseline (no double count!)
    const allSolvedSet = new Set(allSum._sets.solved);
    for (const qid of legacyQuickIds) allSolvedSet.add(compositeKey("quick", qid));
    const realMarkedSet = new Set(allSum._sets.marked);
    // Legacy real marks apply only when no fact mark ever touched that real problem
    const touchedRealItems = new Set(
      userFacts.filter((f) => f.kind === "mark" && f.source === "real").map((f) => compositeKey("real", f.item))
    );
    for (const rid of legacyRealIds) {
      const k = compositeKey("real", `real:${rid}`);
      if (!touchedRealItems.has(k)) realMarkedSet.add(k);
    }

    const totalUniqueSolved = new Set([...allSolvedSet, ...realMarkedSet]).size;

    // Streak from real activity days ONLY (never fabricated from legacy undated snapshot)
    const daySet = new Set(allSum.days);
    let streak = 0;
    let cursor = daySet.has(todayStr) ? todayStr : daySet.has(addDaysToDateStr(todayStr, -1)) ? addDaysToDateStr(todayStr, -1) : null;
    while (cursor && daySet.has(cursor)) {
      streak++;
      cursor = addDaysToDateStr(cursor, -1);
    }

    // Weekly days since Monday
    const weekDaysActive = [];
    for (let i = 0; i < 7; i++) {
      const ds = addDaysToDateStr(weekStartStr, i);
      weekDaysActive.push({ date: ds, active: daySet.has(ds) });
    }
    const weekActiveCount = weekDaysActive.filter((d) => d.active).length;

    // Last 7 days bar chart (solved + theory/answers per day)
    const weekBars = [];
    const dowLabels = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
    for (let i = 6; i >= 0; i--) {
      const ds = addDaysToDateStr(todayStr, -i);
      const from = startOfLocalDayUtc(ds, zone);
      const to = startOfLocalDayUtc(addDaysToDateStr(ds, 1), zone);
      const dSum = computeSummaryFromFacts(userFacts, userCode, from, to, zone);
      const dObj = new Date(from + 12 * 3600_000);
      weekBars.push({
        date: ds,
        label: dowLabels[dObj.getUTCDay()],
        solved: dSum.newSolved,
        attempts: dSum.denominator,
        wrong: dSum.wrong,
        activeMs: getUserActiveMs(userCode, from, to),
      });
    }

    // 28-day heatmap
    const heatmap28 = [];
    for (let i = 27; i >= 0; i--) {
      const ds = addDaysToDateStr(todayStr, -i);
      const from = startOfLocalDayUtc(ds, zone);
      const to = startOfLocalDayUtc(addDaysToDateStr(ds, 1), zone);
      const dSum = computeSummaryFromFacts(userFacts, userCode, from, to, zone);
      heatmap28.push({
        date: ds,
        active: daySet.has(ds),
        solved: dSum.newSolved,
        attempts: dSum.denominator,
      });
    }

    // 28-day breakdown by section (first-attempt num/den)
    const secMap = new Map();
    const firstSeenByItem = new Map();
    const orderedFacts = [...userFacts].sort((a, b) => a.at - b.at || a.seq - b.seq);
    const seenIds = new Set();
    const seenAttempts = new Set();
    for (const f of orderedFacts) {
      if (!f.id || seenIds.has(f.id) || f.kind !== "answer" || !f.attempt) continue;
      seenIds.add(f.id);
      const k = compositeKey(f.source, f.item);
      const ak = compositeKey(k, f.attempt);
      if (seenAttempts.has(ak)) continue;
      seenAttempts.add(ak);
      if (!firstSeenByItem.has(k)) {
        firstSeenByItem.set(k, f);
        if (f.at >= d28StartMs && f.at < allTimeEnd) {
          const sec = f.section || opts.resolveSection?.(f) || "general";
          const cur = secMap.get(sec) || { section: sec, ok: 0, total: 0 };
          cur.total++;
          if (f.ok) cur.ok++;
          secMap.set(sec, cur);
        }
      }
    }
    const sectionBreakdown28 = [...secMap.values()].map((s) => ({
      ...s,
      pct: s.total ? Math.round((s.ok / s.total) * 100) : null,
    }));

    // Review queue ("Повторить без подсказок"): items with help & not yet recovered
    const latestMetaByKey = new Map();
    for (const f of orderedFacts) {
      const k = compositeKey(f.source, f.item);
      if (f.title || f.lessonId || f.section) {
        latestMetaByKey.set(k, {
          source: f.source,
          item: f.item,
          title: f.title || f.item,
          section: f.section || opts.resolveSection?.(f) || "general",
          lessonId: f.lessonId || "",
          stepIndex: f.stepIndex,
        });
      }
    }
    const reviewQueue = [];
    for (const k of allSum._sets.assisted) {
      if (allSum._sets.recovered.has(k)) continue;
      const metaObj = latestMetaByKey.get(k);
      if (!metaObj) continue;
      reviewQueue.push({
        ...metaObj,
        status: "needs_retry",
      });
    }

    // Personal review for manually marked real problems (cannot auto-verify)
    const manualRealReview = [...realMarkedSet].map((k) => {
      const [, item] = JSON.parse(k);
      const rid = Number(String(item).replace(/^real:/, ""));
      const rp = opts.realProblemMap?.get(rid);
      return {
        id: rid,
        title: rp?.title || `Задача #${rid}`,
        section: rp?.section || "general",
        olympiad: rp?.olympiad || "",
      };
    });

    // Compute & persist awards idempotently
    const awards = computeAndPersistAwards(userCode, {
      allSum,
      totalUniqueSolved,
      orderedFacts,
      weekStartMs,
      allTimeEnd,
      zone,
      legacyDetail,
      resolveMeta: opts.resolveMeta,
    });

    return {
      profile,
      timezone: zone,
      verificationNote: "по данным приложения",
      totals: {
        solved: totalUniqueSolved,
        solvedVerified: allSum.solved,
        solvedMarkedReal: realMarkedSet.size,
        recovered: allSum.recovered,
        legacyCompletedLessons,
        legacyCompletedSteps,
        hasFactsHistory: userFacts.length > 0,
        observationsStartedAt: orderedFacts[0]?.at ?? null,
      },
      streak,
      weekGoal: {
        target: profile.weeklyGoal,
        done: weekActiveCount,
        days: weekDaysActive,
      },
      period7: {
        newSolved: sum7.newSolved,
        firstRate: sum7.firstRate,
        firstCorrect: sum7.firstCorrect,
        denominator: sum7.denominator,
        wrong: sum7.wrong,
        activeMs: getUserActiveMs(userCode, d7StartMs, allTimeEnd),
        bars: weekBars,
      },
      period28: {
        newSolved: sum28.newSolved,
        firstRate: sum28.firstRate,
        firstCorrect: sum28.firstCorrect,
        denominator: sum28.denominator,
        wrong: sum28.wrong,
        activeMs: getUserActiveMs(userCode, d28StartMs, allTimeEnd),
        sections: sectionBreakdown28,
        heatmap: heatmap28,
      },
      reviewQueue,
      manualRealReview,
      awards,
    };
  }

  function computeAndPersistAwards(userCode, ctx) {
    const { allSum, totalUniqueSolved, orderedFacts, zone, legacyDetail, resolveMeta } = ctx;
    const saved = awardsData.awards[userCode] || {};
    let changed = false;

    const solvedItems = [...allSum._sets.solved].map((k) => {
      const [source, item] = JSON.parse(k);
      return { source, item, meta: resolveMeta ? resolveMeta(source, item) : {} };
    });

    // Organic tasks solved
    const organicSolved = solvedItems.filter((x) => x.meta?.section === "organic").length;
    // Electrolysis tasks solved (via real metadata: lesson vsosh_re:physical:11 or tag/concept "электролиз")
    const electroSolved = solvedItems.filter((x) => x.meta?.isElectrolysis === true).length;
    // Analytical tasks solved
    const analyticalSolved = solvedItems.filter((x) => x.meta?.section === "analytical").length;
    // Final stage (ZE / Vsesib / MOSH) tasks solved (facts + manual real marks)
    const zeKeys = new Set();
    for (const x of solvedItems) {
      if (x.meta?.isFinalStage) zeKeys.add(compositeKey(x.source, x.item));
    }
    for (const k of allSum._sets.marked) {
      const [source, item] = JSON.parse(k);
      const m = resolveMeta ? resolveMeta(source, item) : {};
      if (m?.isFinalStage) zeKeys.add(k);
    }
    const zeSolved = zeKeys.size;

    // Independent solves (never used hint/reveal on that task)
    let independentCount = 0;
    for (const k of allSum._sets.solved) {
      if (!allSum._sets.assisted.has(k)) independentCount++;
    }

    // Best unique active days inside any single Monday-based week
    const weekBuckets = new Map();
    for (const ds of allSum.days) {
      const wk = startOfWeekDateStr(ds);
      if (!weekBuckets.has(wk)) weekBuckets.set(wk, new Set());
      weekBuckets.get(wk).add(ds);
    }
    let bestDaysInWeek = 0;
    for (const set of weekBuckets.values()) {
      if (set.size > bestDaysInWeek) bestDaysInWeek = set.size;
    }

    // Module without errors (with full tracked history)
    let flawlessModules = 0;
    if (ctx.resolveMeta) {
      const byLesson = new Map();
      for (const f of orderedFacts) {
        if (f.source !== "course" || !f.lessonId || f.kind !== "answer") continue;
        if (!byLesson.has(f.lessonId)) byLesson.set(f.lessonId, { items: new Set(), wrong: 0, okItems: new Set() });
        const st = byLesson.get(f.lessonId);
        st.items.add(f.item);
        if (f.ok === false) st.wrong++;
        if (f.ok === true) st.okItems.add(f.item);
      }
      for (const [lid, st] of byLesson.entries()) {
        const info = ctx.resolveMeta("course", `${lid}:0`);
        const req = Number(info?.requiredExerciseCount || 0);
        if (req > 0 && st.wrong === 0 && st.okItems.size >= req) flawlessModules++;
      }
    }

    // Closed inorganic section check
    const inorgDone = Boolean(ctx.resolveMeta && (() => {
      if (!legacyDetail?.completedSteps) return false;
      const info = ctx.resolveMeta("inorg_check", "all");
      if (!info?.inorganicLessons || info.inorganicLessons.length === 0) return false;
      return info.inorganicLessons.every((l) => {
        const done = new Set(legacyDetail.completedSteps[l.id] || []).size;
        return done >= l.stepCount;
      });
    })());

    const counts = {
      H: totalUniqueSolved,
      He: flawlessModules,
      C: organicSolved,
      Na: bestDaysInWeek,
      O: independentCount,
      Cu: electroSolved,
      N: 0,
      Fe: allSum.recovered,
      Ag: analyticalSolved,
      Si: inorgDone ? 1 : 0,
      Au: zeSolved,
      Pt: zeSolved,
    };

    const result = AWARDS_SPEC.map((spec) => {
      const count = counts[spec.code] ?? 0;
      const alreadyEarned = Boolean(saved[spec.code]);
      const newlyEarned = spec.available && !alreadyEarned && count >= spec.target;
      if (newlyEarned) {
        saved[spec.code] = {
          code: spec.code,
          earnedAt: new Date().toISOString(),
          ruleVersion: 1,
          basisCount: count,
        };
        changed = true;
      }
      const record = saved[spec.code] || null;
      return {
        ...spec,
        earned: Boolean(record),
        earnedAt: record?.earnedAt || null,
        newlyEarned,
        progress: Math.min(spec.target, count),
        rawCount: count,
      };
    });

    if (changed) {
      awardsData.awards[userCode] = saved;
      dirty.awards = true;
      scheduleFlush();
    }
    return result;
  }

  function getEarnedAwardCodesSet(userCode) {
    const saved = awardsData.awards[userCode] || {};
    return new Set(Object.keys(saved));
  }

  // ==================== CALENDAR & DELIVERY ====================

  function resolveAudienceRecipients(ev, keysList) {
    const aud = ev.audience || {};
    const recipients = [];
    for (const k of keysList) {
      if (k.role !== "user" || k.revoked) continue;
      const kSchool = k.schoolId || DEFAULT_SCHOOL_ID;
      if (kSchool !== ev.schoolId) continue;
      const profile = getProfile(k.code, k.label);
      const accessTracks = Array.isArray(k.access?.allowedTracks) ? k.access.allowedTracks : ALL_TRACKS;
      const viewer = {
        id: k.code,
        schoolId: kSchool,
        grade: profile.grade || "",
        tracks: accessTracks,
      };
      if (aud.all === true) {
        recipients.push(k.code);
        continue;
      }
      const grades = Array.isArray(aud.grades) ? aud.grades.map(String) : [];
      const tracks = Array.isArray(aud.tracks) ? aud.tracks : [];
      const gOk = viewer.grade
        ? grades.includes(String(viewer.grade))
        : (Array.isArray(k.access?.allowedGrades) ? k.access.allowedGrades : ALL_GRADES).some((g) => grades.includes(String(g)));
      const tOk = viewer.tracks.some((t) => tracks.includes(t));
      if (gOk && tOk) recipients.push(k.code);
    }
    return recipients;
  }

  function validateSchoolEventAudience(aud, actorScope) {
    if (!aud || typeof aud !== "object") {
      return { ok: false, error: "Укажите аудиторию события" };
    }
    if (aud.all === true) {
      if (!actorScope.allSchool) {
        return { ok: false, status: 403, error: "Ограниченный администратор не может публиковать событие на всю школу" };
      }
      return {
        ok: true,
        audience: { all: true, grades: [...ALL_GRADES], tracks: [...ALL_TRACKS] },
      };
    }
    const grades = Array.isArray(aud.grades)
      ? Array.from(new Set(aud.grades.map(String).filter((g) => ALL_GRADES.includes(g))))
      : [];
    const tracks = Array.isArray(aud.tracks)
      ? Array.from(new Set(aud.tracks.filter((t) => ALL_TRACKS.includes(t))))
      : [];
    if (grades.length === 0 || tracks.length === 0) {
      return { ok: false, error: "Выберите минимум один класс и один трек" };
    }
    if (!actorScope.allSchool) {
      const badGrade = grades.some((g) => !actorScope.allowedGrades.includes(g));
      const badTrack = tracks.some((t) => !actorScope.allowedTracks.includes(t));
      if (badGrade || badTrack) {
        return { ok: false, status: 403, error: "Аудитория выходит за пределы разрешённой области администратора" };
      }
    }
    return { ok: true, audience: { all: false, grades, tracks } };
  }

  function getEventsForUser(userRecord, nowMs = Date.now()) {
    const profile = getProfile(userRecord.code, userRecord.label);
    const schoolId = userRecord.schoolId || DEFAULT_SCHOOL_ID;
    const accessGrades = Array.isArray(userRecord.access?.allowedGrades)
      ? userRecord.access.allowedGrades
      : ALL_GRADES;
    const viewer = {
      id: userRecord.code,
      schoolId,
      grade: profile.grade || "",
      tracks: Array.isArray(userRecord.access?.allowedTracks) ? userRecord.access.allowedTracks : ALL_TRACKS,
    };
    const userMarks = calendarData.marks[userRecord.code] || {};

    const schoolOut = [];
    for (const ev of calendarData.schoolEvents) {
      if (ev.schoolId !== schoolId) continue;
      const mark = userMarks[ev.id] || null;
      const isImportedArchive =
        ev.state === "archived" && ev.externalNamespace === CALENDAR_NAMESPACE;
      const isCancelledForPreviouslyAffected =
        ev.state === "cancelled" &&
        (mark || calendarData.deliveries.some((d) => d.eventId === ev.id && d.recipientCode === userRecord.code));
      if (!isCancelledForPreviouslyAffected && !isImportedArchive) {
        if (ev.state !== "published" || !(Date.parse(ev.publishAt || ev.createdAt || "") <= nowMs)) continue;
        if (ev.audience?.all !== true) {
          const grades = Array.isArray(ev.audience?.grades) ? ev.audience.grades.map(String) : [];
          const tracks = Array.isArray(ev.audience?.tracks) ? ev.audience.tracks : [];
          const gOk = viewer.grade
            ? grades.includes(String(viewer.grade))
            : accessGrades.some((g) => grades.includes(String(g)));
          const tOk = viewer.tracks.some((t) => tracks.includes(t));
          if (!gOk || !tOk) continue;
        }
      }
      // Strict student-safe field whitelist (never leak adminNote, sheetCell, or internal conflict data)
      const safeStudentNote =
        ev.studentNote !== undefined ? String(ev.studentNote || "") : String(ev.note || "");
      schoolOut.push({
        id: ev.id,
        scope: "school",
        type: ev.type,
        olympiad: ev.olympiad || "",
        ...(ev.olympiadId ? { olympiadId: ev.olympiadId } : {}),
        ...(ev.olympiadLevel ? { olympiadLevel: ev.olympiadLevel } : {}),
        ...(ev.olympiadWebsite ? { olympiadWebsite: ev.olympiadWebsite } : {}),
        stage: ev.stage || "",
        ...(ev.kind ? { kind: ev.kind } : {}),
        ...(ev.action ? { action: ev.action } : {}),
        title: ev.title,
        note: safeStudentNote,
        sourceUrl: ev.sourceUrl || "",
        ...(ev.sourceKind ? { sourceKind: ev.sourceKind } : {}),
        ...(ev.sourceStatus ? { sourceStatus: ev.sourceStatus } : {}),
        ...(ev.forAdmittedOnly ? { forAdmittedOnly: true } : {}),
        ...(Array.isArray(ev.grades) ? { grades: [...ev.grades] } : {}),
        ...(ev.startDate ? { startDate: ev.startDate } : {}),
        ...(ev.endDateInclusive ? { endDateInclusive: ev.endDateInclusive } : {}),
        ...(ev.actionDate ? { actionDate: ev.actionDate } : {}),
        ...(ev.clockRole ? { clockRole: ev.clockRole } : {}),
        verifiedAt: ev.verifiedAt || null,
        verifiedBy: ev.verifiedBy || "",
        ...(ev.asOf ? { asOf: ev.asOf } : {}),
        sourceTimezone: ev.sourceTimezone || DEFAULT_TIMEZONE,
        allDay: Boolean(ev.allDay),
        localDate: ev.localDate,
        timeStr: ev.allDay ? "" : (ev.timeStr || "00:00"),
        dueAtUtc: ev.dueAtUtc,
        durationMinutes: ev.durationMinutes || 60,
        state: ev.state,
        revision: ev.revision,
        significantRevision: ev.significantRevision,
        updatedAt: ev.updatedAt,
        done: Boolean(mark?.marked && !mark?.needsReconfirm),
        previouslyMarked: Boolean(mark?.marked),
        needsReconfirm: Boolean(mark?.needsReconfirm),
        alertMinutes: mark?.alertMinutes ?? 1440,
      });
    }

    const privateOut = calendarData.privateEvents
      .filter((ev) => ev.owner === userRecord.code && !ev.deleted)
      .map((ev) => ({
        id: ev.id,
        scope: "private",
        type: ev.type,
        olympiad: ev.olympiad || "",
        stage: ev.stage || "",
        title: ev.title,
        note: ev.note || "",
        sourceUrl: "",
        sourceTimezone: ev.sourceTimezone || profile.timezone || DEFAULT_TIMEZONE,
        allDay: Boolean(ev.allDay),
        localDate: ev.localDate,
        timeStr: ev.timeStr || "18:00",
        dueAtUtc: ev.dueAtUtc,
        durationMinutes: ev.durationMinutes || 60,
        state: "published",
        revision: ev.revision || 1,
        significantRevision: ev.revision || 1,
        updatedAt: ev.updatedAt,
        done: Boolean(ev.done),
        previouslyMarked: Boolean(ev.done),
        needsReconfirm: false,
        alertMinutes: Number(ev.alertMinutes ?? 1440),
      }));

    const notifications = calendarData.deliveries
      .filter((d) => d.recipientCode === userRecord.code && d.status === "sent")
      .sort((a, b) => Date.parse(b.sentAt || b.createdAt) - Date.parse(a.sentAt || a.createdAt))
      .slice(0, 30);
    const unreadNotifications = notifications.filter((n) => !n.readAt).length;

    const safeScheduleMeta = calendarData.scheduleMeta
      ? {
          season: calendarData.scheduleMeta.season,
          subject: calendarData.scheduleMeta.subject,
          asOf: calendarData.scheduleMeta.asOf,
          sheet: calendarData.scheduleMeta.sheet,
          olympiads: Array.isArray(calendarData.scheduleMeta.olympiads)
            ? calendarData.scheduleMeta.olympiads.map((o) => ({
                id: o.id,
                name: o.name,
                levelInSheet: o.levelInSheet,
                grades: o.grades,
                website: o.website,
                watch: o.id === "bibn" ? o.watch : "",
                totalEvents: o.totalEvents,
                upcomingEvents: o.upcomingEvents,
                awaitingDates: Boolean(o.awaitingDates),
              }))
            : [],
        }
      : null;

    return {
      events: [...schoolOut, ...privateOut].sort((a, b) =>
        (a.actionDate || a.dueAtUtc || a.localDate).localeCompare(b.actionDate || b.dueAtUtc || b.localDate)
      ),
      notifications,
      unreadNotifications,
      timezone: profile.timezone || DEFAULT_TIMEZONE,
      scheduleMeta: safeScheduleMeta,
    };
  }

  function runCalendarTick(keysList, nowMs = Date.now(), opts = {}) {
    const deliveryEnabled = opts.deliveryEnabled !== false;
    let promoted = 0;
    let enqueued = 0;
    let sent = 0;

    for (const ev of calendarData.schoolEvents) {
      if (ev.state === "scheduled") {
        const pubAt = Date.parse(ev.publishAt || "");
        if (Number.isFinite(pubAt) && pubAt <= nowMs) {
          ev.state = "published";
          ev.updatedAt = new Date(nowMs).toISOString();
          promoted++;
          dirty.calendar = true;
          appendAudit({
            actorCode: "scheduler",
            actorRole: "system",
            action: "calendar.auto_publish",
            target: ev.id,
            result: "ok",
          });
        }
      }
      if (ev.state === "published" && deliveryEnabled) {
        // Batch-imported events, unverified ("listed" / "tentative") and archived entries never trigger automatic bulk alerts
        if (ev.suppressBatchNotify === true) continue;
        if (ev.notifyEligible === false) continue;
        if (ev.sourceStatus && ev.sourceStatus !== "verified") continue;
        const dueMs = ev.dueAtUtc ? Date.parse(ev.dueAtUtc) : NaN;
        if (Number.isFinite(dueMs) && dueMs < nowMs) continue; // Do not send after deadline
        const recipients = resolveAudienceRecipients(ev, keysList);
        for (const rCode of recipients) {
          const mark = calendarData.marks[rCode]?.[ev.id];
          if (mark?.marked && !mark?.needsReconfirm) continue;
          const deliveryId = `${ev.id}|${ev.significantRevision}|${rCode}|in_app|0`;
          if (calendarData.deliveries.some((d) => d.id === deliveryId)) continue;
          calendarData.deliveries.push({
            id: deliveryId,
            eventId: ev.id,
            significantRevision: ev.significantRevision,
            recipientCode: rCode,
            channel: "in_app",
            offsetMinutes: 0,
            status: "sent",
            createdAt: new Date(nowMs).toISOString(),
            sentAt: new Date(nowMs).toISOString(),
            readAt: null,
            title: ev.title,
            type: ev.type,
            localDate: ev.localDate,
            timeStr: ev.timeStr,
            dueAtUtc: ev.dueAtUtc,
            state: ev.state,
          });
          enqueued++;
          sent++;
          dirty.calendar = true;
        }
      }
    }

    if (dirty.calendar) flushSync();
    return { promoted, enqueued, sent, checkedAt: new Date(nowMs).toISOString() };
  }

  function createSchoolEvent(actor, payload, keysList) {
    const scope = getRecordAdminScope(actor);
    const title = typeof payload.title === "string" ? payload.title.trim().slice(0, 120) : "";
    if (!title) return { ok: false, status: 400, error: "Укажите название события" };
    const type = VALID_EVENT_TYPES.has(Number(payload.type)) ? Number(payload.type) : 0;
    const allDay = Boolean(payload.allDay);
    const localDate = String(payload.localDate || "").trim();
    const timeStr = allDay ? "00:00" : String(payload.timeStr || "18:00").trim();
    const sourceTimezone = isValidTimezone(payload.sourceTimezone) ? payload.sourceTimezone.trim() : DEFAULT_TIMEZONE;
    const dueMs = allDay
      ? startOfLocalDayUtc(localDate, sourceTimezone)
      : localDateTimeToUtcMs(localDate, timeStr, sourceTimezone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate) || !Number.isFinite(dueMs)) {
      return { ok: false, status: 400, error: "Некорректная дата или время события" };
    }
    let sourceUrl = "";
    if (typeof payload.sourceUrl === "string" && payload.sourceUrl.trim()) {
      sourceUrl = sanitizeHttpsUrl(payload.sourceUrl);
      if (!sourceUrl) {
        return { ok: false, status: 400, error: "Ссылка на источник должна начинаться с https://" };
      }
    }
    const audCheck = validateSchoolEventAudience(payload.audience || { all: scope.allSchool, grades: scope.allowedGrades, tracks: scope.allowedTracks }, scope);
    if (!audCheck.ok) return { ok: false, status: audCheck.status || 400, error: audCheck.error };

    const nowIso = new Date().toISOString();
    const ev = {
      id: `sch-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      scope: "school",
      schoolId: scope.schoolId,
      authorCode: actor.code,
      authorName: actor.label || "Администратор",
      type,
      olympiad: typeof payload.olympiad === "string" ? payload.olympiad.trim().slice(0, 80) : "",
      stage: typeof payload.stage === "string" ? payload.stage.trim().slice(0, 80) : "",
      title,
      note: typeof payload.note === "string" ? payload.note.trim().slice(0, 1200) : "",
      sourceUrl,
      verifiedAt: payload.verified ? nowIso : null,
      verifiedBy: payload.verified ? (actor.label || actor.code) : "",
      sourceTimezone,
      allDay,
      localDate,
      timeStr,
      dueAtUtc: new Date(dueMs).toISOString(),
      durationMinutes: Math.max(15, Math.min(24 * 60, Number(payload.durationMinutes || 60))),
      audience: audCheck.audience,
      state: "draft",
      publishAt: null,
      revision: 1,
      significantRevision: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      revisions: [
        {
          revision: 1,
          at: nowIso,
          actor: actor.label || actor.code,
          action: "created_draft",
          summary: `Создан черновик «${title}» (${localDate})`,
        },
      ],
    };

    calendarData.schoolEvents.push(ev);
    dirty.calendar = true;
    flushSync();
    appendAudit({ actorCode: actor.code, actorRole: actor.role, action: "calendar.create", target: ev.id });
    const recipientCount = resolveAudienceRecipients(ev, keysList).length;
    return { ok: true, event: ev, recipientCount };
  }

  function updateSchoolEvent(actor, eventId, payload, keysList) {
    const scope = getRecordAdminScope(actor);
    const idx = calendarData.schoolEvents.findIndex((e) => e.id === eventId && e.schoolId === scope.schoolId);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    const ev = calendarData.schoolEvents[idx];

    if (payload.expectedRevision !== undefined && Number(payload.expectedRevision) !== ev.revision) {
      return {
        ok: false,
        status: 409,
        error: "Событие уже изменено другим редактором. Обновите версию.",
        serverEvent: ev,
      };
    }

    const next = {
      ...ev,
      revisions: [...(ev.revisions || [])],
      manualEditedFields: Array.isArray(ev.manualEditedFields) ? [...ev.manualEditedFields] : [],
    };
    const markManual = (k) => {
      if (!next.manualEditedFields.includes(k)) next.manualEditedFields.push(k);
    };
    const isSignificant =
      Boolean(payload.significantChange) ||
      (payload.localDate !== undefined && payload.localDate !== ev.localDate) ||
      (payload.timeStr !== undefined && payload.timeStr !== ev.timeStr) ||
      (payload.allDay !== undefined && Boolean(payload.allDay) !== Boolean(ev.allDay)) ||
      (payload.sourceTimezone !== undefined && payload.sourceTimezone !== ev.sourceTimezone);

    if (typeof payload.title === "string" && payload.title.trim()) {
      if (payload.title.trim() !== ev.title) markManual("title");
      next.title = payload.title.trim().slice(0, 120);
    }
    if (typeof payload.olympiad === "string") {
      if (payload.olympiad.trim() !== (ev.olympiad || "")) markManual("olympiad");
      next.olympiad = payload.olympiad.trim().slice(0, 80);
    }
    if (typeof payload.stage === "string") {
      if (payload.stage.trim() !== (ev.stage || "")) markManual("stage");
      next.stage = payload.stage.trim().slice(0, 80);
    }
    if (typeof payload.note === "string") {
      const cleaned = payload.note.trim().slice(0, 1200);
      if (cleaned !== (ev.note || "")) {
        markManual("note");
        next.studentNote = cleaned;
      }
      next.note = cleaned;
    }
    if (payload.type !== undefined && VALID_EVENT_TYPES.has(Number(payload.type))) {
      if (Number(payload.type) !== Number(ev.type)) markManual("type");
      next.type = Number(payload.type);
    }
    if (typeof payload.sourceUrl === "string") {
      if (!payload.sourceUrl.trim()) {
        if (ev.sourceUrl) markManual("sourceUrl");
        next.sourceUrl = "";
      } else {
        const clean = sanitizeHttpsUrl(payload.sourceUrl);
        if (!clean) return { ok: false, status: 400, error: "Ссылка должна начинаться с https://" };
        if (clean !== (ev.sourceUrl || "")) markManual("sourceUrl");
        next.sourceUrl = clean;
      }
    }
    if (payload.allDay !== undefined) {
      if (Boolean(payload.allDay) !== Boolean(ev.allDay)) markManual("allDay");
      next.allDay = Boolean(payload.allDay);
    }
    if (payload.localDate !== undefined) {
      const nextDate = String(payload.localDate).trim();
      if (nextDate !== ev.localDate) {
        markManual("localDate");
        markManual("startDate");
        markManual("endDateInclusive");
        markManual("actionDate");
        next.startDate = nextDate;
        next.endDateInclusive = nextDate;
        next.actionDate = nextDate;
      }
      next.localDate = nextDate;
    }
    if (payload.timeStr !== undefined) {
      const nextTime = next.allDay ? "" : String(payload.timeStr).trim();
      if (nextTime !== (ev.timeStr || "")) markManual("timeStr");
      next.timeStr = nextTime;
    }
    if (payload.sourceTimezone !== undefined && isValidTimezone(payload.sourceTimezone)) {
      if (payload.sourceTimezone.trim() !== ev.sourceTimezone) markManual("sourceTimezone");
      next.sourceTimezone = payload.sourceTimezone.trim();
    }
    if (payload.verified === true) {
      next.verifiedAt = new Date().toISOString();
      next.verifiedBy = actor.label || actor.code;
    }
    if (payload.audience !== undefined) {
      const audCheck = validateSchoolEventAudience(payload.audience, scope);
      if (!audCheck.ok) return { ok: false, status: audCheck.status || 400, error: audCheck.error };
      next.audience = audCheck.audience;
    }

    const dueMs = next.allDay
      ? startOfLocalDayUtc(next.localDate, next.sourceTimezone)
      : localDateTimeToUtcMs(next.localDate, next.timeStr, next.sourceTimezone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.localDate) || !Number.isFinite(dueMs)) {
      return { ok: false, status: 400, error: "Некорректная дата или время события" };
    }
    next.dueAtUtc = new Date(dueMs).toISOString();
    next.revision = ev.revision + 1;
    if (isSignificant) {
      next.significantRevision = ev.significantRevision + 1;
      // Preserve student's old mark with context and flag needsReconfirm
      for (const userCode of Object.keys(calendarData.marks)) {
        const m = calendarData.marks[userCode]?.[ev.id];
        if (m?.marked) {
          m.needsReconfirm = true;
          m.previousLocalDate = ev.localDate;
          m.previousTimeStr = ev.timeStr;
        }
      }
    }
    const nowIso = new Date().toISOString();
    next.updatedAt = nowIso;
    next.revisions.push({
      revision: next.revision,
      at: nowIso,
      actor: actor.label || actor.code,
      action: isSignificant ? "rescheduled" : "edited",
      summary: isSignificant
        ? `Перенос срока: ${ev.localDate} ${ev.timeStr} → ${next.localDate} ${next.timeStr}`
        : "Редактирование описания / опечатки",
    });

    calendarData.schoolEvents[idx] = next;
    dirty.calendar = true;
    flushSync();
    appendAudit({
      actorCode: actor.code,
      actorRole: actor.role,
      action: isSignificant ? "calendar.reschedule" : "calendar.edit",
      target: ev.id,
      meta: { revision: next.revision, significantRevision: next.significantRevision },
    });
    return {
      ok: true,
      event: next,
      recipientCount: resolveAudienceRecipients(next, keysList).length,
    };
  }

  function publishSchoolEvent(actor, eventId, payload, keysList, opts = {}) {
    const scope = getRecordAdminScope(actor);
    const idx = calendarData.schoolEvents.findIndex((e) => e.id === eventId && e.schoolId === scope.schoolId);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    const ev = calendarData.schoolEvents[idx];
    const audCheck = validateSchoolEventAudience(ev.audience, scope);
    if (!audCheck.ok) return { ok: false, status: audCheck.status || 403, error: audCheck.error };
    if (!ev.verifiedAt && payload.confirmVerified !== true) {
      return { ok: false, status: 400, error: "Подтвердите проверку даты и источника ответственным перед публикацией" };
    }
    if (ev.type !== 3 && !ev.sourceUrl && payload.allowNoSource !== true) {
      return { ok: false, status: 400, error: "Для официального события олимпиады укажите проверенный HTTPS-источник" };
    }

    const nowMs = opts.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let publishAtMs = nowMs;
    if (payload.publishAt) {
      const parsed = Date.parse(String(payload.publishAt));
      if (!Number.isFinite(parsed)) return { ok: false, status: 400, error: "Некорректная дата публикации" };
      publishAtMs = parsed;
    }
    const isFuture = publishAtMs > nowMs + 1000;
    const next = {
      ...ev,
      verifiedAt: ev.verifiedAt || nowIso,
      verifiedBy: ev.verifiedBy || actor.label || actor.code,
      state: isFuture ? "scheduled" : "published",
      publishAt: new Date(publishAtMs).toISOString(),
      revision: ev.revision + 1,
      updatedAt: nowIso,
      revisions: [
        ...(ev.revisions || []),
        {
          revision: ev.revision + 1,
          at: nowIso,
          actor: actor.label || actor.code,
          action: isFuture ? "scheduled" : "published",
          summary: isFuture
            ? `Запланирована публикация на ${new Date(publishAtMs).toISOString()}`
            : "Опубликовано для выбранной аудитории",
        },
      ],
    };
    calendarData.schoolEvents[idx] = next;
    dirty.calendar = true;
    flushSync();

    if (!isFuture) {
      runCalendarTick(keysList, nowMs, { deliveryEnabled: opts.deliveryEnabled !== false });
    }
    appendAudit({
      actorCode: actor.code,
      actorRole: actor.role,
      action: isFuture ? "calendar.schedule" : "calendar.publish",
      target: ev.id,
    });
    return { ok: true, event: next, recipientCount: resolveAudienceRecipients(next, keysList).length };
  }

  function changeSchoolEventState(actor, eventId, targetState, expectedRevision) {
    const scope = getRecordAdminScope(actor);
    const idx = calendarData.schoolEvents.findIndex((e) => e.id === eventId && e.schoolId === scope.schoolId);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    const ev = calendarData.schoolEvents[idx];
    if (expectedRevision !== undefined && Number(expectedRevision) !== ev.revision) {
      return { ok: false, status: 409, error: "Конфликт версии", serverEvent: ev };
    }
    const nowIso = new Date().toISOString();
    const next = {
      ...ev,
      state: targetState,
      revision: ev.revision + 1,
      updatedAt: nowIso,
      revisions: [
        ...(ev.revisions || []),
        {
          revision: ev.revision + 1,
          at: nowIso,
          actor: actor.label || actor.code,
          action: targetState,
          summary: targetState === "cancelled" ? "Событие отменено" : "Перенесено в архив",
        },
      ],
    };
    calendarData.schoolEvents[idx] = next;
    if (targetState === "cancelled") {
      // Mark pending/future deliveries as cancelled while keeping history
      for (const d of calendarData.deliveries) {
        if (d.eventId === ev.id) d.state = "cancelled";
      }
    }
    dirty.calendar = true;
    flushSync();
    appendAudit({
      actorCode: actor.code,
      actorRole: actor.role,
      action: `calendar.${targetState}`,
      target: ev.id,
    });
    return { ok: true, event: next };
  }

  function duplicateSchoolEvent(actor, eventId, keysList) {
    const scope = getRecordAdminScope(actor);
    const ev = calendarData.schoolEvents.find((e) => e.id === eventId && e.schoolId === scope.schoolId);
    if (!ev) return { ok: false, status: 404, error: "Событие не найдено" };
    const nowIso = new Date().toISOString();
    const copy = {
      ...JSON.parse(JSON.stringify(ev)),
      id: `sch-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      title: `${ev.title} (копия)`,
      state: "draft",
      publishAt: null,
      verifiedAt: null,
      verifiedBy: "",
      revision: 1,
      significantRevision: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      revisions: [
        { revision: 1, at: nowIso, actor: actor.label || actor.code, action: "duplicated", summary: `Копия из ${ev.id}` },
      ],
    };
    calendarData.schoolEvents.push(copy);
    dirty.calendar = true;
    flushSync();
    appendAudit({ actorCode: actor.code, actorRole: actor.role, action: "calendar.duplicate", target: copy.id });
    return { ok: true, event: copy, recipientCount: resolveAudienceRecipients(copy, keysList).length };
  }

  function getAdminCalendarEvents(actor, keysList) {
    const scope = getRecordAdminScope(actor);
    return calendarData.schoolEvents
      .filter((ev) => ev.schoolId === scope.schoolId)
      .sort((a, b) => (a.dueAtUtc || a.localDate).localeCompare(b.dueAtUtc || b.localDate))
      .map((ev) => {
        const recipients = resolveAudienceRecipients(ev, keysList);
        const evDeliveries = calendarData.deliveries.filter(
          (d) => d.eventId === ev.id && d.significantRevision === ev.significantRevision
        );
        const sentCount = evDeliveries.filter((d) => d.status === "sent").length;
        const failedCount = evDeliveries.filter((d) => d.status === "failed").length;
        const readCount = evDeliveries.filter((d) => Boolean(d.readAt)).length;
        let markedCount = 0;
        for (const rCode of recipients) {
          if (calendarData.marks[rCode]?.[ev.id]?.marked) markedCount++;
        }
        return {
          ...ev,
          stats: {
            recipients: recipients.length,
            sent: sentCount,
            failed: failedCount,
            read: readCount,
            marked: markedCount,
          },
        };
      });
  }

  function createPrivateEvent(ownerCode, payload, timezone = DEFAULT_TIMEZONE) {
    const title = typeof payload.title === "string" ? payload.title.trim().slice(0, 80) : "";
    if (!title) return { ok: false, status: 400, error: "Укажите название события" };
    const type = VALID_EVENT_TYPES.has(Number(payload.type)) ? Number(payload.type) : 0;
    const allDay = Boolean(payload.allDay);
    const localDate = String(payload.localDate || "").trim();
    const timeStr = allDay ? "00:00" : String(payload.timeStr || "18:00").trim();
    const tz = isValidTimezone(payload.sourceTimezone) ? payload.sourceTimezone.trim() : timezone;
    const dueMs = allDay ? startOfLocalDayUtc(localDate, tz) : localDateTimeToUtcMs(localDate, timeStr, tz);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate) || !Number.isFinite(dueMs)) {
      return { ok: false, status: 400, error: "Некорректная дата или время" };
    }
    const nowIso = new Date().toISOString();
    const ev = {
      id: `prv-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      scope: "private",
      owner: ownerCode,
      type,
      title,
      note: typeof payload.note === "string" ? payload.note.trim().slice(0, 600) : "",
      allDay,
      localDate,
      timeStr,
      sourceTimezone: tz,
      dueAtUtc: new Date(dueMs).toISOString(),
      alertMinutes: Math.max(0, Math.min(10080, Number(payload.alertMinutes ?? 1440))),
      done: false,
      deleted: false,
      revision: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    calendarData.privateEvents.push(ev);
    dirty.calendar = true;
    flushSync();
    return { ok: true, event: ev };
  }

  function updatePrivateEvent(ownerCode, eventId, payload) {
    const idx = calendarData.privateEvents.findIndex((e) => e.id === eventId && !e.deleted);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    const ev = calendarData.privateEvents[idx];
    if (ev.owner !== ownerCode) return { ok: false, status: 403, error: "Доступ запрещён" };
    const next = { ...ev };
    if (typeof payload.title === "string" && payload.title.trim()) next.title = payload.title.trim().slice(0, 80);
    if (typeof payload.note === "string") next.note = payload.note.trim().slice(0, 600);
    if (payload.type !== undefined && VALID_EVENT_TYPES.has(Number(payload.type))) next.type = Number(payload.type);
    if (payload.allDay !== undefined) next.allDay = Boolean(payload.allDay);
    if (payload.localDate !== undefined) next.localDate = String(payload.localDate).trim();
    if (payload.timeStr !== undefined) next.timeStr = next.allDay ? "00:00" : String(payload.timeStr).trim();
    if (payload.sourceTimezone && isValidTimezone(payload.sourceTimezone)) next.sourceTimezone = payload.sourceTimezone;
    if (payload.alertMinutes !== undefined) next.alertMinutes = Math.max(0, Math.min(10080, Number(payload.alertMinutes)));
    if (typeof payload.done === "boolean") next.done = payload.done;
    const dueMs = next.allDay
      ? startOfLocalDayUtc(next.localDate, next.sourceTimezone)
      : localDateTimeToUtcMs(next.localDate, next.timeStr, next.sourceTimezone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.localDate) || !Number.isFinite(dueMs)) {
      return { ok: false, status: 400, error: "Некорректная дата или время" };
    }
    next.dueAtUtc = new Date(dueMs).toISOString();
    next.revision = (ev.revision || 1) + 1;
    next.updatedAt = new Date().toISOString();
    calendarData.privateEvents[idx] = next;
    dirty.calendar = true;
    flushSync();
    return { ok: true, event: next };
  }

  function deletePrivateEvent(ownerCode, eventId) {
    const idx = calendarData.privateEvents.findIndex((e) => e.id === eventId && !e.deleted);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    if (calendarData.privateEvents[idx].owner !== ownerCode) return { ok: false, status: 403, error: "Доступ запрещён" };
    calendarData.privateEvents[idx] = {
      ...calendarData.privateEvents[idx],
      deleted: true,
      updatedAt: new Date().toISOString(),
    };
    dirty.calendar = true;
    flushSync();
    return { ok: true };
  }

  function setSchoolEventMark(userRecord, eventId, payload) {
    const schoolId = userRecord.schoolId || DEFAULT_SCHOOL_ID;
    const ev = calendarData.schoolEvents.find((e) => e.id === eventId && e.schoolId === schoolId);
    if (!ev) return { ok: false, status: 404, error: "Событие не найдено" };
    if (ev.state !== "published" && ev.state !== "cancelled" && !(ev.state === "archived" && ev.externalNamespace === CALENDAR_NAMESPACE)) {
      return { ok: false, status: 403, error: "Событие недоступно" };
    }
    if (!calendarData.marks[userRecord.code]) calendarData.marks[userRecord.code] = {};
    const prev = calendarData.marks[userRecord.code][eventId] || {};
    const marked = typeof payload.marked === "boolean" ? payload.marked : Boolean(prev.marked);
    calendarData.marks[userRecord.code][eventId] = {
      marked,
      revision: ev.revision,
      significantRevision: ev.significantRevision,
      markedAt: marked ? new Date().toISOString() : null,
      needsReconfirm: false,
      alertMinutes: payload.alertMinutes !== undefined ? Math.max(0, Math.min(10080, Number(payload.alertMinutes))) : (prev.alertMinutes ?? 1440),
    };
    dirty.calendar = true;
    flushSync();
    return { ok: true, mark: calendarData.marks[userRecord.code][eventId] };
  }

  function markNotificationsRead(userCode, ids) {
    const idSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
    let changed = 0;
    const nowIso = new Date().toISOString();
    for (const d of calendarData.deliveries) {
      if (d.recipientCode === userCode && !d.readAt && (!idSet || idSet.has(d.id))) {
        d.readAt = nowIso;
        changed++;
      }
    }
    if (changed > 0) {
      dirty.calendar = true;
      scheduleFlush();
    }
    return { ok: true, marked: changed };
  }

  function getEventForIcsExport(userRecord, eventId) {
    const priv = calendarData.privateEvents.find((e) => e.id === eventId && !e.deleted);
    if (priv) {
      if (priv.owner !== userRecord.code) return { ok: false, status: 403, error: "Доступ запрещён" };
      return { ok: true, event: priv };
    }
    const school = calendarData.schoolEvents.find((e) => e.id === eventId);
    if (!school) return { ok: false, status: 404, error: "Событие не найдено" };
    const profile = getProfile(userRecord.code, userRecord.label);
    const viewer = {
      id: userRecord.code,
      schoolId: userRecord.schoolId || DEFAULT_SCHOOL_ID,
      grade: profile.grade || "",
      tracks: Array.isArray(userRecord.access?.allowedTracks) ? userRecord.access.allowedTracks : ALL_TRACKS,
    };
    const isAdmin = userRecord.role === "root_admin" || userRecord.role === "admin";
    if (!isAdmin && !isEventVisible(school, viewer, Date.now())) {
      return { ok: false, status: 403, error: "Доступ запрещён" };
    }
    return { ok: true, event: school };
  }

  // ==================== TICKETS (ESCALATED SUPPORT ONLY) ====================

  function ensureEscalatedTicket({ code, displayName, label, context, contextMeta, reason, messageId }) {
    const nowIso = new Date().toISOString();
    const existing = ticketsData.tickets[code];
    if (existing) {
      if (messageId && Array.isArray(existing.escalationMsgIds) && existing.escalationMsgIds.includes(messageId)) {
        return existing;
      }
      if (existing.status === "closed") {
        existing.status = "new";
        existing.escalatedAt = nowIso;
      }
      if (context) existing.context = String(context).slice(0, 200);
      if (contextMeta) existing.contextMeta = contextMeta;
      existing.updatedAt = nowIso;
      if (messageId) {
        existing.escalationMsgIds = [...(existing.escalationMsgIds || []), messageId].slice(-50);
      }
      dirty.tickets = true;
      scheduleFlush();
      return existing;
    }
    const ticket = {
      code,
      displayName: displayName || label || "Ученик",
      label: label || "",
      status: "new",
      assigneeCode: null,
      assigneeName: null,
      escalatedAt: nowIso,
      updatedAt: nowIso,
      closedAt: null,
      context: context ? String(context).slice(0, 200) : "",
      contextMeta: contextMeta || null,
      reason: reason || "student_request",
      escalationMsgIds: messageId ? [messageId] : [],
      replyIds: [],
    };
    ticketsData.tickets[code] = ticket;
    dirty.tickets = true;
    scheduleFlush();
    return ticket;
  }

  function updateTicket(actor, code, patch) {
    const t = ticketsData.tickets[code];
    if (!t) return { ok: false, status: 404, error: "Обращение не найдено" };
    const nowIso = new Date().toISOString();
    if (patch.status && ["new", "in_progress", "closed"].includes(patch.status)) {
      t.status = patch.status;
      t.closedAt = patch.status === "closed" ? nowIso : null;
    }
    if (patch.assignSelf === true) {
      t.assigneeCode = actor.code;
      t.assigneeName = actor.label || "Администратор";
      if (t.status === "new") t.status = "in_progress";
    } else if (patch.assigneeCode === null) {
      t.assigneeCode = null;
      t.assigneeName = null;
    }
    t.updatedAt = nowIso;
    dirty.tickets = true;
    flushSync();
    appendAudit({ actorCode: actor.code, actorRole: actor.role, action: "ticket.update", target: code, meta: { status: t.status } });
    return { ok: true, ticket: t };
  }

  function hasTicketReplyId(code, replyId) {
    if (!replyId) return false;
    const t = ticketsData.tickets[code];
    return Boolean(t && Array.isArray(t.replyIds) && t.replyIds.includes(replyId));
  }

  function recordTicketReplyId(code, replyId) {
    const t = ticketsData.tickets[code];
    if (!t || !replyId) return;
    t.replyIds = [...(t.replyIds || []), replyId].slice(-100);
    t.updatedAt = new Date().toISOString();
    if (t.status === "new") t.status = "in_progress";
    dirty.tickets = true;
    flushSync();
  }

  function listTickets(chatsStore, statusFilter = "all") {
    const out = [];
    for (const t of Object.values(ticketsData.tickets)) {
      if (statusFilter !== "all" && t.status !== statusFilter) continue;
      const thread = chatsStore[t.code];
      const allMsgs = Array.isArray(thread?.messages) ? thread.messages : [];
      // Privacy boundary: expose messages strictly belonging to escalated context or since escalation (or admin replies)
      const escMs = Date.parse(t.escalatedAt || "") || 0;
      const safeMsgs = allMsgs.filter(
        (m) => m.sender === "admin" || m.escalated === true || (Date.parse(m.at || "") || 0) >= escMs - 60_000
      );
      const waitMinutes = t.status === "closed" ? 0 : Math.max(0, Math.floor((Date.now() - escMs) / 60_000));
      out.push({
        ...t,
        waitMinutes,
        unreadByAdmin: Number(thread?.unreadByAdmin || 0),
        messages: safeMsgs.slice(-40),
      });
    }
    return out.sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
  }

  // ==================== SYSTEM HEALTH ====================

  function getSystemHealth(opts = {}) {
    const now = Date.now();
    const cutoff = now - TELEMETRY_WINDOW_MS;
    const labels = {
      api: "API сервера",
      sync: "Синхронизация прогресса",
      bank: "Банк задач",
      ai: "ИИ-помощник",
      calendar: "Календарь",
    };
    const services = Object.entries(telemetryBuckets).map(([key, arr]) => {
      const recent = arr.filter((x) => x.at >= cutoff);
      const fault = getActiveFault(key);
      if (recent.length === 0 && !fault) {
        return {
          key,
          label: labels[key],
          status: "no_data",
          requests: 0,
          errorRate: null,
          timeoutRate: null,
          p95Ms: null,
          lastError: null,
          lastSuccessAt: null,
        };
      }
      const errors = recent.filter((x) => x.status >= 500 || x.timeout);
      const timeouts = recent.filter((x) => x.timeout);
      const errorRate = recent.length ? errors.length / recent.length : fault ? 1 : 0;
      const timeoutRate = recent.length ? timeouts.length / recent.length : 0;
      const p95Ms = computeP95(recent.map((x) => x.ms));
      const lastErr = errors.length > 0 ? errors[errors.length - 1] : null;
      const successes = recent.filter((x) => x.status < 400);
      const lastSuccessAt = successes.length > 0 ? new Date(successes[successes.length - 1].at).toISOString() : null;
      let status = "ok";
      if (fault || (recent.length >= 3 && errorRate >= 0.25) || (errors.length >= 1 && recent.length < 3)) {
        status = "degraded";
      }
      if (fault || (recent.length >= 3 && errorRate >= 0.5)) {
        status = "error";
      }
      return {
        key,
        label: labels[key],
        status,
        requests: recent.length,
        errorRate: Math.round(errorRate * 1000) / 10,
        timeoutRate: Math.round(timeoutRate * 1000) / 10,
        p95Ms,
        lastError: fault
          ? { code: fault.code, status: fault.status, at: new Date(now).toISOString() }
          : lastErr
          ? { code: lastErr.errorCode || `HTTP_${lastErr.status}`, status: lastErr.status, at: new Date(lastErr.at).toISOString(), reqId: lastErr.reqId }
          : null,
        lastSuccessAt,
      };
    });

    const pendingDeliveries = calendarData.deliveries.filter((d) => d.status === "queued");
    const failedDeliveries = calendarData.deliveries.filter((d) => d.status === "failed");
    const oldestPendingMs = pendingDeliveries.length
      ? Math.max(0, now - Math.min(...pendingDeliveries.map((d) => Date.parse(d.createdAt) || now)))
      : 0;

    return {
      schemaVersion: SCHEMA_VERSION,
      serverTime: new Date(now).toISOString(),
      windowMinutes: 15,
      lastSyncAt,
      queues: {
        pendingDeliveries: pendingDeliveries.length,
        failedDeliveries: failedDeliveries.length,
        oldestPendingAgeSec: Math.round(oldestPendingMs / 1000),
      },
      services,
      flags: {
        analyticsEnabled: opts.analyticsEnabled !== false,
        calendarEnabled: opts.calendarEnabled !== false,
        deliveryEnabled: opts.deliveryEnabled !== false,
      },
      audit: auditData.entries.slice(-50).reverse(),
    };
  }

  const importHelpers = { startOfLocalDayUtc, localDateTimeToUtcMs };

  function previewCalendarImport(pkg, opts = {}) {
    return runPlanCalendarImport(calendarData, pkg, {
      schoolId: opts.schoolId || DEFAULT_SCHOOL_ID,
      todayStr: opts.todayStr || getTodayDateStr("Europe/Moscow"),
      helpers: importHelpers,
    });
  }

  function applyCalendarImport(pkg, opts = {}) {
    const res = runApplyCalendarImport(calendarData, pkg, {
      schoolId: opts.schoolId || DEFAULT_SCHOOL_ID,
      todayStr: opts.todayStr || getTodayDateStr("Europe/Moscow"),
      actor: opts.actor,
      dryRun: Boolean(opts.dryRun),
      migrationKey: opts.migrationKey,
      dataStoreDir,
      helpers: importHelpers,
    });
    if (res.ok && !opts.dryRun) {
      dirty.calendar = true;
      flushSync();
      appendAudit({
        actorCode: opts.actor?.code || "system",
        actorRole: opts.actor?.role || "system",
        action: "calendar.import_apply",
        target: res.batchId,
        meta: res.summary,
      });
    }
    return res;
  }

  function rollbackCalendarBatch(batchId, actorLabel = "admin") {
    const res = runRollbackCalendarBatch(calendarData, batchId, actorLabel);
    if (res.ok) {
      dirty.calendar = true;
      flushSync();
      appendAudit({
        actorCode: actorLabel,
        actorRole: "admin",
        action: "calendar.import_rollback",
        target: batchId,
        meta: { removed: res.removed, restored: res.restored, keptManual: res.keptManual },
      });
    }
    return res;
  }

  function resolveCalendarConflict(actor, eventId, resolution) {
    const scope = getRecordAdminScope(actor);
    const conflict = (calendarData.conflicts || []).find((c) => c.eventId === eventId && c.status === "open");
    if (!conflict) return { ok: false, status: 404, error: "Открытый конфликт не найден" };
    const idx = calendarData.schoolEvents.findIndex((e) => e.id === eventId && e.schoolId === scope.schoolId);
    if (idx === -1) return { ok: false, status: 404, error: "Событие не найдено" };
    const ev = calendarData.schoolEvents[idx];
    const nowIso = new Date().toISOString();
    if (resolution === "accept_incoming" && conflict.incomingFull) {
      const inc = conflict.incomingFull;
      Object.assign(ev, {
        ...inc,
        id: ev.id,
        scope: "school",
        schoolId: ev.schoolId,
        manualEditedFields: [],
        suppressBatchNotify: true,
        revision: (ev.revision || 1) + 1,
        significantRevision: (ev.significantRevision || 1) + 1,
        updatedAt: nowIso,
        revisions: [
          ...(ev.revisions || []),
          { revision: (ev.revision || 1) + 1, at: nowIso, actor: actor.label || actor.code, action: "conflict_accepted", summary: "Принято значение из импорта" },
        ],
      });
    } else {
      // Keep manual edit, update snapshot so same version does not re-flag
      if (conflict.incomingFull?.importedSnapshot) {
        ev.importedSnapshot = conflict.incomingFull.importedSnapshot;
      }
      ev.updatedAt = nowIso;
    }
    conflict.status = resolution === "accept_incoming" ? "accepted" : "kept_manual";
    conflict.resolvedAt = nowIso;
    conflict.resolvedBy = actor.label || actor.code;
    dirty.calendar = true;
    flushSync();
    appendAudit({
      actorCode: actor.code,
      actorRole: actor.role,
      action: `calendar.conflict_${conflict.status}`,
      target: eventId,
    });
    return { ok: true, conflict, event: ev };
  }

  function ensureSeededCalendarMigration(sourceFilePath) {
    try {
      if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
        return { ok: false, skipped: true, reason: "source_missing" };
      }
      const pkg = JSON.parse(fs.readFileSync(sourceFilePath, "utf8"));
      const migrationKey = `${CALENDAR_NAMESPACE}:${pkg.season}:${pkg.asOf}`;
      const alreadyDone = (calendarData.importLog || []).some(
        (b) => b.migrationKey === migrationKey && !b.rolledBackAt
      );
      if (alreadyDone) {
        return { ok: true, skipped: true, reason: "already_migrated", migrationKey };
      }
      return applyCalendarImport(pkg, {
        actor: { code: "system:seed", role: "system", label: "Автоимпорт календаря Valent" },
        migrationKey,
        dryRun: false,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "seed_error" };
    }
  }

  function getAdminCalendarMeta() {
    return {
      scheduleMeta: calendarData.scheduleMeta || null,
      importLog: (calendarData.importLog || [])
        .slice(-20)
        .reverse()
        .map((b) => ({
          batchId: b.batchId,
          migrationKey: b.migrationKey,
          season: b.season,
          asOf: b.asOf,
          at: b.at,
          actor: b.actor,
          summary: b.summary,
          createdCount: (b.createdIds || []).length,
          linkedCount: (b.linkedPatches || []).length,
          updatedCount: (b.updatedPatches || []).length,
          rolledBackAt: b.rolledBackAt || null,
        })),
      conflicts: (calendarData.conflicts || [])
        .filter((c) => c.status === "open")
        .map(({ incomingFull, ...rest }) => rest),
    };
  }

  return {
    flushSync,
    recordTelemetry,
    setTestFault,
    getActiveFault,
    appendAudit,
    getProfile,
    updateProfile,
    recordFact,
    recordSessionHeartbeat,
    isUserOnlineByHeartbeat,
    getUserActiveMs,
    getUserFacts,
    buildStudentAnalytics,
    getEarnedAwardCodesSet,
    getEventsForUser,
    runCalendarTick,
    createSchoolEvent,
    updateSchoolEvent,
    publishSchoolEvent,
    changeSchoolEventState,
    duplicateSchoolEvent,
    getAdminCalendarEvents,
    previewCalendarImport,
    applyCalendarImport,
    rollbackCalendarBatch,
    resolveCalendarConflict,
    ensureSeededCalendarMigration,
    getAdminCalendarMeta,
    createPrivateEvent,
    updatePrivateEvent,
    deletePrivateEvent,
    setSchoolEventMark,
    markNotificationsRead,
    getEventForIcsExport,
    ensureEscalatedTicket,
    updateTicket,
    hasTicketReplyId,
    recordTicketReplyId,
    listTickets,
    getSystemHealth,
    resolveAudienceRecipients,
  };
}
