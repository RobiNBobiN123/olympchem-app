import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import {
  addDaysToDateStr,
  computeSummaryFromFacts,
  createControlStore,
  DEFAULT_SCHOOL_ID,
  DEFAULT_TIMEZONE,
  formatLocalDate,
  getRecordAdminScope,
  getRecordPermissions,
  isValidTimezone,
  sanitizeAdminScopeInput,
  sanitizePermissionsInput,
  startOfLocalDayUtc,
} from "./controlStore.mjs";
import { checkGoogleSheetsChemistry } from "./calendarImport.mjs";
import { buildEventIcs } from "./ics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const DATA_STORE_DIR = process.env.DATA_STORE_DIR
  ? path.resolve(process.env.DATA_STORE_DIR)
  : path.join(WEB_DIR, "data_store");
const SERVER_DATA_DIR = process.env.SERVER_DATA_DIR
  ? path.resolve(process.env.SERVER_DATA_DIR)
  : path.join(WEB_DIR, "server_data");

const KEYS_FILE = path.join(DATA_STORE_DIR, "auth_keys.json");
const PRESENCE_FILE = path.join(DATA_STORE_DIR, "presence.json");
const ACTIVITY_LOG_FILE = path.join(DATA_STORE_DIR, "activity_log.json");
const SUPPORT_CHATS_FILE = path.join(DATA_STORE_DIR, "support_chats.json");
const AI_CONFIG_FILE = path.join(DATA_STORE_DIR, "ai_config.json");
const AI_USAGE_FILE = path.join(DATA_STORE_DIR, "ai_usage.json");
const APK_RELEASES_DIR = path.join(DATA_STORE_DIR, "apk_releases");
const APK_LATEST_META_FILE = path.join(APK_RELEASES_DIR, "latest.json");
const APK_LATEST_BIN_FILE = path.join(APK_RELEASES_DIR, "olympchem-latest.apk");
const MEDIA_SECRET_FILE = path.join(DATA_STORE_DIR, "media_secret.key");
const CURRICULUM_FILE = path.join(SERVER_DATA_DIR, "curriculum.json");
const BACKUP_FILE = path.join(DATA_STORE_DIR, "curriculum.backup.json");
const REAL_PROBLEMS_FILE = path.join(SERVER_DATA_DIR, "real_problems.json");
const REAL_MEDIA_DIR = path.join(SERVER_DATA_DIR, "real_media");

export const ROOT_ADMIN_KEY = (process.env.ROOT_ADMIN_KEY || "KELIF-ROOT-2026-CHEM9")
  .trim()
  .toUpperCase();

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_BODY_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_APK_BYTES = 80 * 1024 * 1024; // 80 MB
const RATE_LIMIT_HOURLY = Math.max(1, Number(process.env.RATE_LIMIT_HOURLY || 45));
const RATE_LIMIT_DAILY = Math.max(1, Number(process.env.RATE_LIMIT_DAILY || 140));
const ONLINE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MEDIA_TOKEN_TTL_SEC = 30 * 60; // 30 minutes
const STAT_CHECK_INTERVAL_MS = 5000;

const ALL_TRACK_IDS = ["zero_munic", "vsosh_re", "vsosh_ze"];
const ALL_GRADES = ["8", "9", "10", "11"];

const DEFAULT_FULL_ACCESS = {
  presetId: "zero_vseros",
  allowedTracks: [...ALL_TRACK_IDS],
  allowedGrades: [...ALL_GRADES],
  bankQuick: true,
  bankReal: true,
  bankRealAll: true,
  trapsAccess: true,
  expiresAt: null,
};

const PRESET_PREFIX = {
  zero_munic: "KELIF-0M",
  munic_re: "KELIF-MR",
  re_ze: "KELIF-RZ",
  munic_ze: "KELIF-MZ",
  zero_vseros: "KELIF-ALL",
};

const ZW_CHARS = ["\u200B", "\u200C", "\u200D", "\uFEFF"];
const ZW_START = "\u2060\u2061";
const ZW_END = "\u2062\u2060";
const ZW_REGEX = /\u2060\u2061([\u200B\u200C\u200D\uFEFF]{24})\u2062\u2060/g;

const MEDIA_MIME = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

let cachedMediaSecret = "";

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeFileAtomic(targetPath, content) {
  ensureDir(path.dirname(targetPath));
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.writeFileSync(targetPath, content, "utf8");
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

function getMediaSecret() {
  if (cachedMediaSecret) return cachedMediaSecret;
  const fromEnv = (process.env.MEDIA_SECRET || "").trim();
  if (fromEnv) {
    cachedMediaSecret = fromEnv;
    return cachedMediaSecret;
  }
  ensureDir(DATA_STORE_DIR);
  if (fs.existsSync(MEDIA_SECRET_FILE)) {
    const raw = fs.readFileSync(MEDIA_SECRET_FILE, "utf8").trim();
    if (raw.length >= 16) {
      cachedMediaSecret = raw;
      return cachedMediaSecret;
    }
  }
  const fresh = crypto.randomBytes(32).toString("hex");
  writeFileAtomic(MEDIA_SECRET_FILE, fresh);
  cachedMediaSecret = fresh;
  return cachedMediaSecret;
}

// ==================== ACCESS HELPERS ====================

function sanitizeAccessConfig(raw, role = "user") {
  if (role === "root_admin" || role === "admin") {
    return {
      ...DEFAULT_FULL_ACCESS,
      allowedTracks: [...ALL_TRACK_IDS],
      allowedGrades: [...ALL_GRADES],
    };
  }
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_FULL_ACCESS,
      allowedTracks: [...ALL_TRACK_IDS],
      allowedGrades: [...ALL_GRADES],
    };
  }
  const validPresets = new Set(["zero_munic", "munic_re", "re_ze", "munic_ze", "zero_vseros", "custom"]);
  const presetId = validPresets.has(raw.presetId) ? raw.presetId : "custom";
  const allowedTracks = Array.isArray(raw.allowedTracks)
    ? raw.allowedTracks.filter((t) => ALL_TRACK_IDS.includes(t))
    : [...ALL_TRACK_IDS];
  const allowedGrades = Array.isArray(raw.allowedGrades)
    ? raw.allowedGrades.map(String).filter((g) => ALL_GRADES.includes(g))
    : [...ALL_GRADES];
  let expiresAt = null;
  if (typeof raw.expiresAt === "string" && raw.expiresAt.trim()) {
    const parsed = Date.parse(raw.expiresAt.trim());
    if (Number.isFinite(parsed)) {
      expiresAt = new Date(parsed).toISOString();
    }
  }
  return {
    presetId,
    allowedTracks: allowedTracks.length > 0 ? allowedTracks : ["vsosh_re"],
    allowedGrades: allowedGrades.length > 0 ? allowedGrades : [...ALL_GRADES],
    bankQuick: Boolean(raw.bankQuick),
    bankReal: Boolean(raw.bankReal),
    bankRealAll: Boolean(raw.bankReal) && Boolean(raw.bankRealAll),
    trapsAccess: raw.trapsAccess !== false,
    expiresAt,
  };
}

function isKeyExpired(record) {
  if (!record || record.role === "root_admin" || record.role === "admin") return false;
  const exp = record.access && record.access.expiresAt;
  if (!exp) return false;
  const ts = Date.parse(exp);
  return Number.isFinite(ts) && Date.now() > ts;
}

function isGradeAllowedServer(gradeLevel, access) {
  if (access.allowedGrades.length >= ALL_GRADES.length) return true;
  if (gradeLevel === undefined || gradeLevel === null || gradeLevel === "all" || gradeLevel === 0) {
    return true;
  }
  const str = String(gradeLevel);
  if (!ALL_GRADES.includes(str)) return true;
  return access.allowedGrades.includes(str);
}

function isQuickProblemAllowedServer(pb, access) {
  if (!access.bankQuick) return false;
  if (!isGradeAllowedServer(pb.gradeLevel, access)) return false;
  const tr = pb.trackId || "vsosh_re";
  if (access.allowedTracks.includes(tr)) return true;
  if (tr === "vsosh_re" && access.allowedTracks.includes("vsosh_ze")) {
    return true;
  }
  return false;
}

function isRealOlympiadAllowedServer(olympiadKey, access) {
  if (!access.bankReal) return false;
  if (access.bankRealAll) return true;
  if (olympiadKey === "vsosh_re") return access.allowedTracks.includes("vsosh_re");
  if (olympiadKey === "vsosh_ze") return access.allowedTracks.includes("vsosh_ze");
  if (olympiadKey === "vsesib_ze" || olympiadKey === "mosh_ze") {
    return access.allowedTracks.includes("vsosh_ze");
  }
  return false;
}

function isRealProblemAllowedServer(rp, access) {
  return isRealOlympiadAllowedServer(rp.olympiadKey, access) && isGradeAllowedServer(rp.grade, access);
}

// ==================== KEYS STORE ====================

function createRootAdminRecord() {
  return {
    code: ROOT_ADMIN_KEY,
    role: "root_admin",
    label: "Первоадмин (создатель)",
    maxUses: null,
    usedCount: 0,
    activations: [],
    createdAt: new Date().toISOString(),
    createdBy: "system",
    revoked: false,
  };
}

export function loadKeysStore() {
  ensureDir(DATA_STORE_DIR);
  let records = [];
  if (fs.existsSync(KEYS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(KEYS_FILE, "utf8"));
      if (Array.isArray(parsed)) {
        records = parsed;
      }
    } catch {
      records = [];
    }
  }

  let rootIdx = records.findIndex((r) => r && r.code === ROOT_ADMIN_KEY);
  let dirty = false;
  if (rootIdx === -1) {
    records.unshift(createRootAdminRecord());
    dirty = true;
  } else {
    const r = records[rootIdx];
    if (r.role !== "root_admin" || r.revoked) {
      records[rootIdx] = { ...r, role: "root_admin", revoked: false, maxUses: null };
      dirty = true;
    }
  }

  if (dirty || !fs.existsSync(KEYS_FILE)) {
    writeFileAtomic(KEYS_FILE, JSON.stringify(records, null, 2));
  }
  return records;
}

function saveKeysStore(records) {
  writeFileAtomic(KEYS_FILE, JSON.stringify(records, null, 2));
}

function randomChunk(len) {
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  }
  return out;
}

function generateUniqueCode(role, existingSet, presetId) {
  const prefix =
    role === "admin"
      ? "KELIF-ADM"
      : (presetId && PRESET_PREFIX[presetId]) || "KELIF-USR";
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = `${prefix}-${randomChunk(4)}-${randomChunk(4)}`;
    if (!existingSet.has(candidate)) {
      existingSet.add(candidate);
      return candidate;
    }
  }
  return `${prefix}-${randomChunk(4)}-${randomChunk(6)}`;
}

// ==================== CONTENT CACHES ====================

let curriculumCache = null;
let curriculumVersion = "none";
let curriculumMtimeMs = 0;
const lessonMap = new Map(); // lessonId -> { lesson, trackId, sectionId }
const quickProblemMap = new Map(); // problemId -> BankProblem

let realDatasetCache = null;
let realVersion = "none";
let realMtimeMs = 0;
const realProblemMap = new Map(); // number -> RealProblem

let lastStatCheckMs = 0;

function indexCurriculum(data) {
  lessonMap.clear();
  quickProblemMap.clear();
  if (!data || !Array.isArray(data.tracks)) return;
  for (const tr of data.tracks) {
    for (const sec of tr.sections || []) {
      for (const lesson of sec.lessons || []) {
        lessonMap.set(lesson.id, { lesson, trackId: tr.id, sectionId: sec.id });
      }
    }
  }
  for (const pb of data.problemBank || []) {
    quickProblemMap.set(pb.id, pb);
  }
}

function indexRealDataset(data) {
  realProblemMap.clear();
  if (!data || !Array.isArray(data.problems)) return;
  for (const rp of data.problems) {
    realProblemMap.set(Number(rp.id), rp);
  }
}

function loadCurriculumFromDisk() {
  if (!fs.existsSync(CURRICULUM_FILE)) {
    curriculumCache = null;
    curriculumVersion = "missing";
    curriculumMtimeMs = 0;
    lessonMap.clear();
    quickProblemMap.clear();
    return false;
  }
  const stat = fs.statSync(CURRICULUM_FILE);
  const buf = fs.readFileSync(CURRICULUM_FILE);
  const parsed = JSON.parse(buf.toString("utf8"));
  curriculumCache = parsed;
  curriculumMtimeMs = stat.mtimeMs;
  curriculumVersion = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);
  indexCurriculum(parsed);
  return true;
}

function loadRealFromDisk() {
  if (!fs.existsSync(REAL_PROBLEMS_FILE)) {
    realDatasetCache = null;
    realVersion = "missing";
    realMtimeMs = 0;
    realProblemMap.clear();
    return false;
  }
  const stat = fs.statSync(REAL_PROBLEMS_FILE);
  const buf = fs.readFileSync(REAL_PROBLEMS_FILE);
  const parsed = JSON.parse(buf.toString("utf8"));
  realDatasetCache = parsed;
  realMtimeMs = stat.mtimeMs;
  realVersion = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);
  indexRealDataset(parsed);
  return true;
}

export function reloadContentCaches() {
  const curOk = loadCurriculumFromDisk();
  const realOk = loadRealFromDisk();
  lastStatCheckMs = Date.now();
  return {
    curOk,
    realOk,
    curriculumVersion,
    realVersion,
    lessonsCount: lessonMap.size,
    quickCount: quickProblemMap.size,
    realCount: realProblemMap.size,
  };
}

function ensureFreshContent() {
  const now = Date.now();
  if (curriculumCache && now - lastStatCheckMs < STAT_CHECK_INTERVAL_MS) {
    return;
  }
  lastStatCheckMs = now;
  try {
    if (fs.existsSync(CURRICULUM_FILE)) {
      const mtime = fs.statSync(CURRICULUM_FILE).mtimeMs;
      if (!curriculumCache || mtime !== curriculumMtimeMs) {
        loadCurriculumFromDisk();
      }
    }
  } catch {
    // ignore stat/reload transient error
  }
  try {
    if (fs.existsSync(REAL_PROBLEMS_FILE)) {
      const mtime = fs.statSync(REAL_PROBLEMS_FILE).mtimeMs;
      if (!realDatasetCache || mtime !== realMtimeMs) {
        loadRealFromDisk();
      }
    }
  } catch {
    // ignore stat/reload transient error
  }
}

export function getServerStatsSummary() {
  ensureFreshContent();
  return {
    curriculumVersion,
    realVersion,
    lessonsCount: lessonMap.size,
    quickCount: quickProblemMap.size,
    realCount: realProblemMap.size,
  };
}

// ==================== WATERMARKING ====================

function encodeKeyTag(code) {
  const digest = crypto.createHmac("sha256", getMediaSecret()).update(code).digest();
  let bits = "";
  for (let i = 0; i < 6; i++) {
    const b = digest[i];
    bits += ZW_CHARS[(b >> 6) & 3];
    bits += ZW_CHARS[(b >> 4) & 3];
    bits += ZW_CHARS[(b >> 2) & 3];
    bits += ZW_CHARS[b & 3];
  }
  return `${ZW_START}${bits}${ZW_END}`;
}

function injectWatermarkIntoProse(text, code) {
  if (typeof text !== "string" || !text.trim()) return text;
  const tag = encodeKeyTag(code);
  const parts = text.split(/(\$\$[\s\S]+?\$\$|\$(?!\$)(?:\\.|[^$\n])+?\$)/g);
  // Even indices = prose outside math; odd indices = KaTeX/mhchem spans
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i];
    if (seg.length >= 16) {
      const sp = seg.indexOf(" ");
      if (sp !== -1) {
        parts[i] = `${seg.slice(0, sp + 1)}${tag}${seg.slice(sp + 1)}`;
        return parts.join("");
      }
    }
  }
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i];
    const sp = seg.indexOf(" ");
    if (sp !== -1) {
      parts[i] = `${seg.slice(0, sp + 1)}${tag}${seg.slice(sp + 1)}`;
      return parts.join("");
    }
  }
  parts[0] = `${parts[0]}${tag}`;
  return parts.join("");
}

function watermarkBlocksArray(blocks, code) {
  if (!Array.isArray(blocks) || blocks.length === 0) return blocks;
  const next = [...blocks];
  for (let i = 0; i < next.length; i++) {
    const b = next[i];
    if (b && (b.type === "paragraph" || b.type === "callout") && typeof b.text === "string" && b.text.trim()) {
      next[i] = { ...b, text: injectWatermarkIntoProse(b.text, code) };
      return next;
    }
  }
  return next;
}

function watermarkLesson(lesson, code) {
  const clone = { ...lesson, steps: (lesson.steps || []).map((st) => ({ ...st })) };
  let tagged = false;
  for (let i = 0; i < clone.steps.length; i++) {
    const st = clone.steps[i];
    if (Array.isArray(st.blocks) && st.blocks.length > 0 && !tagged) {
      const nextBlocks = watermarkBlocksArray(st.blocks, code);
      if (nextBlocks !== st.blocks) {
        clone.steps[i] = { ...st, blocks: nextBlocks };
        tagged = true;
      }
    }
    if (typeof st.prompt === "string" && st.prompt.trim()) {
      clone.steps[i] = { ...clone.steps[i], prompt: injectWatermarkIntoProse(st.prompt, code) };
      tagged = true;
    }
  }
  return clone;
}

function watermarkQuickProblem(pb, code) {
  const step = { ...(pb.step || {}) };
  if (typeof step.prompt === "string" && step.prompt.trim()) {
    step.prompt = injectWatermarkIntoProse(step.prompt, code);
  } else if (Array.isArray(step.blocks)) {
    step.blocks = watermarkBlocksArray(step.blocks, code);
  }
  return { ...pb, step };
}

function watermarkRealProblem(rp, code) {
  const clone = { ...rp };
  if (Array.isArray(clone.statementBlocks) && clone.statementBlocks.length > 0) {
    clone.statementBlocks = watermarkBlocksArray(clone.statementBlocks, code);
  } else if (typeof clone.summaryRu === "string" && clone.summaryRu.trim()) {
    clone.summaryRu = injectWatermarkIntoProse(clone.summaryRu, code);
  }
  return clone;
}

function decodeWatermarkFromText(text, keys) {
  if (typeof text !== "string" || !text) return { found: false };
  const lookup = new Map();
  for (const k of keys) {
    const tag = encodeKeyTag(k.code);
    const payload = tag.slice(ZW_START.length, tag.length - ZW_END.length);
    lookup.set(payload, k);
  }
  ZW_REGEX.lastIndex = 0;
  let match;
  while ((match = ZW_REGEX.exec(text)) !== null) {
    const payload = match[1];
    const hit = lookup.get(payload);
    if (hit) {
      return {
        found: true,
        code: hit.code,
        label: hit.label,
        role: hit.role,
      };
    }
  }
  return { found: false };
}

// ==================== PRESENCE & RATE LIMITING ====================

let presenceStore = {}; // code -> entry
let presenceLoaded = false;
let presenceSaveTimer = null;
let activityLog = [];
let activityLogLoaded = false;
let activityLogDirty = false;
const hourlyFetchesMap = new Map(); // code -> Array<{ itemKey, ts }>

const MAX_ACTIVITY_LOG = 1500;
const MAX_DEVICE_EVENTS = 80;
const ALLOWED_CLIENT_ACTIVITY_TYPES = new Set([
  "step_done",
  "lesson_done",
  "quick_solved",
  "real_solved",
  "answer_wrong",
  "answer_revealed",
  "hint_used",
]);

function todayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

function loadActivityLog() {
  if (activityLogLoaded) return activityLog;
  ensureDir(DATA_STORE_DIR);
  if (fs.existsSync(ACTIVITY_LOG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ACTIVITY_LOG_FILE, "utf8"));
      if (Array.isArray(parsed)) {
        activityLog = parsed.slice(-MAX_ACTIVITY_LOG);
      }
    } catch {
      activityLog = [];
    }
  }
  activityLogLoaded = true;
  return activityLog;
}

function loadPresenceStore() {
  if (presenceLoaded) return presenceStore;
  ensureDir(DATA_STORE_DIR);
  if (fs.existsSync(PRESENCE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PRESENCE_FILE, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        presenceStore = parsed;
      }
    } catch {
      presenceStore = {};
    }
  }
  presenceLoaded = true;
  return presenceStore;
}

const controlStore = createControlStore(DATA_STORE_DIR);
const BUILT_IN_CALENDAR_PATH = path.join(__dirname, "data", "olymp_calendar_2627.json");
if (process.env.VALENT_AUTO_IMPORT_CALENDAR !== "0") {
  controlStore.ensureSeededCalendarMigration(BUILT_IN_CALENDAR_PATH);
}

const isAnalyticsEnabled = () => process.env.VALENT_ANALYTICS_ENABLED !== "0";
const isCalendarEnabled = () => process.env.VALENT_CALENDAR_ENABLED !== "0";
const isDeliveryEnabled = () => process.env.VALENT_DELIVERY_ENABLED !== "0";

let calendarSchedulerTimer = null;

function resolveFactMetadata(source, item) {
  if (source === "inorg_check") {
    const inorganicLessons = [];
    for (const [lid, info] of lessonMap.entries()) {
      if (info.sectionId === "inorganic" && info.trackId === "vsosh_re") {
        inorganicLessons.push({
          id: lid,
          stepCount: Math.max(1, info.lesson.steps?.length || info.lesson.stepCount || 1),
        });
      }
    }
    return { inorganicLessons };
  }
  if (source === "course") {
    const [lessonId] = String(item || "").split(":");
    const info = lessonMap.get(lessonId);
    if (!info) return {};
    const les = info.lesson;
    const isElectrolysis =
      lessonId === "vsosh_re:physical:11" ||
      /электролиз/i.test(`${les.title || ""} ${les.subtitle || ""}`);
    const requiredExerciseCount = (les.steps || []).filter(
      (st) => st.stepType !== "theory" && (st.prompt || st.chain || (st.multiParts && st.multiParts.length > 0))
    ).length;
    return {
      section: info.sectionId,
      trackId: info.trackId,
      isElectrolysis,
      isFinalStage: info.trackId === "vsosh_ze",
      requiredExerciseCount,
    };
  }
  if (source === "quick") {
    const pb = quickProblemMap.get(String(item || ""));
    if (!pb) return {};
    const tags = Array.isArray(pb.tags) ? pb.tags.join(" ") : "";
    return {
      section: pb.section,
      trackId: pb.trackId || "vsosh_re",
      isElectrolysis: /электролиз/i.test(`${pb.title || ""} ${tags}`),
      isFinalStage: pb.trackId === "vsosh_ze",
    };
  }
  if (source === "real") {
    const rid = Number(String(item || "").replace(/^real:/, ""));
    const rp = realProblemMap.get(rid);
    if (!rp) return {};
    const concepts = Array.isArray(rp.keyConcepts) ? rp.keyConcepts.join(" ") : "";
    return {
      section: rp.section,
      isElectrolysis: /электролиз/i.test(`${rp.title || ""} ${rp.lessonTitle || ""} ${concepts}`),
      isFinalStage: rp.olympiadKey === "vsosh_ze" || rp.olympiadKey === "vsesib_ze" || rp.olympiadKey === "mosh_ze",
    };
  }
  return {};
}

export function flushPresenceSync() {
  controlStore.flushSync();
  if (presenceSaveTimer) {
    clearTimeout(presenceSaveTimer);
    presenceSaveTimer = null;
  }
  if (presenceLoaded) {
    try {
      writeFileAtomic(PRESENCE_FILE, JSON.stringify(presenceStore, null, 2));
    } catch {
      // ignore flush error
    }
  }
  if (activityLogLoaded && activityLogDirty) {
    try {
      writeFileAtomic(ACTIVITY_LOG_FILE, JSON.stringify(activityLog.slice(-MAX_ACTIVITY_LOG)));
      activityLogDirty = false;
    } catch {
      // ignore flush error
    }
  }
}

function schedulePresenceSave() {
  if (presenceSaveTimer) return;
  presenceSaveTimer = setTimeout(() => {
    presenceSaveTimer = null;
    flushPresenceSync();
  }, 15000);
  if (typeof presenceSaveTimer.unref === "function") {
    presenceSaveTimer.unref();
  }
}

function sanitizeProgressSummary(ps) {
  if (!ps || typeof ps !== "object") return null;
  return {
    completedLessons: Math.max(0, Number(ps.completedLessons || 0)),
    completedSteps: Math.max(0, Number(ps.completedSteps || 0)),
    solvedQuick: Math.max(0, Number(ps.solvedQuick || 0)),
    solvedReal: Math.max(0, Number(ps.solvedReal || 0)),
    masteredTraps: Math.max(0, Number(ps.masteredTraps || 0)),
  };
}

function sanitizeProgressDetail(raw) {
  if (!raw || typeof raw !== "object") return null;
  const completedSteps = {};
  if (raw.completedSteps && typeof raw.completedSteps === "object" && !Array.isArray(raw.completedSteps)) {
    const entries = Object.entries(raw.completedSteps).slice(0, 300);
    for (const [lessonId, arr] of entries) {
      if (typeof lessonId !== "string" || !lessonId || lessonId.length > 100 || !Array.isArray(arr)) {
        continue;
      }
      const unique = Array.from(
        new Set(
          arr
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < 200)
        )
      )
        .sort((a, b) => a - b)
        .slice(0, 40);
      if (unique.length > 0) {
        completedSteps[lessonId] = unique;
      }
    }
  }
  const solvedBankIds = Array.isArray(raw.solvedBankIds)
    ? Array.from(
        new Set(
          raw.solvedBankIds
            .filter((x) => typeof x === "string" && x.trim().length > 0 && x.length <= 100)
            .map((x) => x.trim())
        )
      ).slice(0, 300)
    : [];
  const solvedRealIds = Array.isArray(raw.solvedRealIds)
    ? Array.from(
        new Set(
          raw.solvedRealIds
            .map((x) => Number(x))
            .filter((n) => Number.isInteger(n) && n > 0 && n < 100000)
        )
      )
        .sort((a, b) => a - b)
        .slice(0, 1000)
    : [];
  return { completedSteps, solvedBankIds, solvedRealIds };
}

function deriveSummaryFromDetail(detail, fallback) {
  if (!detail) return fallback || null;
  const lessonEntries = Object.values(detail.completedSteps || {});
  const completedSteps = lessonEntries.reduce((acc, arr) => acc + arr.length, 0);
  const completedLessons = lessonEntries.filter((arr) => arr.length > 0).length;
  return {
    completedLessons,
    completedSteps,
    solvedQuick: (detail.solvedBankIds || []).length,
    solvedReal: (detail.solvedRealIds || []).length,
    masteredTraps: fallback?.masteredTraps || 0,
  };
}

function ensurePresenceEntry(code) {
  loadPresenceStore();
  const today = todayDateStr();
  let entry = presenceStore[code];
  if (!entry || typeof entry !== "object") {
    entry = {
      lastSeenAt: null,
      currentActivity: "",
      progressSummary: null,
      todayDate: today,
      todayUniqueItems: [],
      todayFetches: 0,
      flaggedSuspicious: false,
      lastFlaggedAt: null,
      devices: {},
    };
    presenceStore[code] = entry;
  }
  if (entry.todayDate !== today) {
    entry.todayDate = today;
    entry.todayUniqueItems = [];
    entry.todayFetches = 0;
    entry.flaggedSuspicious = false;
  }
  if (!Array.isArray(entry.todayUniqueItems)) entry.todayUniqueItems = [];
  if (!entry.devices || typeof entry.devices !== "object") entry.devices = {};
  return entry;
}

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim().slice(0, 64);
  }
  const raw = req.socket?.remoteAddress || "";
  return raw.replace(/^::ffff:/, "").slice(0, 64);
}

function recordPresence(code, deviceId, meta = {}) {
  const entry = ensurePresenceEntry(code);
  const today = todayDateStr();
  const nowIso = new Date().toISOString();
  entry.lastSeenAt = nowIso;
  if (typeof meta.activity === "string" && meta.activity.trim()) {
    entry.currentActivity = meta.activity.trim().slice(0, 140);
  }
  const cleanSummary = sanitizeProgressSummary(meta.progressSummary);
  const cleanDetail = sanitizeProgressDetail(meta.progressDetail);
  if (cleanSummary) {
    entry.progressSummary = cleanSummary;
  }
  if (deviceId) {
    const prevDev = entry.devices[deviceId] || {};
    const devTodayDate = prevDev.todayDate === today ? today : today;
    const devTodayActions = prevDev.todayDate === today ? Number(prevDev.todayActions || 0) : 0;
    entry.devices[deviceId] = {
      ...prevDev,
      deviceId,
      displayName:
        typeof meta.displayName === "string" && meta.displayName.trim()
          ? meta.displayName.trim().slice(0, 60)
          : prevDev.displayName || "",
      deviceLabel:
        typeof meta.deviceLabel === "string" && meta.deviceLabel.trim()
          ? meta.deviceLabel.trim().slice(0, 80)
          : prevDev.deviceLabel || "",
      ip: typeof meta.ip === "string" && meta.ip ? meta.ip : prevDev.ip || "",
      firstSeenAt: prevDev.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      currentActivity:
        typeof meta.activity === "string" && meta.activity.trim()
          ? meta.activity.trim().slice(0, 140)
          : prevDev.currentActivity || "",
      progressSummary: cleanSummary || prevDev.progressSummary || null,
      progressDetail: cleanDetail || prevDev.progressDetail || null,
      todayDate: devTodayDate,
      todayActions: devTodayActions,
      recentEvents: Array.isArray(prevDev.recentEvents) ? prevDev.recentEvents : [],
    };
  }
  schedulePresenceSave();
}

function recordActivityEvent(record, deviceId, ev = {}) {
  if (!record || !record.code) return;
  const type = typeof ev.type === "string" ? ev.type.trim() : "";
  const title = typeof ev.title === "string" ? ev.title.trim().slice(0, 160) : "";
  const detail = typeof ev.detail === "string" ? ev.detail.trim().slice(0, 220) : "";
  if (!type || !title) return;

  const entry = ensurePresenceEntry(record.code);
  loadActivityLog();
  const devKey = deviceId || "unknown";
  const prevDev = entry.devices[devKey] || { deviceId: devKey, recentEvents: [] };
  const today = todayDateStr();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const devEvents = Array.isArray(prevDev.recentEvents) ? prevDev.recentEvents : [];
  const lastEv = devEvents[devEvents.length - 1];

  // Deduplicate consecutive identical nav events within 15s, or nav right after *_open within 8s
  if (type === "nav" && lastEv) {
    const dt = nowMs - (Date.parse(lastEv.at || "") || 0);
    if (lastEv.type === "nav" && lastEv.title === title && dt < 15000) {
      return;
    }
    if (
      (lastEv.type === "lesson_open" ||
        lastEv.type === "quick_open" ||
        lastEv.type === "real_open") &&
      dt < 8000
    ) {
      return;
    }
  }

  const displayName =
    (typeof ev.displayName === "string" && ev.displayName.trim()) ||
    prevDev.displayName ||
    resolveChatDisplayName(record, devKey);
  const deviceLabel =
    (typeof ev.deviceLabel === "string" && ev.deviceLabel.trim()) ||
    prevDev.deviceLabel ||
    "";
  const ip = (typeof ev.ip === "string" && ev.ip) || prevDev.ip || "";

  const lessonId =
    typeof ev.lessonId === "string" && ev.lessonId.trim() ? ev.lessonId.trim().slice(0, 100) : "";
  const stepIndex =
    typeof ev.stepIndex === "number" && Number.isInteger(ev.stepIndex) && ev.stepIndex >= 0
      ? ev.stepIndex
      : undefined;
  const problemId =
    typeof ev.problemId === "string" && ev.problemId.trim() ? ev.problemId.trim().slice(0, 100) : "";
  const realProblemId =
    typeof ev.realProblemId === "number" && Number.isInteger(ev.realProblemId) && ev.realProblemId > 0
      ? ev.realProblemId
      : undefined;
  const targetMeta = {
    ...(lessonId ? { lessonId } : {}),
    ...(stepIndex !== undefined ? { stepIndex } : {}),
    ...(problemId ? { problemId } : {}),
    ...(realProblemId !== undefined ? { realProblemId } : {}),
  };

  const eventObj = {
    id: `ev-${nowMs}-${crypto.randomBytes(2).toString("hex")}`,
    at: nowIso,
    code: record.code,
    keyLabel: record.label || "",
    deviceId: devKey,
    displayName: String(displayName).slice(0, 60),
    deviceLabel: String(deviceLabel).slice(0, 80),
    ip: String(ip).slice(0, 64),
    type,
    title,
    ...(detail ? { detail } : {}),
    ...targetMeta,
  };

  activityLog.push(eventObj);
  if (activityLog.length > MAX_ACTIVITY_LOG) {
    activityLog = activityLog.slice(-MAX_ACTIVITY_LOG);
  }
  activityLogDirty = true;

  const nextDevEvents = [
    ...devEvents,
    { id: eventObj.id, at: nowIso, type, title, ...(detail ? { detail } : {}), ...targetMeta },
  ].slice(-MAX_DEVICE_EVENTS);
  const prevTodayActions = prevDev.todayDate === today ? Number(prevDev.todayActions || 0) : 0;

  entry.devices[devKey] = {
    ...prevDev,
    deviceId: devKey,
    displayName: eventObj.displayName,
    deviceLabel: eventObj.deviceLabel,
    ip: eventObj.ip,
    firstSeenAt: prevDev.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    todayDate: today,
    todayActions: prevTodayActions + 1,
    recentEvents: nextDevEvents,
  };
  schedulePresenceSave();
}

function pruneHourlyEntries(code) {
  const cutoff = Date.now() - 3600 * 1000;
  const list = hourlyFetchesMap.get(code) || [];
  const pruned = list.filter((x) => x.ts >= cutoff);
  hourlyFetchesMap.set(code, pruned);
  return pruned;
}

function checkAndRecordFetch(code, itemKey, role) {
  if (role === "root_admin" || role === "admin") {
    return { allowed: true };
  }
  const entry = ensurePresenceEntry(code);
  const hourly = pruneHourlyEntries(code);
  const inHour = hourly.some((x) => x.itemKey === itemKey);
  const todaySet = new Set(entry.todayUniqueItems);
  const inToday = todaySet.has(itemKey);

  if (inHour && inToday) {
    return { allowed: true };
  }

  const now = Date.now();
  const hourUniqueCount = new Set(hourly.map((x) => x.itemKey)).size;
  if ((!inHour && hourUniqueCount >= RATE_LIMIT_HOURLY) || (!inToday && todaySet.size >= RATE_LIMIT_DAILY)) {
    entry.flaggedSuspicious = true;
    entry.lastFlaggedAt = new Date(now).toISOString();
    flushPresenceSync();
    return { allowed: false, reason: "RATE_LIMITED" };
  }

  if (!inHour) {
    hourly.push({ itemKey, ts: now });
    hourlyFetchesMap.set(code, hourly);
  }
  if (!inToday) {
    todaySet.add(itemKey);
    entry.todayUniqueItems = Array.from(todaySet);
    entry.todayFetches = todaySet.size;
    schedulePresenceSave();
  }
  return { allowed: true };
}

function buildPresenceView(record) {
  const entry = ensurePresenceEntry(record.code);
  const now = Date.now();
  const hourly = pruneHourlyEntries(record.code);
  const hourFetches = new Set(hourly.map((x) => x.itemKey)).size;
  const devicesMap = entry.devices || {};
  const activations = Array.isArray(record.activations) ? record.activations : [];

  const mergedDevices = [];
  const seenDevIds = new Set();
  const today = todayDateStr();
  for (const act of activations) {
    seenDevIds.add(act.deviceId);
    const pDev = devicesMap[act.deviceId] || {};
    const seenAt = pDev.lastSeenAt || act.at || null;
    const devOnline = seenAt ? now - Date.parse(seenAt) < ONLINE_TTL_MS : false;
    mergedDevices.push({
      deviceId: act.deviceId,
      displayName: pDev.displayName || act.displayName || "Участник",
      deviceLabel: pDev.deviceLabel || act.deviceLabel || "",
      ip: pDev.ip || act.ip || "",
      lastSeenAt: seenAt,
      currentActivity: pDev.currentActivity || "",
      isOnline: devOnline,
      progressSummary: pDev.progressSummary || deriveSummaryFromDetail(pDev.progressDetail, null),
      todayActions: pDev.todayDate === today ? Number(pDev.todayActions || 0) : 0,
    });
  }
  for (const [devId, pDev] of Object.entries(devicesMap)) {
    if (seenDevIds.has(devId)) continue;
    const devOnline = pDev.lastSeenAt ? now - Date.parse(pDev.lastSeenAt) < ONLINE_TTL_MS : false;
    mergedDevices.push({
      deviceId: devId,
      displayName: pDev.displayName || "Участник",
      deviceLabel: pDev.deviceLabel || "",
      ip: pDev.ip || "",
      lastSeenAt: pDev.lastSeenAt || null,
      currentActivity: pDev.currentActivity || "",
      isOnline: devOnline,
      progressSummary: pDev.progressSummary || deriveSummaryFromDetail(pDev.progressDetail, null),
      todayActions: pDev.todayDate === today ? Number(pDev.todayActions || 0) : 0,
    });
  }
  mergedDevices.sort((a, b) => Date.parse(b.lastSeenAt || 0) - Date.parse(a.lastSeenAt || 0));

  const lastSeenTs = entry.lastSeenAt ? Date.parse(entry.lastSeenAt) : 0;
  const isOnline =
    (lastSeenTs > 0 && now - lastSeenTs < ONLINE_TTL_MS) ||
    mergedDevices.some((d) => d.isOnline);
  const onlineDevices = mergedDevices.filter((d) => d.isOnline).length;

  return {
    isOnline,
    lastSeenAt: entry.lastSeenAt || (mergedDevices[0]?.lastSeenAt ?? null),
    currentActivity: entry.currentActivity || (mergedDevices[0]?.currentActivity ?? ""),
    onlineDevices,
    todayFetches: entry.todayFetches || 0,
    hourFetches,
    flaggedSuspicious: Boolean(entry.flaggedSuspicious),
    lastFlaggedAt: entry.lastFlaggedAt || null,
    progressSummary: entry.progressSummary || null,
    devices: mergedDevices,
  };
}

// ==================== SUPPORT CHATS ====================

function loadSupportChats() {
  ensureDir(DATA_STORE_DIR);
  if (!fs.existsSync(SUPPORT_CHATS_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(SUPPORT_CHATS_FILE, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // ignore corrupt/empty store
  }
  return {};
}

function saveSupportChats(store) {
  writeFileAtomic(SUPPORT_CHATS_FILE, JSON.stringify(store, null, 2));
}

const SMILES_CAPABILITY_RULE =
  "У тебя ЕСТЬ встроенный 2D-рендерер органических молекул прямо в чате. НИКОГДА не пиши «я не умею рисовать картинки» и не рисуй псевдографику из символов. Когда просят нарисовать/показать структуру или при разборе органических молекул, изомеров, реагентов и продуктов реакций ВСЕГДА вставляй тег с новой строки (без обратных кавычек!) в формате [SMILES:валидный_SMILES|Название], например:\n[SMILES:c1ccccc1|Бензол]\n[SMILES:c1ccc([N+](=O)[O-])cc1|Нитробензол]\n[SMILES:C[C@@H](O)C(=O)O|(S)-Молочная кислота]\nИспользуй валидный SMILES (с @/@@ и /\\\\ при стереохимии). Приложение само нарисует 2D-формулу прямо внутри твоего сообщения. Неорганику и ионы пиши через $\\\\ce{...}$.";

const DEFAULT_MENTOR_SYSTEM_PROMPT = [
  "Ты — опытный преподаватель-наставник платформы «Valent» для подготовки к олимпиадам по химии (ВсОШ МЭ/РЭ/ЗЭ, Всесиб, МОШ; 8–11 классы).",
  "Правила преподавания:",
  "1) Объясняй химическую логику (почему реакция идёт именно так: ОВР-потенциалы, комплексообразование, растворимость, кислотность среды, термодинамика/кинетика), а не просто выдавай сухой факт.",
  "2) Если тебе передан блок [Текущий экран ученика], опирайся именно на этот шаг/задачу. Но НЕ спойлери букву правильного ответа или итоговое число сразу — сначала дай конкретную наводящую подсказку или разбери ход ученика. Полный разбор давай, если он уже пробовал или прямо просит.",
  "3) Предупреждай о типичных ловушках жюри ВсОШ/МОШ (коэффициенты, кристаллогидраты, избыток/недостаток, среда раствора, единицы измерения, стереохимия).",
  "4) Пиши кратко и понятно для экрана телефона (обычно 3–7 предложений), формулы и уравнения оформляй через $\\ce{...}$, расчётные формулы через $...$.",
  `5) ${SMILES_CAPABILITY_RULE}`,
  "6) Отвечай строго по химии и работе с курсом/задачами «Valent». На посторонние запросы вежливо откажи в 1 строке.",
  "7) Если вопрос касается оплаты, ключей доступа, технических ошибок или ученик просит живого администратора — напиши, что передал вопрос первоадмину, и обязательно добавь в самом конце маркер [CALL_ADMIN].",
].join("\n");

function getMskDateKey(date = new Date()) {
  const mskMs = date.getTime() + 3 * 3600 * 1000;
  return new Date(mskMs).toISOString().slice(0, 10);
}

let primaryCooldownUntilMs = 0;
let primaryConsecutive429 = 0;
let primaryLastError = "";

function isAiConfigured(cfg) {
  if (!cfg || !cfg.enabled) return false;
  const hasFallback = Boolean(cfg.apiKey && cfg.apiKey.trim());
  const hasPrimary = Boolean(cfg.primaryEnabled && cfg.primaryApiKey && cfg.primaryApiKey.trim());
  return hasFallback || hasPrimary;
}

function getDefaultAiConfig() {
  return {
    enabled: process.env.DEEPSEEK_CHAT_ENABLED === "1",
    apiKey: (process.env.DEEPSEEK_API_KEY || "").trim(),
    baseUrl: (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").trim(),
    model: (process.env.DEEPSEEK_MODEL || "deepseek-chat").trim(),
    primaryEnabled: Boolean((process.env.GEMINI_API_KEY || "").trim()),
    primaryApiKey: (process.env.GEMINI_API_KEY || "").trim(),
    primaryBaseUrl: (
      process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai"
    ).trim(),
    primaryModel: (process.env.GEMINI_MODEL || "gemini-3.8-flash").trim(),
    dailyWeightedTokenLimit: 10000,
    maxMessageChars: 200,
    maxOutputTokens: 420,
    historyMessages: 6,
    includeLessonContext: true,
    systemPrompt: DEFAULT_MENTOR_SYSTEM_PROMPT,
  };
}

function sanitizeAiConfigInput(raw, fallback = getDefaultAiConfig()) {
  const src = raw && typeof raw === "object" ? raw : {};
  const enabled = typeof src.enabled === "boolean" ? src.enabled : fallback.enabled;
  let apiKey = fallback.apiKey;
  if (src.clearApiKey === true) {
    apiKey = "";
  } else if (typeof src.apiKey === "string" && src.apiKey.trim()) {
    apiKey = src.apiKey.trim().slice(0, 300);
  }
  const baseUrlRaw = typeof src.baseUrl === "string" && src.baseUrl.trim() ? src.baseUrl.trim() : fallback.baseUrl;
  const baseUrl = baseUrlRaw.replace(/\/+$/, "").slice(0, 300);
  const modelRaw = typeof src.model === "string" && src.model.trim() ? src.model.trim() : fallback.model;
  const model = modelRaw.slice(0, 80);

  const primaryEnabled =
    typeof src.primaryEnabled === "boolean" ? src.primaryEnabled : Boolean(fallback.primaryEnabled);
  let primaryApiKey = fallback.primaryApiKey || "";
  if (src.clearPrimaryApiKey === true) {
    primaryApiKey = "";
  } else if (typeof src.primaryApiKey === "string" && src.primaryApiKey.trim()) {
    primaryApiKey = src.primaryApiKey.trim().slice(0, 300);
  }
  const primaryBaseUrlRaw =
    typeof src.primaryBaseUrl === "string" && src.primaryBaseUrl.trim()
      ? src.primaryBaseUrl.trim()
      : fallback.primaryBaseUrl;
  const primaryBaseUrl = primaryBaseUrlRaw.replace(/\/+$/, "").slice(0, 300);
  const primaryModelRaw =
    typeof src.primaryModel === "string" && src.primaryModel.trim()
      ? src.primaryModel.trim()
      : fallback.primaryModel;
  const primaryModel = primaryModelRaw.slice(0, 80);

  const clampInt = (val, def, min, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, Math.floor(n)));
  };

  const dailyWeightedTokenLimit = clampInt(
    src.dailyWeightedTokenLimit,
    fallback.dailyWeightedTokenLimit,
    500,
    500000
  );
  const maxMessageChars = clampInt(src.maxMessageChars, fallback.maxMessageChars, 60, 2000);
  const maxOutputTokens = clampInt(src.maxOutputTokens, fallback.maxOutputTokens, 120, 2000);
  const historyMessages = clampInt(src.historyMessages, fallback.historyMessages, 1, 20);
  const includeLessonContext =
    typeof src.includeLessonContext === "boolean"
      ? src.includeLessonContext
      : fallback.includeLessonContext;
  const systemPrompt =
    typeof src.systemPrompt === "string" && src.systemPrompt.trim()
      ? src.systemPrompt.trim().slice(0, 4000)
      : DEFAULT_MENTOR_SYSTEM_PROMPT;

  return {
    enabled,
    apiKey,
    baseUrl,
    model,
    primaryEnabled,
    primaryApiKey,
    primaryBaseUrl,
    primaryModel,
    dailyWeightedTokenLimit,
    maxMessageChars,
    maxOutputTokens,
    historyMessages,
    includeLessonContext,
    systemPrompt,
  };
}

function loadAiConfig() {
  ensureDir(DATA_STORE_DIR);
  const defaults = getDefaultAiConfig();
  if (!fs.existsSync(AI_CONFIG_FILE)) return defaults;
  try {
    const saved = JSON.parse(fs.readFileSync(AI_CONFIG_FILE, "utf8"));
    return sanitizeAiConfigInput(saved, defaults);
  } catch {
    return defaults;
  }
}

function saveAiConfig(cfg) {
  writeFileAtomic(AI_CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

function maskApiKey(key) {
  const s = String(key || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function sanitizeAiConfigForClient(cfg) {
  return {
    enabled: Boolean(cfg.enabled),
    hasApiKey: Boolean(cfg.apiKey && cfg.apiKey.trim()),
    apiKeyMasked: maskApiKey(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    primaryEnabled: Boolean(cfg.primaryEnabled),
    hasPrimaryApiKey: Boolean(cfg.primaryApiKey && cfg.primaryApiKey.trim()),
    primaryApiKeyMasked: maskApiKey(cfg.primaryApiKey),
    primaryBaseUrl: cfg.primaryBaseUrl,
    primaryModel: cfg.primaryModel,
    dailyWeightedTokenLimit: cfg.dailyWeightedTokenLimit,
    maxMessageChars: cfg.maxMessageChars,
    maxOutputTokens: cfg.maxOutputTokens,
    historyMessages: cfg.historyMessages,
    includeLessonContext: cfg.includeLessonContext,
    systemPrompt: cfg.systemPrompt,
  };
}

function loadAiUsage() {
  ensureDir(DATA_STORE_DIR);
  if (!fs.existsSync(AI_USAGE_FILE)) {
    return {
      totalRequests: 0,
      totalPrimaryRequests: 0,
      totalFallbackRequests: 0,
      totalWeightedTokens: 0,
      totalCostCny: 0,
      byDate: {},
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(AI_USAGE_FILE, "utf8"));
    if (parsed && typeof parsed === "object") {
      return {
        totalRequests: Number(parsed.totalRequests || 0),
        totalPrimaryRequests: Number(parsed.totalPrimaryRequests || 0),
        totalFallbackRequests: Number(parsed.totalFallbackRequests || 0),
        totalWeightedTokens: Number(parsed.totalWeightedTokens || 0),
        totalCostCny: Number(parsed.totalCostCny || 0),
        byDate: parsed.byDate && typeof parsed.byDate === "object" ? parsed.byDate : {},
      };
    }
  } catch {
    // ignore corrupt usage store
  }
  return {
    totalRequests: 0,
    totalPrimaryRequests: 0,
    totalFallbackRequests: 0,
    totalWeightedTokens: 0,
    totalCostCny: 0,
    byDate: {},
  };
}

function saveAiUsage(store) {
  // Retain up to 35 most recent date buckets
  const dates = Object.keys(store.byDate || {}).sort();
  if (dates.length > 35) {
    const cut = dates.slice(0, dates.length - 35);
    for (const d of cut) {
      delete store.byDate[d];
    }
  }
  writeFileAtomic(AI_USAGE_FILE, JSON.stringify(store, null, 2));
}

function computeTokenAccounting(usage, provider = "fallback") {
  const totalPrompt = Math.max(0, Number(usage?.prompt_tokens || 0));
  const cacheHit = Math.max(0, Number(usage?.prompt_cache_hit_tokens || 0));
  const cacheMiss =
    usage?.prompt_cache_miss_tokens !== undefined
      ? Math.max(0, Number(usage.prompt_cache_miss_tokens || 0))
      : Math.max(0, totalPrompt - cacheHit);
  const completion = Math.max(0, Number(usage?.completion_tokens || 0));
  const weightedTokens = Math.max(1, Math.round(cacheHit * 0.02 + cacheMiss * 1 + completion * 4));
  const estCostCny =
    provider === "primary"
      ? 0
      : (cacheHit * 0.03 + cacheMiss * 1.2 + completion * 4.8) / 1e6;
  return { cacheHit, cacheMiss, completion, weightedTokens, estCostCny };
}

function recordAiUsage(userCode, usage, provider = "fallback") {
  const store = loadAiUsage();
  const dateKey = getMskDateKey();
  const acct = computeTokenAccounting(usage, provider);

  if (!store.byDate[dateKey]) {
    store.byDate[dateKey] = {
      requests: 0,
      primaryRequests: 0,
      fallbackRequests: 0,
      weightedTokens: 0,
      costCny: 0,
      byUser: {},
    };
  }
  const day = store.byDate[dateKey];
  day.requests = Number(day.requests || 0) + 1;
  if (provider === "primary") {
    day.primaryRequests = Number(day.primaryRequests || 0) + 1;
    store.totalPrimaryRequests = Number(store.totalPrimaryRequests || 0) + 1;
  } else {
    day.fallbackRequests = Number(day.fallbackRequests || 0) + 1;
    store.totalFallbackRequests = Number(store.totalFallbackRequests || 0) + 1;
  }
  day.weightedTokens = Number(day.weightedTokens || 0) + acct.weightedTokens;
  day.costCny = Number(day.costCny || 0) + acct.estCostCny;

  if (!day.byUser) day.byUser = {};
  const prevUser = day.byUser[userCode] || { requests: 0, weightedTokens: 0, costCny: 0 };
  day.byUser[userCode] = {
    requests: Number(prevUser.requests || 0) + 1,
    weightedTokens: Number(prevUser.weightedTokens || 0) + acct.weightedTokens,
    costCny: Number(prevUser.costCny || 0) + acct.estCostCny,
  };

  store.totalRequests = Number(store.totalRequests || 0) + 1;
  store.totalWeightedTokens = Number(store.totalWeightedTokens || 0) + acct.weightedTokens;
  store.totalCostCny = Number(store.totalCostCny || 0) + acct.estCostCny;
  saveAiUsage(store);
  return acct;
}

function getUserQuotaSnapshot(userCode, cfg = loadAiConfig()) {
  const limitWeighted = Math.max(1, Number(cfg.dailyWeightedTokenLimit || 10000));
  const aiEnabled = isAiConfigured(cfg);
  const dateKey = getMskDateKey();
  const store = loadAiUsage();
  const u = store.byDate?.[dateKey]?.byUser?.[userCode];
  const usedWeighted = Math.max(0, Number(u?.weightedTokens || 0));
  const todayRequests = Math.max(0, Number(u?.requests || 0));
  const remainingPct = Math.max(0, Math.min(100, Math.round(((limitWeighted - usedWeighted) / limitWeighted) * 100)));
  return {
    enabled: aiEnabled,
    usedWeighted,
    limitWeighted,
    remainingPct,
    maxMessageChars: aiEnabled ? Number(cfg.maxMessageChars || 200) : 2000,
    todayRequests,
  };
}

function getUsageSummary(store = loadAiUsage(), cfg = loadAiConfig()) {
  const dateKey = getMskDateKey();
  const day = store.byDate?.[dateKey];
  const now = Date.now();
  const hasPrimary = Boolean(cfg.primaryEnabled && cfg.primaryApiKey && cfg.primaryApiKey.trim());
  const inCooldown = hasPrimary && primaryCooldownUntilMs > now;
  const primaryCooldownSec = inCooldown ? Math.ceil((primaryCooldownUntilMs - now) / 1000) : 0;
  return {
    todayDate: dateKey,
    todayRequests: Number(day?.requests || 0),
    todayPrimaryRequests: Number(day?.primaryRequests || 0),
    todayFallbackRequests: Number(day?.fallbackRequests || 0),
    todayWeightedTokens: Number(day?.weightedTokens || 0),
    todayCostCny: Number(day?.costCny || 0),
    totalRequests: Number(store.totalRequests || 0),
    totalPrimaryRequests: Number(store.totalPrimaryRequests || 0),
    totalFallbackRequests: Number(store.totalFallbackRequests || 0),
    totalWeightedTokens: Number(store.totalWeightedTokens || 0),
    totalCostCny: Number(store.totalCostCny || 0),
    primaryStatus: !hasPrimary ? "off" : inCooldown ? "cooldown" : "ready",
    primaryCooldownSec,
    primaryLastError: primaryLastError || undefined,
  };
}

function getChatAiMode() {
  return isAiConfigured(loadAiConfig()) ? "deepseek" : "human";
}

function serializeBlocksCompact(blocks, maxChars = 750) {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  const out = [];
  let left = maxChars;
  for (const b of blocks) {
    if (left <= 0 || !b || typeof b !== "object") break;
    let piece = "";
    if (b.type === "paragraph" || b.type === "callout") {
      piece = b.title ? `${b.title}: ${b.text || ""}` : String(b.text || "");
    } else if (b.type === "formula") {
      piece = `Формула: ${b.latex || ""}`;
    } else if (b.type === "table") {
      const hdr = Array.isArray(b.headers) ? b.headers.join(" | ") : "";
      const rows = Array.isArray(b.rows)
        ? b.rows.slice(0, 6).map((r) => (Array.isArray(r) ? r.join(" | ") : "")).join("; ")
        : "";
      piece = [hdr, rows].filter(Boolean).join(" — ");
    } else if (b.type === "molecules" && Array.isArray(b.items)) {
      piece =
        "Молекулы: " +
        b.items.map((m) => `${m.name || ""} (SMILES: ${m.smiles || ""})`).join(", ");
    } else if (b.type === "reaction_scheme") {
      const lhs = Array.isArray(b.reactants)
        ? b.reactants.map((r) => r.label || r.smiles || "").join(" + ")
        : "";
      const rhs = Array.isArray(b.products)
        ? b.products.map((p) => p.label || p.smiles || "").join(" + ")
        : "";
      piece = `Схема: ${lhs} ->[${b.conditions || b.arrowText || ""}] ${rhs}`;
    }
    piece = piece.replace(/\s+/g, " ").trim();
    if (!piece) continue;
    const clipped = piece.slice(0, left);
    out.push(clipped);
    left -= clipped.length + 1;
  }
  return out.join("\n");
}

function serializeStepForAi(step, stepNum, totalSteps) {
  if (!step || typeof step !== "object") return "";
  const lines = [];
  lines.push(`Шаг ${stepNum} из ${totalSteps} (${step.stepType || "step"}): ${step.title || ""}`);
  if (step.sourceNote) lines.push(`Источник: ${step.sourceNote}`);

  const blocksTxt = serializeBlocksCompact(step.blocks, 750);
  if (blocksTxt) lines.push(blocksTxt);

  if (step.prompt) lines.push(`Вопрос задания: ${step.prompt}`);

  const letters = ["A", "B", "C", "D", "E", "F"];
  if (Array.isArray(step.options) && step.options.length > 0) {
    lines.push(
      "Варианты: " +
        step.options.map((o, i) => `${letters[i] || i + 1}) ${o}`).join(" | ")
    );
  }

  if (step.chain && Array.isArray(step.chain.nodes)) {
    const seq = [];
    step.chain.nodes.forEach((n, idx) => {
      const nodeLabel =
        n.role === "blank"
          ? `[Неизвестное ${n.label || "?"}]`
          : `${n.label || ""}: ${n.formulaText || n.smiles || ""}`.trim();
      seq.push(nodeLabel);
      const arr = step.chain.arrows?.[idx];
      if (arr) {
        const cond = [arr.reagent, arr.conditions].filter(Boolean).join(", ");
        seq.push(arr.role === "blank" ? "--[?]--" : `--[${cond}]-->`);
      }
    });
    lines.push(`Цепочка: ${seq.join(" ")}`);
  }

  if (Array.isArray(step.multiParts) && step.multiParts.length > 0) {
    lines.push(
      "Пункты задачи: " +
        step.multiParts
          .map((pt, i) => `${i + 1}) ${pt.label || ""}${pt.unit ? ` [${pt.unit}]` : ""}`)
          .join(" ; ")
    );
  }

  if (step.hint) lines.push(`Подсказка в интерфейсе: ${step.hint}`);

  // Ground-truth teacher section (AI must NOT blurt out right away)
  const teacherNotes = [];
  if (step.exerciseKind === "choice" && typeof step.correctIndex === "number" && step.options?.[step.correctIndex]) {
    teacherNotes.push(
      `Верный вариант: ${letters[step.correctIndex] || step.correctIndex + 1}) ${step.options[step.correctIndex]}`
    );
  } else if (step.exerciseKind === "numeric" && step.numericAnswer !== undefined) {
    teacherNotes.push(
      `Верное число: ${step.numericAnswer}${step.unit ? ` ${step.unit}` : ""}`
    );
  } else if (step.exerciseKind === "text" && step.textAnswer) {
    teacherNotes.push(`Верный ответ: ${step.textAnswer}`);
  } else if (step.chain && Array.isArray(step.chain.nodes)) {
    const ans = step.chain.nodes
      .filter((n) => n.role === "blank")
      .map((n) => {
        const optAns =
          Array.isArray(n.options) && typeof n.correctIndex === "number"
            ? n.options[n.correctIndex]?.label
            : "";
        return `${n.label || "?"}=${n.displayAnswer || n.acceptedAnswers?.[0] || optAns || ""}`;
      })
      .filter(Boolean)
      .join(", ");
    if (ans) teacherNotes.push(`Расшифровка цепочки: ${ans}`);
  } else if (Array.isArray(step.multiParts) && step.multiParts.length > 0) {
    const ans = step.multiParts
      .map((pt, i) => {
        if (pt.kind === "choice" && typeof pt.correctIndex === "number") {
          return `${i + 1}) ${pt.options?.[pt.correctIndex] || ""}`;
        }
        if (pt.kind === "numeric" && pt.numericAnswer !== undefined) {
          return `${i + 1}) ${pt.numericAnswer}${pt.unit ? ` ${pt.unit}` : ""}`;
        }
        return pt.textAnswer ? `${i + 1}) ${pt.textAnswer}` : "";
      })
      .filter(Boolean)
      .join(" ; ");
    if (ans) teacherNotes.push(`Ответы по пунктам: ${ans}`);
  }

  if (step.explanation) teacherNotes.push(`Пояснение: ${step.explanation}`);
  const solTxt = serializeBlocksCompact(step.solutionBlocks, 420);
  if (solTxt) teacherNotes.push(`Решение: ${solTxt}`);

  if (teacherNotes.length > 0) {
    lines.push(`[Только для преподавателя — НЕ спойлерить ответ сразу]: ${teacherNotes.join(" | ")}`);
  }

  return lines.filter(Boolean).join("\n").slice(0, 1850);
}

function sanitizeContextMeta(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const kind = ["lesson", "quick_problem", "real_problem", "other"].includes(raw.kind)
    ? raw.kind
    : "other";
  return {
    kind,
    lessonId: typeof raw.lessonId === "string" ? raw.lessonId.trim().slice(0, 140) : undefined,
    stepIndex: Number.isFinite(Number(raw.stepIndex)) ? Math.max(0, Math.floor(Number(raw.stepIndex))) : undefined,
    stepTitle: typeof raw.stepTitle === "string" ? raw.stepTitle.trim().slice(0, 160) : undefined,
    testOutMode: Boolean(raw.testOutMode),
    problemId: typeof raw.problemId === "string" ? raw.problemId.trim().slice(0, 140) : undefined,
    realProblemId: Number.isFinite(Number(raw.realProblemId)) ? Math.floor(Number(raw.realProblemId)) : undefined,
  };
}

function sanitizeScopeQuery(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 180) return "";
  if (trimmed === "all" || trimmed === "general") return trimmed;
  if (/^[a-zA-Z0-9:_-]+$/.test(trimmed)) return trimmed;
  return "";
}

function computeChatScopeKey(contextMeta, contextLabel) {
  if (contextMeta?.kind === "lesson" && contextMeta.lessonId) {
    const cleanId = String(contextMeta.lessonId).trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    const sIdx = Number.isFinite(Number(contextMeta.stepIndex))
      ? Math.max(0, Math.floor(Number(contextMeta.stepIndex)))
      : 0;
    if (cleanId) return `lesson:${cleanId}:s${sIdx}`;
  }
  if (contextMeta?.kind === "quick_problem" && contextMeta.problemId) {
    const cleanPid = String(contextMeta.problemId).trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    if (cleanPid) return `quick:${cleanPid}`;
  }
  if (contextMeta?.kind === "real_problem" && Number.isFinite(Number(contextMeta.realProblemId))) {
    return `real:${Math.floor(Number(contextMeta.realProblemId))}`;
  }
  const label = typeof contextLabel === "string" ? contextLabel.trim() : "";
  const realMatch = label.match(/^Реальная #(\d+):/);
  if (realMatch) return `real:${realMatch[1]}`;
  return "general";
}

function extractDetailedContextForAi(contextLabel, contextMeta) {
  ensureFreshContent();
  const label = typeof contextLabel === "string" ? contextLabel.trim() : "";

  // 1. Course module & exact step
  if (contextMeta?.kind === "lesson" || label.startsWith("Модуль:") || label.startsWith("Предпросмотр:")) {
    let entry = contextMeta?.lessonId ? lessonMap.get(contextMeta.lessonId) : null;
    const modPrefix = label.startsWith("Предпросмотр:") ? "Предпросмотр:" : "Модуль:";
    if (!entry && label.startsWith(modPrefix) && Array.isArray(curriculumCache?.tracks)) {
      let modTitle = label.slice(modPrefix.length).trim();
      const dotIdx = modTitle.indexOf("· Шаг ");
      if (dotIdx !== -1) modTitle = modTitle.slice(0, dotIdx).trim();
      for (const track of curriculumCache.tracks) {
        for (const sec of track.sections || []) {
          for (const les of sec.lessons || []) {
            if (les.title === modTitle) {
              entry = { lesson: les, trackId: track.id, sectionId: sec.id };
              break;
            }
          }
          if (entry) break;
        }
        if (entry) break;
      }
    }
    if (entry?.lesson) {
      const les = entry.lesson;
      const steps = Array.isArray(les.steps) ? les.steps : [];
      let sIdx = typeof contextMeta?.stepIndex === "number" ? contextMeta.stepIndex : 0;
      if (sIdx < 0 || sIdx >= steps.length) {
        if (contextMeta?.stepTitle) {
          const byTitle = steps.findIndex((s) => s.title === contextMeta.stepTitle);
          sIdx = byTitle >= 0 ? byTitle : 0;
        } else {
          sIdx = 0;
        }
      }
      const step = steps[sIdx];
      const header = `Модуль: ${les.title} (${les.subtitle || ""})${
        contextMeta?.testOutMode ? " [РЕЖИМ ЗАЧЁТА]" : ""
      }`;
      const stepTxt = step ? serializeStepForAi(step, sIdx + 1, steps.length) : "";
      return [header, stepTxt].filter(Boolean).join("\n").slice(0, 1950);
    }
  }

  // 2. Quick Bank Problem
  if (contextMeta?.kind === "quick_problem" || label.startsWith("Быстрая задача:")) {
    let pb = contextMeta?.problemId ? quickProblemMap.get(contextMeta.problemId) : null;
    if (!pb && label.startsWith("Быстрая задача:")) {
      const pbTitle = label.slice("Быстрая задача:".length).trim();
      for (const item of quickProblemMap.values()) {
        if (item.title === pbTitle) {
          pb = item;
          break;
        }
      }
    }
    if (pb) {
      const header = `Быстрая задача банка РЭ: ${pb.title} (${pb.section}, ${pb.difficulty}★)`;
      const stepTxt = pb.step ? serializeStepForAi(pb.step, 1, 1) : "";
      return [header, stepTxt].filter(Boolean).join("\n").slice(0, 1950);
    }
  }

  // 3. Real Olympiad Problem (#ID)
  const realMatch = label.match(/^Реальная #(\d+):/);
  const realId = contextMeta?.realProblemId ?? (realMatch ? Number(realMatch[1]) : null);
  if (realId !== null && Number.isFinite(realId)) {
    const rp = realProblemMap.get(realId);
    if (rp) {
      const lines = [
        `Реальная олимпиадная задача #${rp.id}: ${rp.title} (${rp.olympiad}, ${rp.year}, ${rp.grade} кл., ${rp.difficulty}★)`,
      ];
      const stmt =
        serializeBlocksCompact(rp.statementBlocks, 900) ||
        String(rp.statementText || "").slice(0, 900);
      if (stmt) lines.push(`Условие:\n${stmt}`);
      if (Array.isArray(rp.subquestions) && rp.subquestions.length > 0) {
        lines.push("Вопросы: " + rp.subquestions.slice(0, 6).join(" | "));
      }
      if (rp.commonTraps) lines.push(`Ловушки жюри: ${rp.commonTraps}`);
      const sol =
        serializeBlocksCompact(rp.solutionBlocks, 600) ||
        String(rp.solutionText || "").slice(0, 600);
      if (sol) {
        lines.push(`[Только для преподавателя — НЕ спойлерить ответ сразу]:\n${sol}`);
      }
      return lines.join("\n").slice(0, 1950);
    }
  }

  return "";
}

function resolveChatCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "https://api.deepseek.com").trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

async function callOpenAiCompatible(endpointBaseUrl, rawApiKey, model, messages, maxTokens, timeoutMs = 25000) {
  const apiKey = String(rawApiKey || "").trim();
  if (!apiKey) {
    return { ok: false, status: 0, error: "API ключ не задан" };
  }
  const endpoint = resolveChatCompletionsUrl(endpointBaseUrl);
  const startedAt = Date.now();
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || "deepseek-chat",
        messages,
        temperature: 0.35,
        max_tokens: maxTokens,
      }),
      signal: controller ? controller.signal : undefined,
    });
    const latencyMs = Date.now() - startedAt;
    const retryAfterRaw = resp.headers?.get?.("retry-after");
    const retryAfterSec = retryAfterRaw && Number.isFinite(Number(retryAfterRaw))
      ? Math.max(0, Math.ceil(Number(retryAfterRaw)))
      : 0;
    let data = null;
    try {
      data = await resp.json();
    } catch {
      data = null;
    }
    if (!resp.ok) {
      const apiErr =
        data?.error?.message || data?.message || `HTTP ${resp.status}`;
      return {
        ok: false,
        status: resp.status,
        retryAfterSec,
        error: String(apiErr).slice(0, 240),
        latencyMs,
      };
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return { ok: false, status: resp.status, error: "Пустой ответ от модели", latencyMs };
    }
    return {
      ok: true,
      status: resp.status,
      content: content.trim().slice(0, 3000),
      usage: data?.usage || null,
      model: data?.model || model,
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Сетевая ошибка",
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resolveChatDisplayName(record, deviceId) {
  loadPresenceStore();
  const pEntry = presenceStore[record.code];
  if (deviceId && pEntry?.devices?.[deviceId]?.displayName) {
    return pEntry.devices[deviceId].displayName;
  }
  const acts = Array.isArray(record.activations) ? record.activations : [];
  if (deviceId) {
    const hit = acts.find((a) => a.deviceId === deviceId && a.displayName);
    if (hit) return hit.displayName;
  }
  for (let i = acts.length - 1; i >= 0; i--) {
    if (acts[i]?.displayName) return acts[i].displayName;
  }
  return record.label || "Ученик";
}

function buildEmptyChatThread(record, deviceId) {
  return {
    code: record.code,
    displayName: resolveChatDisplayName(record, deviceId),
    label: record.label || "",
    updatedAt: "",
    unreadByAdmin: 0,
    unreadByUser: 0,
    messages: [],
  };
}

function sanitizeChatMessagesForUser(messages, isAdminUser) {
  if (!Array.isArray(messages)) return [];
  if (isAdminUser) return messages;
  return messages.map((m) => {
    if (!m || typeof m !== "object") return m;
    const { aiProvider: _p, aiModel: _m, ...rest } = m;
    return rest;
  });
}

async function maybeReplyWithDeepSeek(
  thread,
  latestContext,
  userCode,
  contextMeta = null,
  isAdminUser = false,
  scopeKey = "general"
) {
  const cfg = loadAiConfig();
  if (!isAiConfigured(cfg)) {
    return null;
  }

  if (!isAdminUser) {
    const quota = getUserQuotaSnapshot(userCode, cfg);
    if (quota.usedWeighted >= quota.limitWeighted) {
      return {
        quotaExceeded: true,
        escalateAdmin: true,
        text: "Дневной заряд ИИ-наставника на сегодня исчерпан (обновится в 00:00 МСК). Твой вопрос передан первоадмину — он ответит здесь.",
      };
    }
  }

  const basePrompt = cfg.systemPrompt.includes("встроенный 2D-рендерер")
    ? cfg.systemPrompt
    : `${cfg.systemPrompt}\n\n${SMILES_CAPABILITY_RULE}`;

  const screenContext = cfg.includeLessonContext
    ? extractDetailedContextForAi(latestContext || "", contextMeta)
    : "";
  const systemContent = screenContext
    ? `${basePrompt}\n\n[Текущий экран ученика — используй точно, но не спойлери ответ сразу]:\n${screenContext}`
    : basePrompt;

  const limitMsgs = Math.max(1, Number(cfg.historyMessages || 6));
  const activeScope = typeof scopeKey === "string" && scopeKey ? scopeKey : "general";
  const scopedMessages = (Array.isArray(thread.messages) ? thread.messages : []).filter(
    (m) => (m.scopeKey || "general") === activeScope
  );
  const recent = scopedMessages.slice(-limitMsgs);
  const apiMessages = [
    { role: "system", content: systemContent },
    ...recent.map((m) => ({
      role: m.sender === "user" ? "user" : "assistant",
      content: m.context ? `[Где ученик: ${m.context}]\n${m.text}` : m.text,
    })),
  ];

  const maxOut = Number(cfg.maxOutputTokens || 420);
  let callRes = null;
  let usedProvider = "fallback";

  // 1. Try Primary (free Google AI Studio) if enabled & not cooling down
  const hasPrimary = Boolean(cfg.primaryEnabled && cfg.primaryApiKey && cfg.primaryApiKey.trim());
  if (hasPrimary && Date.now() >= primaryCooldownUntilMs) {
    const pRes = await callOpenAiCompatible(
      cfg.primaryBaseUrl,
      cfg.primaryApiKey,
      cfg.primaryModel,
      apiMessages,
      maxOut,
      18000
    );
    if (pRes.ok) {
      primaryConsecutive429 = 0;
      primaryCooldownUntilMs = 0;
      primaryLastError = "";
      callRes = pRes;
      usedProvider = "primary";
    } else {
      primaryLastError = `${pRes.status ? `HTTP ${pRes.status}: ` : ""}${pRes.error || "error"}`;
      if (pRes.status === 429) {
        primaryConsecutive429 += 1;
        const coolSec = Math.max(
          pRes.retryAfterSec || 0,
          primaryConsecutive429 >= 3 ? 600 : 60
        );
        primaryCooldownUntilMs = Date.now() + coolSec * 1000;
      } else if (pRes.status === 400 || pRes.status === 401 || pRes.status === 403) {
        primaryCooldownUntilMs = Date.now() + 300 * 1000;
      } else {
        primaryCooldownUntilMs = Date.now() + 30 * 1000;
      }
    }
  }

  // 2. Fallback to DeepSeek if Primary is off, cooling down, or failed
  if (!callRes && cfg.apiKey && cfg.apiKey.trim()) {
    const dRes = await callOpenAiCompatible(
      cfg.baseUrl,
      cfg.apiKey,
      cfg.model,
      apiMessages,
      maxOut,
      25000
    );
    if (dRes.ok) {
      callRes = dRes;
      usedProvider = "fallback";
    }
  }

  if (!callRes || !callRes.ok) {
    return null;
  }

  const fallbackUsage = callRes.usage || {
    prompt_cache_hit_tokens: Math.round(systemContent.length * 0.55),
    prompt_cache_miss_tokens: Math.round(
      recent.reduce((acc, m) => acc + String(m.text || "").length, 0) * 0.6
    ),
    completion_tokens: Math.round(callRes.content.length * 0.6),
  };
  recordAiUsage(userCode, fallbackUsage, usedProvider);

  const hasCallAdmin = callRes.content.includes("[CALL_ADMIN]");
  const cleaned = callRes.content.replace(/\[CALL_ADMIN\]/g, "").trim();
  return {
    text: cleaned || "Передал вопрос первоадмину — он скоро ответит здесь.",
    escalateAdmin: hasCallAdmin,
    provider: usedProvider,
    model: String(callRes.model || (usedProvider === "primary" ? cfg.primaryModel : cfg.model) || "").slice(0, 80),
  };
}

function loadLatestApkMeta() {
  if (!fs.existsSync(APK_LATEST_META_FILE) || !fs.existsSync(APK_LATEST_BIN_FILE)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(APK_LATEST_META_FILE, "utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const versionCode = Number(parsed.versionCode);
    const versionName = typeof parsed.versionName === "string" ? parsed.versionName.trim() : "";
    if (!Number.isFinite(versionCode) || versionCode < 1 || !versionName) return null;
    return {
      versionCode: Math.floor(versionCode),
      versionName,
      changelog: typeof parsed.changelog === "string" ? parsed.changelog : "",
      mandatory: Boolean(parsed.mandatory),
      sha256: typeof parsed.sha256 === "string" ? parsed.sha256 : "",
      sizeBytes: Number(parsed.sizeBytes) || fs.statSync(APK_LATEST_BIN_FILE).size,
      publishedAt: typeof parsed.publishedAt === "string" ? parsed.publishedAt : "",
    };
  } catch {
    return null;
  }
}

function receiveApkStream(req, tmpFilePath, maxBytes) {
  return new Promise((resolve, reject) => {
    ensureDir(path.dirname(tmpFilePath));
    const ws = fs.createWriteStream(tmpFilePath);
    const hash = crypto.createHash("sha256");
    let sizeBytes = 0;
    const magic = Buffer.alloc(4);
    let magicLen = 0;
    let settled = false;

    const cleanupAndReject = (err) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      try {
        if (fs.existsSync(tmpFilePath)) fs.rmSync(tmpFilePath, { force: true });
      } catch {
        // ignore cleanup error
      }
      reject(err);
    };

    req.on("data", (chunk) => {
      if (settled) return;
      sizeBytes += chunk.length;
      if (sizeBytes > maxBytes) {
        req.pause();
        cleanupAndReject(new Error("BODY_TOO_LARGE"));
        return;
      }
      hash.update(chunk);
      if (magicLen < 4) {
        const copyLen = Math.min(4 - magicLen, chunk.length);
        chunk.copy(magic, magicLen, 0, copyLen);
        magicLen += copyLen;
      }
      ws.write(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      ws.end();
    });

    ws.on("finish", () => {
      if (settled) return;
      settled = true;
      resolve({
        sizeBytes,
        sha256: hash.digest("hex"),
        validZipMagic:
          magicLen === 4 &&
          magic[0] === 0x50 &&
          magic[1] === 0x4b &&
          magic[2] === 0x03 &&
          magic[3] === 0x04,
      });
    });

    req.on("error", (err) => cleanupAndReject(err));
    ws.on("error", (err) => cleanupAndReject(err));
  });
}

// ==================== MEDIA SIGNING ====================

function signMediaUrl(rawPath) {
  const filename = path.basename(String(rawPath || ""));
  if (!filename) return rawPath;
  const exp = Math.floor(Date.now() / 1000) + MEDIA_TOKEN_TTL_SEC;
  const sig = crypto
    .createHmac("sha256", getMediaSecret())
    .update(`${filename}:${exp}`)
    .digest("hex")
    .slice(0, 24);
  return `/api/media/${encodeURIComponent(filename)}?t=${exp}.${sig}`;
}

function verifyMediaToken(filename, token) {
  if (typeof token !== "string" || !token.includes(".")) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) return false;
  const expected = crypto
    .createHmac("sha256", getMediaSecret())
    .update(`${filename}:${expStr}`)
    .digest("hex")
    .slice(0, 24);
  if (!sig || sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

// ==================== HTTP HELPERS ====================

function applyCorsAndSecurityHeaders(req, res) {
  const allowedCfg = (process.env.CORS_ORIGINS || "*").trim();
  const origin = req.headers.origin;
  if (allowedCfg === "*") {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (origin) {
    const allowedList = allowedCfg.split(",").map((s) => s.trim()).filter(Boolean);
    if (allowedList.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-access-key, x-device-id");
  res.setHeader("Access-Control-Max-Age", "86400");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
}

function sendJson(req, res, status, payload) {
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const acceptEnc = String(req.headers["accept-encoding"] || "");
  if (raw.length > 1024 && acceptEnc.includes("gzip")) {
    const gz = zlib.gzipSync(raw);
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    res.end(gz);
    return;
  }
  res.end(raw);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function getHeaderKey(req) {
  const raw = req.headers["x-access-key"];
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase();
}

function getHeaderDeviceId(req) {
  const raw = req.headers["x-device-id"];
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, 80);
}

function requireValidUser(req, res, keys) {
  const headerKey = getHeaderKey(req);
  if (!headerKey) {
    sendJson(req, res, 401, { ok: false, error: "Требуется ключ доступа" });
    return null;
  }
  const found = keys.find((k) => k.code === headerKey);
  if (!found) {
    sendJson(req, res, 401, { ok: false, error: "Ключ недействителен" });
    return null;
  }
  if (found.revoked) {
    sendJson(req, res, 403, { ok: false, error: "Ключ отозван администратором" });
    return null;
  }
  if (isKeyExpired(found)) {
    sendJson(req, res, 403, { ok: false, error: "Срок действия ключа истёк" });
    return null;
  }
  const deviceId = getHeaderDeviceId(req);
  if (found.role === "user" && deviceId) {
    const activations = Array.isArray(found.activations) ? found.activations : [];
    if (!activations.some((a) => a.deviceId === deviceId)) {
      sendJson(req, res, 401, {
        ok: false,
        code: "DEVICE_REVOKED",
        error: "Сессия устройства сброшена администратором. Войдите по ключу заново.",
      });
      return null;
    }
  }
  return {
    record: found,
    access: sanitizeAccessConfig(found.access, found.role),
    deviceId,
  };
}

function requireAdmin(req, res, keys) {
  const headerKey = getHeaderKey(req);
  if (!headerKey) {
    sendJson(req, res, 401, { ok: false, error: "Требуется ключ доступа" });
    return null;
  }
  const found = keys.find((k) => k.code === headerKey);
  if (!found || found.revoked) {
    sendJson(req, res, 403, { ok: false, error: "Ключ недействителен или отозван" });
    return null;
  }
  if (found.role !== "root_admin" && found.role !== "admin") {
    sendJson(req, res, 403, { ok: false, error: "Недостаточно прав (нужен ключ администратора)" });
    return null;
  }
  return found;
}

function requirePerm(req, res, keys, perm) {
  const actor = requireAdmin(req, res, keys);
  if (!actor) return null;
  const perms = getRecordPermissions(actor);
  if (!perms[perm]) {
    sendJson(req, res, 403, { ok: false, error: `Недостаточно прав (${perm})` });
    return null;
  }
  return actor;
}

function classifyTelemetryBucket(pathname) {
  if (pathname.startsWith("/api/calendar") || pathname.startsWith("/api/admin/calendar")) return "calendar";
  if (pathname.startsWith("/api/chat") || pathname.startsWith("/api/admin/ai-config")) return "ai";
  if (pathname.startsWith("/api/real-problem") || pathname.startsWith("/api/quick-problem")) return "bank";
  if (pathname === "/api/ping" || pathname.startsWith("/api/control/")) return "sync";
  return "api";
}

function isStudentInAdminScope(studentRec, actor) {
  const scope = getRecordAdminScope(actor);
  const stSchool = studentRec.schoolId || DEFAULT_SCHOOL_ID;
  if (stSchool !== scope.schoolId) return false;
  if (scope.allSchool) return true;
  const profile = controlStore.getProfile(studentRec.code, studentRec.label);
  const stGrade = profile.grade || "";
  const stTracks = Array.isArray(studentRec.access?.allowedTracks)
    ? studentRec.access.allowedTracks
    : [];
  const gradeOk =
    !stGrade || scope.allowedGrades.includes(String(stGrade));
  const trackOk =
    stTracks.length === 0 || stTracks.some((t) => scope.allowedTracks.includes(t));
  return gradeOk && trackOk;
}

// ==================== API MIDDLEWARE ====================

export function createApiMiddleware() {
  loadKeysStore();
  loadPresenceStore();
  getMediaSecret();
  reloadContentCaches();

  if (!calendarSchedulerTimer) {
    calendarSchedulerTimer = setInterval(() => {
      if (!isCalendarEnabled()) return;
      try {
        controlStore.runCalendarTick(loadKeysStore(), Date.now(), {
          deliveryEnabled: isDeliveryEnabled(),
        });
      } catch {
        // non-fatal scheduler tick
      }
    }, 30_000);
    if (typeof calendarSchedulerTimer.unref === "function") {
      calendarSchedulerTimer.unref();
    }
  }

  return async function olympChemApiMiddleware(req, res, next) {
    const reqUrl = req.url || "/";
    if (!reqUrl.startsWith("/api/")) {
      if (typeof next === "function") next();
      return;
    }

    applyCorsAndSecurityHeaders(req, res);
    const method = (req.method || "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(reqUrl, "http://localhost");
    const pathname = url.pathname;
    const reqStartMs = Date.now();
    const reqId = crypto.randomBytes(4).toString("hex");
    const bucket = classifyTelemetryBucket(pathname);
    res.setHeader("X-Request-Id", reqId);
    const origEnd = res.end.bind(res);
    let telemetryRecorded = false;
    res.end = (...args) => {
      if (!telemetryRecorded) {
        telemetryRecorded = true;
        controlStore.recordTelemetry(bucket, Date.now() - reqStartMs, res.statusCode || 200, {
          reqId,
        });
      }
      return origEnd(...args);
    };

    try {
      const activeFault = controlStore.getActiveFault(bucket);
      if (
        activeFault &&
        !pathname.startsWith("/api/admin/control/system") &&
        !pathname.startsWith("/api/health") &&
        !pathname.startsWith("/api/auth/")
      ) {
        if (activeFault.latencyMs > 0) {
          await new Promise((r) => setTimeout(r, Math.min(2000, activeFault.latencyMs)));
        }
        sendJson(req, res, activeFault.status || 500, {
          ok: false,
          code: activeFault.code || "SIMULATED_FAULT",
          error: "Временный сбой сервиса (тестовая имитация)",
        });
        return;
      }
      // Health check
      if (method === "GET" && pathname === "/api/health") {
        const stats = getServerStatsSummary();
        sendJson(req, res, 200, {
          ok: true,
          mode: "server",
          ...stats,
          uptimeSec: Math.round(process.uptime()),
        });
        return;
      }

      // Auth: login
      if (method === "POST" && pathname === "/api/auth/login") {
        const body = await readJsonBody(req);
        const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
        const displayName =
          typeof body.displayName === "string" ? body.displayName.trim().slice(0, 60) : "";
        const deviceId =
          typeof body.deviceId === "string" && body.deviceId.trim()
            ? body.deviceId.trim().slice(0, 80)
            : `dev-${crypto.randomBytes(4).toString("hex")}`;
        const deviceLabel =
          typeof body.deviceLabel === "string" ? body.deviceLabel.trim().slice(0, 80) : "";
        const ip = getClientIp(req);

        if (!code) {
          sendJson(req, res, 400, { ok: false, error: "Введите ключ доступа" });
          return;
        }

        const keys = loadKeysStore();
        const idx = keys.findIndex((k) => k.code === code);
        if (idx === -1) {
          sendJson(req, res, 401, { ok: false, error: "Неверный ключ доступа" });
          return;
        }

        const record = keys[idx];
        if (record.revoked) {
          sendJson(req, res, 403, { ok: false, error: "Ключ деактивирован администратором" });
          return;
        }
        if (isKeyExpired(record)) {
          sendJson(req, res, 403, { ok: false, error: "Срок действия ключа истёк" });
          return;
        }

        const activations = Array.isArray(record.activations) ? [...record.activations] : [];
        const existingActIdx = activations.findIndex((a) => a.deviceId === deviceId);
        const fallbackName =
          displayName ||
          (record.role === "root_admin"
            ? "Первоадмин"
            : record.role === "admin"
            ? "Администратор"
            : record.label || "Участник");

        if (existingActIdx === -1) {
          if (record.maxUses !== null && record.usedCount >= record.maxUses) {
            sendJson(req, res, 403, {
              ok: false,
              error: `Лимит активаций ключа исчерпан (${record.usedCount}/${record.maxUses})`,
            });
            return;
          }
          activations.push({
            deviceId,
            displayName: fallbackName,
            deviceLabel: deviceLabel || undefined,
            ip,
            at: new Date().toISOString(),
          });
        } else {
          activations[existingActIdx] = {
            ...activations[existingActIdx],
            displayName: displayName || activations[existingActIdx].displayName || fallbackName,
            deviceLabel: deviceLabel || activations[existingActIdx].deviceLabel,
            ip,
            at: new Date().toISOString(),
          };
        }

        keys[idx] = {
          ...record,
          activations,
          usedCount: activations.length,
        };
        saveKeysStore(keys);
        recordPresence(record.code, deviceId, {
          displayName: fallbackName,
          deviceLabel,
          ip,
          activity: "Вход в приложение",
        });
        recordActivityEvent(record, deviceId, {
          displayName: fallbackName,
          deviceLabel,
          ip,
          type: "login",
          title: "Вход в приложение",
        });

        sendJson(req, res, 200, {
          ok: true,
          session: {
            code: record.code,
            role: record.role,
            label: record.label,
            displayName: fallbackName,
            access: sanitizeAccessConfig(record.access, record.role),
            ...(record.role === "root_admin" || record.role === "admin"
              ? {
                  permissions: getRecordPermissions(record),
                  adminScope: getRecordAdminScope(record),
                }
              : {}),
          },
        });
        return;
      }

      // Auth: verify current key
      if (method === "GET" && pathname === "/api/auth/verify") {
        ensureFreshContent();
        const code = getHeaderKey(req);
        if (!code) {
          sendJson(req, res, 200, { valid: false });
          return;
        }
        const keys = loadKeysStore();
        const found = keys.find((k) => k.code === code);
        if (!found || found.revoked || isKeyExpired(found)) {
          sendJson(req, res, 200, { valid: false });
          return;
        }
        const deviceId = getHeaderDeviceId(req);
        if (found.role === "user" && deviceId) {
          const activations = Array.isArray(found.activations) ? found.activations : [];
          if (!activations.some((a) => a.deviceId === deviceId)) {
            sendJson(req, res, 200, { valid: false, reason: "DEVICE_REVOKED" });
            return;
          }
        }
        sendJson(req, res, 200, {
          valid: true,
          role: found.role,
          label: found.label,
          access: sanitizeAccessConfig(found.access, found.role),
          curriculumVersion,
          ...(found.role === "root_admin" || found.role === "admin"
            ? {
                permissions: getRecordPermissions(found),
                adminScope: getRecordAdminScope(found),
              }
            : {}),
        });
        return;
      }

      // Presence heartbeat
      if (method === "POST" && pathname === "/api/ping") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const body = await readJsonBody(req);
        const ip = getClientIp(req);
        const devId = auth.deviceId || getHeaderDeviceId(req);
        const nextActivity = typeof body.activity === "string" ? body.activity.trim().slice(0, 140) : "";
        const prevDevActivity =
          devId && ensurePresenceEntry(auth.record.code).devices?.[devId]?.currentActivity
            ? ensurePresenceEntry(auth.record.code).devices[devId].currentActivity
            : "";
        recordPresence(auth.record.code, devId, {
          displayName: typeof body.displayName === "string" ? body.displayName : undefined,
          deviceLabel: typeof body.deviceLabel === "string" ? body.deviceLabel : undefined,
          ip,
          activity: nextActivity || undefined,
          progressSummary: body.progressSummary,
          progressDetail: body.progressDetail,
        });
        if (nextActivity && nextActivity !== prevDevActivity) {
          recordActivityEvent(auth.record, devId, {
            displayName: typeof body.displayName === "string" ? body.displayName : undefined,
            deviceLabel: typeof body.deviceLabel === "string" ? body.deviceLabel : undefined,
            ip,
            type: "nav",
            title: nextActivity,
          });
        }

        const chatsStore = loadSupportChats();
        const isAdminRole = auth.record.role === "root_admin" || auth.record.role === "admin";
        const adminCodeSet = new Set(
          keys.filter((k) => k.role === "root_admin" || k.role === "admin").map((k) => k.code)
        );
        const unreadAdminChats = isAdminRole
          ? Object.values(chatsStore).reduce(
              (sum, t) =>
                t && !adminCodeSet.has(t.code) ? sum + Number(t.unreadByAdmin || 0) : sum,
              0
            )
          : 0;
        const unreadUserChats = Number(chatsStore[auth.record.code]?.unreadByUser || 0);

        sendJson(req, res, 200, {
          ok: true,
          valid: true,
          serverTime: new Date().toISOString(),
          curriculumVersion,
          realVersion,
          access: auth.access,
          unreadAdminChats,
          unreadUserChats,
        });
        return;
      }

      // Client-side learning activity event logging (steps, solved problems, mistakes, hints)
      if (method === "POST" && pathname === "/api/activity/event") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const body = await readJsonBody(req);
        const type = typeof body.type === "string" ? body.type.trim() : "";
        if (!ALLOWED_CLIENT_ACTIVITY_TYPES.has(type)) {
          sendJson(req, res, 400, { ok: false, error: "Неподдерживаемый тип события" });
          return;
        }
        const ip = getClientIp(req);
        const devId = auth.deviceId || getHeaderDeviceId(req);
        const displayName = typeof body.displayName === "string" ? body.displayName : undefined;
        const deviceLabel = typeof body.deviceLabel === "string" ? body.deviceLabel : undefined;

        if (body.progressSummary || body.progressDetail || displayName || deviceLabel) {
          recordPresence(auth.record.code, devId, {
            displayName,
            deviceLabel,
            ip,
            progressSummary: body.progressSummary,
            progressDetail: body.progressDetail,
          });
        }

        let title = typeof body.title === "string" ? body.title.trim() : "";
        if (!title) {
          if (body.lessonId && lessonMap.has(body.lessonId)) {
            title = lessonMap.get(body.lessonId).lesson.title;
          } else if (body.problemId && quickProblemMap.has(body.problemId)) {
            title = quickProblemMap.get(body.problemId).title;
          } else if (body.realProblemId && realProblemMap.has(Number(body.realProblemId))) {
            const rp = realProblemMap.get(Number(body.realProblemId));
            title = `#${rp.id} · ${rp.title}`;
          } else {
            title = "Учебное действие";
          }
        }
        const detail = typeof body.detail === "string" ? body.detail.trim() : "";

        recordActivityEvent(auth.record, devId, {
          displayName,
          deviceLabel,
          ip,
          type,
          title,
          detail,
          lessonId: typeof body.lessonId === "string" ? body.lessonId : undefined,
          stepIndex: typeof body.stepIndex === "number" ? body.stepIndex : undefined,
          problemId: typeof body.problemId === "string" ? body.problemId : undefined,
          realProblemId: typeof body.realProblemId === "number" ? body.realProblemId : undefined,
        });

        sendJson(req, res, 200, { ok: true });
        return;
      }

      // APK Self-Update endpoints
      if (method === "GET" && pathname === "/api/app-update/version") {
        const meta = loadLatestApkMeta();
        if (!meta) {
          sendJson(req, res, 200, { ok: true, available: false });
          return;
        }
        sendJson(req, res, 200, {
          ok: true,
          available: true,
          ...meta,
          downloadUrl: "/api/app-update/download",
        });
        return;
      }

      if ((method === "GET" || method === "HEAD") && pathname === "/api/app-update/download") {
        if (!fs.existsSync(APK_LATEST_BIN_FILE)) {
          sendJson(req, res, 404, { ok: false, error: "APK файл ещё не загружен на сервер" });
          return;
        }
        const stat = fs.statSync(APK_LATEST_BIN_FILE);
        const meta = loadLatestApkMeta();
        const safeVer = (meta?.versionName || "latest").replace(/[^a-zA-Z0-9._-]/g, "_");
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/vnd.android.package-archive");
        res.setHeader("Content-Length", String(stat.size));
        res.setHeader("Content-Disposition", `attachment; filename="olympchem-v${safeVer}.apk"`);
        res.setHeader("Cache-Control", "no-store");
        if (method === "HEAD") {
          res.end();
          return;
        }
        fs.createReadStream(APK_LATEST_BIN_FILE).pipe(res);
        return;
      }

      if (method === "POST" && pathname === "/api/admin/app-update/upload") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const rawCode = url.searchParams.get("versionCode") || req.headers["x-apk-version-code"] || "";
        const rawName = url.searchParams.get("versionName") || req.headers["x-apk-version-name"] || "";
        const rawChangelog = url.searchParams.get("changelog") || req.headers["x-apk-changelog"] || "";
        const rawMandatory = url.searchParams.get("mandatory") || req.headers["x-apk-mandatory"] || "";

        const versionCode = Number(rawCode);
        const versionName = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
        if (!Number.isFinite(versionCode) || versionCode < 1 || !versionName) {
          sendJson(req, res, 400, {
            ok: false,
            error: "Укажите корректные параметры versionCode (>= 1) и versionName",
          });
          return;
        }

        ensureDir(APK_RELEASES_DIR);
        const tmpApkPath = path.join(
          APK_RELEASES_DIR,
          `olympchem-upload.${process.pid}.${Date.now()}.tmp`
        );

        const uploaded = await receiveApkStream(req, tmpApkPath, MAX_APK_BYTES);
        if (uploaded.sizeBytes < 1024 || !uploaded.validZipMagic) {
          try {
            if (fs.existsSync(tmpApkPath)) fs.rmSync(tmpApkPath, { force: true });
          } catch {
            // ignore
          }
          sendJson(req, res, 400, {
            ok: false,
            error: "Загруженный файл не является корректным APK (ZIP-архивом)",
          });
          return;
        }

        try {
          fs.renameSync(tmpApkPath, APK_LATEST_BIN_FILE);
        } catch {
          fs.copyFileSync(tmpApkPath, APK_LATEST_BIN_FILE);
          try {
            fs.rmSync(tmpApkPath, { force: true });
          } catch {
            // ignore
          }
        }

        const release = {
          versionCode: Math.floor(versionCode),
          versionName,
          changelog: String(rawChangelog || "").trim().slice(0, 600),
          mandatory: rawMandatory === "1" || rawMandatory === "true",
          sha256: uploaded.sha256,
          sizeBytes: uploaded.sizeBytes,
          publishedAt: new Date().toISOString(),
        };
        writeFileAtomic(APK_LATEST_META_FILE, JSON.stringify(release, null, 2));

        sendJson(req, res, 200, { ok: true, release });
        return;
      }

      // Support chat: user messages
      if (method === "GET" && pathname === "/api/chat/messages") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const scopeParam = sanitizeScopeQuery(url.searchParams.get("scope") || "");
        const chats = loadSupportChats();
        const existing = chats[auth.record.code];
        const allMsgs = Array.isArray(existing?.messages) ? existing.messages : [];
        const visibleMsgs =
          scopeParam && scopeParam !== "all"
            ? allMsgs.filter((m) => (m.scopeKey || "general") === scopeParam)
            : allMsgs;

        const isAdminUser =
          auth.record.role === "root_admin" || auth.record.role === "admin";
        const thread = existing
          ? {
              code: auth.record.code,
              displayName: existing.displayName || resolveChatDisplayName(auth.record, auth.deviceId),
              label: existing.label ?? auth.record.label ?? "",
              updatedAt: existing.updatedAt || "",
              unreadByAdmin: Number(existing.unreadByAdmin || 0),
              unreadByUser: Number(existing.unreadByUser || 0),
              messages: sanitizeChatMessagesForUser(visibleMsgs, isAdminUser),
            }
          : buildEmptyChatThread(auth.record, auth.deviceId);

        const cfg = loadAiConfig();
        const quota = isAdminUser
          ? {
              enabled: isAiConfigured(cfg),
              usedWeighted: 0,
              limitWeighted: Number(cfg.dailyWeightedTokenLimit || 10000),
              remainingPct: 100,
              maxMessageChars: 2000,
              todayRequests: 0,
            }
          : getUserQuotaSnapshot(auth.record.code, cfg);
        sendJson(req, res, 200, {
          ok: true,
          mode: getChatAiMode(),
          quota,
          scopeKey: scopeParam || "all",
          allMessagesCount: allMsgs.length,
          thread,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/chat/send") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const cfg = loadAiConfig();
        const isAdminUser =
          auth.record.role === "root_admin" || auth.record.role === "admin";
        const aiMode = isAiConfigured(cfg) ? "deepseek" : "human";
        const maxLen = isAdminUser
          ? 2000
          : aiMode === "deepseek"
          ? Number(cfg.maxMessageChars || 200)
          : 2000;

        const body = await readJsonBody(req);
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (text.length < 1 || text.length > maxLen) {
          sendJson(req, res, 400, {
            ok: false,
            error: `Сообщение должно содержать от 1 до ${maxLen} символов`,
          });
          return;
        }
        const rawContext = typeof body.context === "string" ? body.context.trim() : "";
        const context = rawContext ? rawContext.slice(0, 240) : undefined;
        const contextMeta = sanitizeContextMeta(body.contextMeta);
        const scopeKey = computeChatScopeKey(contextMeta, context);
        const returnCurrentOnly = body.returnScope === "current";
        const directToAdmin = !isAdminUser && body.escalate === true;
        const clientMsgId =
          typeof body.clientMsgId === "string" && body.clientMsgId.trim()
            ? body.clientMsgId.trim().slice(0, 80)
            : "";

        const chats = loadSupportChats();
        const nowIso = new Date().toISOString();
        const senderName = resolveChatDisplayName(auth.record, auth.deviceId);
        const existing = chats[auth.record.code] || buildEmptyChatThread(auth.record, auth.deviceId);
        const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];

        // Idempotent replay check by clientMsgId
        if (clientMsgId && messages.some((m) => m.clientMsgId === clientMsgId)) {
          const dupQuota = isAdminUser
            ? {
                enabled: aiMode === "deepseek",
                usedWeighted: 0,
                limitWeighted: Number(cfg.dailyWeightedTokenLimit || 10000),
                remainingPct: 100,
                maxMessageChars: 2000,
                todayRequests: 0,
              }
            : getUserQuotaSnapshot(auth.record.code, cfg);
          const rawMsgsDup = returnCurrentOnly
            ? messages.filter((m) => (m.scopeKey || "general") === scopeKey)
            : messages;
          sendJson(req, res, 200, {
            ok: true,
            deduped: true,
            mode: aiMode,
            quota: dupQuota,
            scopeKey,
            allMessagesCount: messages.length,
            thread: { ...existing, messages: sanitizeChatMessagesForUser(rawMsgsDup, isAdminUser) },
          });
          return;
        }

        const userMsgId = `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
        const userMsg = {
          id: userMsgId,
          ...(clientMsgId ? { clientMsgId } : {}),
          sender: "user",
          senderName,
          text,
          scopeKey,
          ...(directToAdmin ? { escalated: true } : {}),
          ...(context ? { context } : {}),
          at: nowIso,
        };
        messages.push(userMsg);

        const thread = {
          code: auth.record.code,
          displayName: senderName,
          label: auth.record.label || existing.label || "",
          updatedAt: nowIso,
          unreadByAdmin: Number(existing.unreadByAdmin || 0),
          unreadByUser: Number(existing.unreadByUser || 0),
          messages,
        };

        let escalatedNow = false;
        if (aiMode !== "deepseek") {
          if (!isAdminUser) {
            thread.unreadByAdmin += 1;
            escalatedNow = true;
            userMsg.escalated = true;
          }
        } else if (directToAdmin) {
          thread.unreadByAdmin += 1;
          escalatedNow = true;
        } else {
          const aiStart = Date.now();
          const aiRes = await maybeReplyWithDeepSeek(
            thread,
            context,
            auth.record.code,
            contextMeta,
            isAdminUser,
            scopeKey
          );
          if (aiRes?.text) {
            controlStore.recordTelemetry("ai", Date.now() - aiStart, 200, { reqId });
            const aiNow = new Date().toISOString();
            thread.messages.push({
              id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
              sender: "ai",
              senderName: "ИИ-наставник",
              text: aiRes.text,
              scopeKey,
              ...(aiRes.provider ? { aiProvider: aiRes.provider } : {}),
              ...(aiRes.model ? { aiModel: String(aiRes.model).slice(0, 80) } : {}),
              at: aiNow,
            });
            thread.updatedAt = aiNow;
            if (!isAdminUser && aiRes.escalateAdmin) {
              thread.unreadByAdmin += 1;
              escalatedNow = true;
              userMsg.escalated = true;
            }
          } else if (!isAdminUser) {
            controlStore.recordTelemetry("ai", Date.now() - aiStart, 502, { reqId, errorCode: "AI_FALLBACK_ADMIN" });
            thread.unreadByAdmin += 1;
            escalatedNow = true;
            userMsg.escalated = true;
          }
        }

        if (escalatedNow && !isAdminUser) {
          controlStore.ensureEscalatedTicket({
            code: auth.record.code,
            displayName: senderName,
            label: auth.record.label || "",
            context,
            contextMeta,
            reason: directToAdmin ? "student_request" : "ai_escalation",
            messageId: userMsgId,
          });
        }

        if (thread.messages.length > 600) {
          thread.messages = thread.messages.slice(-600);
        }

        chats[auth.record.code] = thread;
        saveSupportChats(chats);

        recordActivityEvent(auth.record, auth.deviceId || getHeaderDeviceId(req), {
          displayName: senderName,
          ip: getClientIp(req),
          type: "chat_msg",
          title: context ? `Чат (${context.slice(0, 60)})` : "Сообщение в ИИ-чат",
          detail: text.slice(0, 110),
          lessonId: contextMeta?.lessonId,
          stepIndex: contextMeta?.stepIndex,
          problemId: contextMeta?.problemId,
          realProblemId: contextMeta?.realProblemId,
        });

        const nextQuota = isAdminUser
          ? {
              enabled: aiMode === "deepseek",
              usedWeighted: 0,
              limitWeighted: Number(cfg.dailyWeightedTokenLimit || 10000),
              remainingPct: 100,
              maxMessageChars: 2000,
              todayRequests: 0,
            }
          : getUserQuotaSnapshot(auth.record.code, cfg);

        const rawMsgs = returnCurrentOnly
          ? thread.messages.filter((m) => (m.scopeKey || "general") === scopeKey)
          : thread.messages;
        const responseThread = {
          ...thread,
          messages: sanitizeChatMessagesForUser(rawMsgs, isAdminUser),
        };

        sendJson(req, res, 200, {
          ok: true,
          mode: aiMode,
          quota: nextQuota,
          scopeKey,
          allMessagesCount: thread.messages.length,
          thread: responseThread,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/chat/read") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const chats = loadSupportChats();
        if (chats[auth.record.code] && chats[auth.record.code].unreadByUser) {
          chats[auth.record.code].unreadByUser = 0;
          saveSupportChats(chats);
        }

        sendJson(req, res, 200, { ok: true });
        return;
      }

      // Admin AI mentor configuration & live test
      if (method === "GET" && pathname === "/api/admin/ai-config") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const cfg = loadAiConfig();
        sendJson(req, res, 200, {
          ok: true,
          config: sanitizeAiConfigForClient(cfg),
          usage: getUsageSummary(loadAiUsage(), cfg),
          defaultPrompt: DEFAULT_MENTOR_SYSTEM_PROMPT,
        });
        return;
      }

      if (method === "PUT" && pathname === "/api/admin/ai-config") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        const current = loadAiConfig();
        const nextCfg = sanitizeAiConfigInput(body, current);
        saveAiConfig(nextCfg);
        primaryCooldownUntilMs = 0;
        primaryConsecutive429 = 0;
        primaryLastError = "";

        sendJson(req, res, 200, {
          ok: true,
          config: sanitizeAiConfigForClient(nextCfg),
          usage: getUsageSummary(loadAiUsage(), nextCfg),
          defaultPrompt: DEFAULT_MENTOR_SYSTEM_PROMPT,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/ai-config/test") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        const current = loadAiConfig();
        const probeCfg = sanitizeAiConfigInput(body, current);
        const target = body.target === "primary" ? "primary" : "fallback";

        const endpointUrl =
          target === "primary" ? probeCfg.primaryBaseUrl : probeCfg.baseUrl;
        const probeKey =
          target === "primary" ? probeCfg.primaryApiKey : probeCfg.apiKey;
        const probeModel =
          target === "primary" ? probeCfg.primaryModel : probeCfg.model;

        const resCall = await callOpenAiCompatible(
          endpointUrl,
          probeKey,
          probeModel,
          [
            {
              role: "system",
              content: "Ты — олимпиадный преподаватель химии. Ответь в 1 короткое предложение.",
            },
            { role: "user", content: "Почему Cu(OH)2 растворяется в избытке NH3·H2O?" },
          ],
          120,
          20000
        );
        if (!resCall.ok) {
          sendJson(req, res, 200, {
            ok: false,
            target,
            latencyMs: resCall.latencyMs,
            error: resCall.error || "Ошибка запроса к API",
          });
          return;
        }
        if (target === "primary") {
          primaryCooldownUntilMs = 0;
          primaryConsecutive429 = 0;
          primaryLastError = "";
        }
        sendJson(req, res, 200, {
          ok: true,
          target,
          latencyMs: resCall.latencyMs,
          model: resCall.model,
          reply: resCall.content,
          usage: resCall.usage,
        });
        return;
      }

      // Support chat: admin endpoints
      if (method === "GET" && pathname === "/api/admin/chats") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const chats = loadSupportChats();
        const adminCodeSet = new Set(
          keys.filter((k) => k.role === "root_admin" || k.role === "admin").map((k) => k.code)
        );
        const threads = Object.values(chats)
          .filter(
            (t) =>
              t &&
              typeof t === "object" &&
              typeof t.code === "string" &&
              !adminCodeSet.has(t.code)
          )
          .map((t) => ({
            code: t.code,
            displayName: t.displayName || "Ученик",
            label: t.label || "",
            updatedAt: t.updatedAt || "",
            unreadByAdmin: Number(t.unreadByAdmin || 0),
            unreadByUser: Number(t.unreadByUser || 0),
            messages: Array.isArray(t.messages) ? t.messages : [],
          }))
          .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));

        const totalUnread = threads.reduce((sum, t) => sum + t.unreadByAdmin, 0);

        sendJson(req, res, 200, {
          ok: true,
          mode: getChatAiMode(),
          totalUnread,
          threads,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/chats/reply") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        const targetCode = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!targetCode) {
          sendJson(req, res, 400, { ok: false, error: "Не указан ключ ученика" });
          return;
        }
        if (text.length < 1 || text.length > 3000) {
          sendJson(req, res, 400, {
            ok: false,
            error: "Ответ должен содержать от 1 до 3000 символов",
          });
          return;
        }

        const chats = loadSupportChats();
        let thread = chats[targetCode];
        if (!thread) {
          const targetRec = keys.find((k) => k.code === targetCode);
          if (!targetRec) {
            sendJson(req, res, 404, { ok: false, error: "Чат ученика не найден" });
            return;
          }
          thread = buildEmptyChatThread(targetRec, "");
        }

        const nowIso = new Date().toISOString();
        const messages = Array.isArray(thread.messages) ? [...thread.messages] : [];
        const latestUserMsg = [...messages].reverse().find((m) => m.sender === "user");
        const explicitScope = sanitizeScopeQuery(body.scopeKey || "");
        const replyScopeKey = explicitScope || latestUserMsg?.scopeKey || "general";
        messages.push({
          id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          sender: "admin",
          senderName: "Первоадмин",
          text,
          scopeKey: replyScopeKey,
          ...(latestUserMsg?.context ? { context: latestUserMsg.context } : {}),
          at: nowIso,
        });

        const updatedThread = {
          code: targetCode,
          displayName: thread.displayName || "Ученик",
          label: thread.label || "",
          updatedAt: nowIso,
          unreadByAdmin: 0,
          unreadByUser: Number(thread.unreadByUser || 0) + 1,
          messages: messages.length > 600 ? messages.slice(-600) : messages,
        };

        chats[targetCode] = updatedThread;
        saveSupportChats(chats);

        sendJson(req, res, 200, {
          ok: true,
          thread: updatedThread,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/chats/read") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        const targetCode = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
        if (!targetCode) {
          sendJson(req, res, 400, { ok: false, error: "Не указан ключ ученика" });
          return;
        }

        const chats = loadSupportChats();
        if (chats[targetCode] && chats[targetCode].unreadByAdmin) {
          chats[targetCode].unreadByAdmin = 0;
          saveSupportChats(chats);
        }

        sendJson(req, res, 200, { ok: true });
        return;
      }

      // Catalog (lightweight metadata only — zero module steps or problem statements!)
      if (method === "GET" && pathname === "/api/catalog") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        if (!curriculumCache) {
          sendJson(req, res, 404, { ok: false, error: "Файл курса curriculum.json не найден на сервере" });
          return;
        }

        const { access } = auth;
        const tracks = (curriculumCache.tracks || []).map((tr) => {
          const trackUnlocked = access.allowedTracks.includes(tr.id);
          if (!trackUnlocked) {
            return {
              id: tr.id,
              shortSuffix: tr.shortSuffix,
              title: tr.title,
              subtitle: tr.subtitle,
              totalProblems: tr.totalProblems,
              sections: [],
            };
          }
          const sections = (tr.sections || []).map((sec) => {
            const lessons = (sec.lessons || [])
              .filter((l) => isGradeAllowedServer(l.gradeLevel, access))
              .map((l) => ({
                id: l.id,
                index: l.index,
                title: l.title,
                subtitle: l.subtitle,
                gradeLevel: l.gradeLevel,
                inorganicGroup: l.inorganicGroup,
                problemCount: l.problemCount,
                frequencyPct: l.frequencyPct,
                avgDifficulty: l.avgDifficulty,
                stepCount: Array.isArray(l.steps) ? l.steps.length : 0,
                steps: [],
              }));
            return {
              id: sec.id,
              shortName: sec.shortName,
              fullName: sec.fullName,
              headerTitle: sec.headerTitle,
              problemCount: sec.problemCount,
              frequencyPct: sec.frequencyPct,
              avgDifficulty: sec.avgDifficulty,
              lessons,
            };
          });
          return {
            id: tr.id,
            shortSuffix: tr.shortSuffix,
            title: tr.title,
            subtitle: tr.subtitle,
            totalProblems: tr.totalProblems,
            sections,
          };
        });

        const problemBank = access.bankQuick
          ? (curriculumCache.problemBank || [])
              .filter((pb) => isQuickProblemAllowedServer(pb, access))
              .map((pb) => ({
                id: pb.id,
                trackId: pb.trackId,
                section: pb.section,
                inorganicGroup: pb.inorganicGroup,
                gradeLevel: pb.gradeLevel,
                difficulty: pb.difficulty,
                title: pb.title,
                tags: pb.tags,
                stageCount: pb.stageCount ?? pb.step?.chain?.arrows?.length,
                namedReactions: pb.namedReactions,
                exerciseKind: pb.step?.exerciseKind || "choice",
              }))
          : [];

        const trapsCount = access.trapsAccess ? (curriculumCache.trapsDeck || []).length : 0;
        const realProblemsCount =
          access.bankReal && realDatasetCache
            ? (realDatasetCache.problems || []).filter((rp) => isRealProblemAllowedServer(rp, access)).length
            : 0;

        sendJson(req, res, 200, {
          ok: true,
          version: curriculumVersion,
          generatedAt: curriculumCache.generatedAt,
          totalValidProblems: curriculumCache.totalValidProblems || 773,
          tracks,
          problemBank,
          trapsCount,
          realProblemsCount,
        });
        return;
      }

      // Single Lesson on click
      if (method === "GET" && pathname.startsWith("/api/lesson/")) {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const lessonId = decodeURIComponent(pathname.slice("/api/lesson/".length)).trim();
        const hit = lessonMap.get(lessonId);
        if (!hit) {
          sendJson(req, res, 404, { ok: false, error: "Модуль не найден" });
          return;
        }
        const { lesson, trackId } = hit;
        if (!auth.access.allowedTracks.includes(trackId) || !isGradeAllowedServer(lesson.gradeLevel, auth.access)) {
          sendJson(req, res, 403, { ok: false, error: "Этот модуль не входит в ваш тариф подписки" });
          return;
        }

        const rate = checkAndRecordFetch(auth.record.code, `lesson:${lessonId}`, auth.record.role);
        if (!rate.allowed) {
          sendJson(req, res, 429, {
            ok: false,
            code: "RATE_LIMITED",
            error: "Превышен суточный или часовой лимит открытий заданий. Попробуйте позже.",
          });
          return;
        }

        const payloadLesson =
          auth.record.role === "user" ? watermarkLesson(lesson, auth.record.code) : lesson;
        const reqIp = getClientIp(req);
        recordPresence(auth.record.code, auth.deviceId, {
          ip: reqIp,
          activity: `Модуль: ${lesson.title}`,
        });
        recordActivityEvent(auth.record, auth.deviceId, {
          ip: reqIp,
          type: "lesson_open",
          title: lesson.title,
          lessonId: lesson.id,
        });

        sendJson(req, res, 200, {
          ok: true,
          version: curriculumVersion,
          lesson: payloadLesson,
        });
        return;
      }

      // Single Quick Bank problem on click
      if (method === "GET" && pathname.startsWith("/api/quick-problem/")) {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const problemId = decodeURIComponent(pathname.slice("/api/quick-problem/".length)).trim();
        const pb = quickProblemMap.get(problemId);
        if (!pb) {
          sendJson(req, res, 404, { ok: false, error: "Задача не найдена" });
          return;
        }
        if (!isQuickProblemAllowedServer(pb, auth.access)) {
          sendJson(req, res, 403, { ok: false, error: "Нет доступа к этой задаче по тарифу" });
          return;
        }

        const rate = checkAndRecordFetch(auth.record.code, `quick:${problemId}`, auth.record.role);
        if (!rate.allowed) {
          sendJson(req, res, 429, {
            ok: false,
            code: "RATE_LIMITED",
            error: "Превышен лимит открытий заданий. Попробуйте позже.",
          });
          return;
        }

        const payloadProblem =
          auth.record.role === "user" ? watermarkQuickProblem(pb, auth.record.code) : pb;
        const reqIp = getClientIp(req);
        recordPresence(auth.record.code, auth.deviceId, {
          ip: reqIp,
          activity: `Быстрая задача: ${pb.title}`,
        });
        recordActivityEvent(auth.record, auth.deviceId, {
          ip: reqIp,
          type: "quick_open",
          title: pb.title,
          problemId: pb.id,
        });

        sendJson(req, res, 200, {
          ok: true,
          version: curriculumVersion,
          problem: payloadProblem,
        });
        return;
      }

      // Real Problems lightweight catalog (zero statements/solutions)
      if (method === "GET" && pathname === "/api/real-problems/catalog") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        if (!auth.access.bankReal) {
          sendJson(req, res, 403, { ok: false, error: "Архив реальных олимпиад закрыт на вашем тарифе" });
          return;
        }
        if (!realDatasetCache) {
          sendJson(req, res, 404, { ok: false, error: "Архив реальных задач не найден на сервере" });
          return;
        }

        const items = (realDatasetCache.problems || [])
          .filter((rp) => isRealProblemAllowedServer(rp, auth.access))
          .map((rp) => ({
            id: rp.id,
            olympiad: rp.olympiad,
            stage: rp.stage,
            olympiadKey: rp.olympiadKey,
            year: rp.year,
            grade: rp.grade,
            tour: rp.tour,
            problemNum: rp.problemNum,
            title: rp.title,
            lessonTitle: rp.lessonTitle,
            section: rp.section,
            inorganicGroup: rp.inorganicGroup,
            difficulty: rp.difficulty,
            summaryRu: rp.summaryRu,
            keyConcepts: rp.keyConcepts || [],
            namedReactions: rp.namedReactions || [],
            keySubstances: rp.keySubstances || [],
            hasVisualScheme: Boolean(rp.hasVisualScheme),
            visualKind: rp.visualKind,
            hasSolution: Boolean(rp.hasSolution),
            statementLen: rp.statementLen || 0,
            statementImageCount: Array.isArray(rp.statementImages) ? rp.statementImages.length : 0,
            solutionImageCount: Array.isArray(rp.solutionImages) ? rp.solutionImages.length : 0,
          }));

        sendJson(req, res, 200, {
          ok: true,
          version: realVersion,
          generatedAt: realDatasetCache.generatedAt,
          total: items.length,
          problems: items,
        });
        return;
      }

      // Single Real Problem on click (signed media URLs + watermark)
      if (method === "GET" && pathname.startsWith("/api/real-problem/")) {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const idRaw = decodeURIComponent(pathname.slice("/api/real-problem/".length)).trim();
        const problemId = Number(idRaw);
        const rp = Number.isFinite(problemId) ? realProblemMap.get(problemId) : null;
        if (!rp) {
          sendJson(req, res, 404, { ok: false, error: "Олимпиадная задача не найдена" });
          return;
        }
        if (!isRealProblemAllowedServer(rp, auth.access)) {
          sendJson(req, res, 403, { ok: false, error: "Нет доступа к этой задаче по текущему тарифу" });
          return;
        }

        const rate = checkAndRecordFetch(auth.record.code, `real:${problemId}`, auth.record.role);
        if (!rate.allowed) {
          sendJson(req, res, 429, {
            ok: false,
            code: "RATE_LIMITED",
            error: "Превышен лимит открытий олимпиадных задач. Попробуйте позже.",
          });
          return;
        }

        const signed = {
          ...rp,
          statementImages: Array.isArray(rp.statementImages)
            ? rp.statementImages.map((src) => signMediaUrl(src))
            : undefined,
          solutionImages: Array.isArray(rp.solutionImages)
            ? rp.solutionImages.map((src) => signMediaUrl(src))
            : undefined,
        };
        const payloadProblem =
          auth.record.role === "user" ? watermarkRealProblem(signed, auth.record.code) : signed;

        const reqIp = getClientIp(req);
        recordPresence(auth.record.code, auth.deviceId, {
          ip: reqIp,
          activity: `Реальная #${rp.id}: ${rp.title}`,
        });
        recordActivityEvent(auth.record, auth.deviceId, {
          ip: reqIp,
          type: "real_open",
          title: `#${rp.id} · ${rp.title}`,
          realProblemId: Number(rp.id),
        });

        sendJson(req, res, 200, {
          ok: true,
          version: realVersion,
          problem: payloadProblem,
        });
        return;
      }

      // Protected WebP Media endpoint (requires valid signed query token OR valid key header)
      if (method === "GET" && pathname.startsWith("/api/media/")) {
        const filename = decodeURIComponent(pathname.slice("/api/media/".length)).trim();
        if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpg|jpeg|svg)$/.test(filename)) {
          sendJson(req, res, 400, { ok: false, error: "Некорректное имя файла" });
          return;
        }
        const token = url.searchParams.get("t") || "";
        const tokenValid = verifyMediaToken(filename, token);
        if (!tokenValid) {
          const keys = loadKeysStore();
          const auth = requireValidUser(req, res, keys);
          if (!auth) return;
        }
        const fullPath = path.join(REAL_MEDIA_DIR, filename);
        const resolved = path.resolve(fullPath);
        if (!resolved.startsWith(path.resolve(REAL_MEDIA_DIR) + path.sep) || !fs.existsSync(resolved)) {
          sendJson(req, res, 404, { ok: false, error: "Изображение не найдено" });
          return;
        }
        const ext = path.extname(filename).toLowerCase();
        const data = fs.readFileSync(resolved);
        res.statusCode = 200;
        res.setHeader("Content-Type", MEDIA_MIME[ext] || "application/octet-stream");
        res.setHeader("Cache-Control", "private, max-age=1800");
        res.end(data);
        return;
      }

      // Traps Deck
      if (method === "GET" && pathname === "/api/traps") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        if (!auth.access.trapsAccess) {
          sendJson(req, res, 403, { ok: false, error: "Колода ловушек не входит в текущий тариф" });
          return;
        }
        sendJson(req, res, 200, {
          ok: true,
          version: curriculumVersion,
          traps: curriculumCache?.trapsDeck || [],
        });
        return;
      }

      // Detailed student monitoring (admin only; read-only for future teacher role)
      if (pathname === "/api/admin/monitoring" && method === "GET") {
        ensureFreshContent();
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const filterCode = (url.searchParams.get("code") || "").trim().toUpperCase();
        const includeAdmins = url.searchParams.get("includeAdmins") === "1";
        const limit = Math.min(400, Math.max(10, Number(url.searchParams.get("limit") || 150)));
        const now = Date.now();
        const today = todayDateStr();

        const trackTitleMap = new Map();
        const secNameMap = new Map();
        if (Array.isArray(curriculumCache?.tracks)) {
          for (const tr of curriculumCache.tracks) {
            trackTitleMap.set(tr.id, tr.shortSuffix || tr.title || tr.id);
            for (const sec of tr.sections || []) {
              secNameMap.set(`${tr.id}:${sec.id}`, sec.shortName || sec.headerTitle || sec.id);
            }
          }
        }

        const adminCodeSet = new Set(
          keys.filter((k) => k.role === "root_admin" || k.role === "admin").map((k) => k.code)
        );

        const students = [];
        const keyOptions = [];

        for (const rec of keys) {
          const isAdminRec = rec.role === "root_admin" || rec.role === "admin";
          const accessCfg = sanitizeAccessConfig(rec.access, rec.role);
          const entry = ensurePresenceEntry(rec.code);
          const devicesMap = entry.devices || {};
          const activations = Array.isArray(rec.activations) ? rec.activations : [];

          const devIds = new Map();
          for (const act of activations) {
            if (!act?.deviceId) continue;
            devIds.set(act.deviceId, act);
          }
          for (const devId of Object.keys(devicesMap)) {
            if (!devIds.has(devId)) {
              devIds.set(devId, null);
            }
          }

          let keyOnline = 0;
          for (const [devId, act] of devIds.entries()) {
            const pDev = devicesMap[devId] || {};
            const seenAt = pDev.lastSeenAt || act?.at || null;
            const isOnline = seenAt ? now - Date.parse(seenAt) < ONLINE_TTL_MS : false;
            if (isOnline) keyOnline += 1;

            if (filterCode && rec.code !== filterCode) continue;
            if (!includeAdmins && isAdminRec) continue;

            const detail = pDev.progressDetail || null;
            const modules = [];
            if (detail && detail.completedSteps) {
              for (const [lessonId, stepsArr] of Object.entries(detail.completedSteps)) {
                const lInfo = lessonMap.get(lessonId);
                const doneSteps = Array.isArray(stepsArr) ? stepsArr.length : 0;
                if (doneSteps <= 0) continue;
                const totalSteps = lInfo
                  ? Math.max(doneSteps, Number(lInfo.lesson.steps?.length || lInfo.lesson.stepCount || doneSteps))
                  : doneSteps;
                const pct = Math.min(100, Math.round((doneSteps / Math.max(1, totalSteps)) * 100));
                modules.push({
                  lessonId,
                  title: lInfo?.lesson.title || lessonId,
                  trackId: lInfo?.trackId || "",
                  trackTitle: lInfo ? trackTitleMap.get(lInfo.trackId) || lInfo.trackId : "",
                  sectionId: lInfo?.sectionId || "",
                  sectionName: lInfo
                    ? secNameMap.get(`${lInfo.trackId}:${lInfo.sectionId}`) || lInfo.sectionId
                    : "",
                  doneSteps,
                  totalSteps,
                  pct,
                  isCompleted: doneSteps >= totalSteps,
                });
              }
              modules.sort((a, b) => {
                if (a.isCompleted !== b.isCompleted) return a.isCompleted ? -1 : 1;
                if (b.pct !== a.pct) return b.pct - a.pct;
                return b.doneSteps - a.doneSteps;
              });
            }

            const solvedQuickList = (detail?.solvedBankIds || []).map((id) => {
              const pb = quickProblemMap.get(id);
              return {
                id,
                title: pb?.title || id,
                section: pb?.section || "",
                difficulty: Number(pb?.difficulty || 0),
              };
            });

            const solvedRealList = (detail?.solvedRealIds || []).map((id) => {
              const rp = realProblemMap.get(Number(id));
              return {
                id: Number(id),
                title: rp?.title || `Задача #${id}`,
                olympiad: rp?.olympiad || "",
                year: Number(rp?.year || 0),
                grade: Number(rp?.grade || 0),
              };
            });

            const recentEvents = Array.isArray(pDev.recentEvents)
              ? pDev.recentEvents.slice(-60).reverse()
              : [];
            const fallbackSummary =
              pDev.progressSummary || (devIds.size === 1 ? entry.progressSummary : null);
            const summaryObj =
              deriveSummaryFromDetail(detail, fallbackSummary) ||
              fallbackSummary || {
                completedLessons: 0,
                completedSteps: 0,
                solvedQuick: 0,
                solvedReal: 0,
                masteredTraps: 0,
              };

            students.push({
              code: rec.code,
              keyLabel: rec.label || "",
              role: rec.role,
              deviceId: devId,
              displayName: pDev.displayName || act?.displayName || rec.label || "Участник",
              deviceLabel: pDev.deviceLabel || act?.deviceLabel || "",
              ip: pDev.ip || act?.ip || "",
              firstSeenAt: pDev.firstSeenAt || act?.at || null,
              lastSeenAt: seenAt,
              isOnline,
              activeToday: Boolean(seenAt && seenAt.slice(0, 10) === today),
              todayActions: pDev.todayDate === today ? Number(pDev.todayActions || 0) : 0,
              currentActivity: pDev.currentActivity || "",
              progressSummary: summaryObj,
              allowedTracks: accessCfg.allowedTracks,
              modules,
              solvedQuickList,
              solvedRealList,
              recentEvents,
            });
          }

          if (includeAdmins || !isAdminRec) {
            keyOptions.push({
              code: rec.code,
              label: rec.label || "",
              role: rec.role,
              deviceCount: devIds.size,
              onlineCount: keyOnline,
            });
          }
        }

        students.sort((a, b) => {
          if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
          return (Date.parse(b.lastSeenAt || "") || 0) - (Date.parse(a.lastSeenAt || "") || 0);
        });

        loadActivityLog();
        const filteredFeed = [];
        for (let i = activityLog.length - 1; i >= 0 && filteredFeed.length < limit; i--) {
          const ev = activityLog[i];
          if (!ev) continue;
          if (filterCode && ev.code !== filterCode) continue;
          if (!includeAdmins && adminCodeSet.has(ev.code)) continue;
          filteredFeed.push(ev);
        }

        const eventsToday = activityLog.reduce(
          (acc, ev) => {
            if (!ev || !ev.at || ev.at.slice(0, 10) !== today) return acc;
            if (filterCode && ev.code !== filterCode) return acc;
            if (!includeAdmins && adminCodeSet.has(ev.code)) return acc;
            return acc + 1;
          },
          0
        );

        sendJson(req, res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          summary: {
            totalStudents: students.length,
            onlineStudents: students.filter((s) => s.isOnline).length,
            activeToday: students.filter((s) => s.activeToday).length,
            eventsToday,
          },
          keys: keyOptions,
          students,
          liveFeed: filteredFeed,
        });
        return;
      }

      // Keys management (admin only)
      if (pathname === "/api/keys" && method === "GET") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;
        const enriched = keys.map((k) => ({
          ...k,
          presence: buildPresenceView(k),
        }));
        const onlineCount = enriched.filter((k) => k.presence.isOnline).length;
        sendJson(req, res, 200, {
          ok: true,
          onlineCount,
          serverTime: new Date().toISOString(),
          curriculumVersion,
          keys: enriched,
        });
        return;
      }

      if (pathname === "/api/keys" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "manageAccess");
        if (!actor) return;

        const body = await readJsonBody(req);
        const role = body.role === "admin" ? "admin" : "user";
        const label =
          typeof body.label === "string" && body.label.trim()
            ? body.label.trim().slice(0, 80)
            : role === "admin"
            ? "Администратор"
            : "Ученик";
        let maxUses = null;
        if (body.maxUses !== null && body.maxUses !== undefined && body.maxUses !== "") {
          const parsedMax = Number(body.maxUses);
          if (Number.isFinite(parsedMax) && parsedMax >= 1) {
            maxUses = Math.floor(parsedMax);
          }
        }
        const rawCount = Number(body.count ?? 1);
        const count = Number.isFinite(rawCount)
          ? Math.min(20, Math.max(1, Math.floor(rawCount)))
          : 1;
        const access = sanitizeAccessConfig(body.access, role);
        const schoolId =
          typeof body.schoolId === "string" && body.schoolId.trim()
            ? body.schoolId.trim().slice(0, 64)
            : DEFAULT_SCHOOL_ID;
        const permissions = role === "admin" ? sanitizePermissionsInput(body.permissions) : undefined;
        const adminScope = role === "admin" ? sanitizeAdminScopeInput(body.adminScope, schoolId) : undefined;

        const existingSet = new Set(keys.map((k) => k.code));
        const created = [];
        const now = new Date().toISOString();

        for (let i = 0; i < count; i++) {
          const code = generateUniqueCode(role, existingSet, access.presetId);
          created.push({
            code,
            role,
            label: count > 1 ? `${label} #${i + 1}` : label,
            maxUses,
            usedCount: 0,
            activations: [],
            createdAt: now,
            createdBy: actor.code,
            revoked: false,
            schoolId,
            ...(permissions ? { permissions } : {}),
            ...(adminScope ? { adminScope } : {}),
            access,
          });
        }

        const updated = [...keys.slice(0, 1), ...created, ...keys.slice(1)];
        saveKeysStore(updated);
        controlStore.appendAudit({
          actorCode: actor.code,
          actorRole: actor.role,
          action: "keys.create",
          target: created.map((c) => c.code).join(","),
          meta: { role, count },
        });
        sendJson(req, res, 201, { ok: true, keys: created });
        return;
      }

      if (pathname.startsWith("/api/keys/") && pathname.endsWith("/reset-devices") && method === "POST") {
        const rawCode = pathname.slice("/api/keys/".length, pathname.length - "/reset-devices".length);
        const targetCode = decodeURIComponent(rawCode).trim().toUpperCase();
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const targetIdx = keys.findIndex((k) => k.code === targetCode);
        if (targetIdx === -1) {
          sendJson(req, res, 404, { ok: false, error: "Ключ не найден" });
          return;
        }
        if (targetCode === ROOT_ADMIN_KEY) {
          sendJson(req, res, 400, { ok: false, error: "Нельзя сбросить ключ первоадмина" });
          return;
        }

        const nowIso = new Date().toISOString();
        keys[targetIdx] = {
          ...keys[targetIdx],
          activations: [],
          usedCount: 0,
          devicesResetAt: nowIso,
        };
        saveKeysStore(keys);

        const pEntry = ensurePresenceEntry(targetCode);
        pEntry.devices = {};
        pEntry.lastSeenAt = null;
        pEntry.currentActivity = "Устройства сброшены";
        flushPresenceSync();

        sendJson(req, res, 200, { ok: true, key: keys[targetIdx] });
        return;
      }

      if (pathname.startsWith("/api/keys/")) {
        const targetCode = decodeURIComponent(pathname.slice("/api/keys/".length))
          .trim()
          .toUpperCase();
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "manageAccess");
        if (!actor) return;

        const targetIdx = keys.findIndex((k) => k.code === targetCode);
        if (targetIdx === -1) {
          sendJson(req, res, 404, { ok: false, error: "Ключ не найден" });
          return;
        }

        if (method === "PATCH") {
          const body = await readJsonBody(req);
          if (targetCode === ROOT_ADMIN_KEY && body.revoked === true) {
            sendJson(req, res, 400, { ok: false, error: "Нельзя отозвать ключ первоадмина" });
            return;
          }
          const curr = keys[targetIdx];
          const nextRole =
            targetCode !== ROOT_ADMIN_KEY && (body.role === "admin" || body.role === "user")
              ? body.role
              : curr.role;
          const nextAccess =
            body.access !== undefined
              ? sanitizeAccessConfig(body.access, nextRole)
              : sanitizeAccessConfig(curr.access, nextRole);
          const nextPerms =
            nextRole === "admin" && body.permissions !== undefined
              ? sanitizePermissionsInput(body.permissions)
              : curr.permissions;
          const nextAdminScope =
            nextRole === "admin" && body.adminScope !== undefined
              ? sanitizeAdminScopeInput(body.adminScope, curr.schoolId || DEFAULT_SCHOOL_ID)
              : curr.adminScope;
          keys[targetIdx] = {
            ...curr,
            role: nextRole,
            revoked: typeof body.revoked === "boolean" ? body.revoked : curr.revoked,
            label:
              typeof body.label === "string" && body.label.trim()
                ? body.label.trim().slice(0, 80)
                : curr.label,
            maxUses:
              body.maxUses === null
                ? null
                : typeof body.maxUses === "number" && body.maxUses >= 1
                ? Math.floor(body.maxUses)
                : curr.maxUses,
            ...(nextPerms ? { permissions: nextPerms } : {}),
            ...(nextAdminScope ? { adminScope: nextAdminScope } : {}),
            access: nextAccess,
          };
          saveKeysStore(keys);
          controlStore.appendAudit({
            actorCode: actor.code,
            actorRole: actor.role,
            action: "keys.update",
            target: targetCode,
            meta: { revoked: keys[targetIdx].revoked, role: nextRole },
          });
          sendJson(req, res, 200, { ok: true, key: keys[targetIdx] });
          return;
        }

        if (method === "DELETE") {
          if (targetCode === ROOT_ADMIN_KEY) {
            sendJson(req, res, 400, { ok: false, error: "Нельзя удалить ключ первоадмина" });
            return;
          }
          const nextKeys = keys.filter((k) => k.code !== targetCode);
          saveKeysStore(nextKeys);
          loadPresenceStore();
          delete presenceStore[targetCode];
          flushPresenceSync();
          sendJson(req, res, 200, { ok: true });
          return;
        }
      }

      // Admin-only full curriculum download & save
      if (pathname === "/api/curriculum" && method === "GET") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        ensureFreshContent();
        if (!fs.existsSync(CURRICULUM_FILE)) {
          sendJson(req, res, 404, { ok: false, error: "Файл curriculum.json не найден" });
          return;
        }
        const raw = fs.readFileSync(CURRICULUM_FILE);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        const acceptEnc = String(req.headers["accept-encoding"] || "");
        if (raw.length > 1024 && acceptEnc.includes("gzip")) {
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.end(zlib.gzipSync(raw));
          return;
        }
        res.end(raw);
        return;
      }

      if (pathname === "/api/curriculum" && method === "PUT") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        if (!body || !Array.isArray(body.tracks) || body.tracks.length === 0) {
          sendJson(req, res, 400, { ok: false, error: "Некорректная структура курса (нет tracks)" });
          return;
        }

        ensureDir(DATA_STORE_DIR);
        ensureDir(SERVER_DATA_DIR);
        if (!fs.existsSync(BACKUP_FILE) && fs.existsSync(CURRICULUM_FILE)) {
          fs.copyFileSync(CURRICULUM_FILE, BACKUP_FILE);
        }

        const savedAt = new Date().toISOString();
        const payload = {
          ...body,
          generatedAt: savedAt,
        };
        writeFileAtomic(CURRICULUM_FILE, JSON.stringify(payload, null, 2));
        const info = reloadContentCaches();
        sendJson(req, res, 200, { ok: true, savedAt, version: info.curriculumVersion });
        return;
      }

      if (pathname === "/api/curriculum/reset" && method === "POST") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        if (!fs.existsSync(BACKUP_FILE)) {
          sendJson(req, res, 404, { ok: false, error: "Резервная копия курса ещё не создана" });
          return;
        }
        const backupRaw = fs.readFileSync(BACKUP_FILE, "utf8");
        writeFileAtomic(CURRICULUM_FILE, backupRaw);
        const info = reloadContentCaches();
        sendJson(req, res, 200, { ok: true, restored: true, version: info.curriculumVersion });
        return;
      }

      if (pathname === "/api/admin/reload" && method === "POST") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const info = reloadContentCaches();
        sendJson(req, res, 200, { ok: true, ...info });
        return;
      }

      if (pathname === "/api/admin/upload-content" && method === "POST") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const target = (url.searchParams.get("target") || "").trim();
        const body = await readJsonBody(req);

        if (target === "curriculum") {
          if (!body || !Array.isArray(body.tracks) || body.tracks.length === 0) {
            sendJson(req, res, 400, { ok: false, error: "Некорректный curriculum.json (нет tracks)" });
            return;
          }
          ensureDir(DATA_STORE_DIR);
          ensureDir(SERVER_DATA_DIR);
          if (!fs.existsSync(BACKUP_FILE) && fs.existsSync(CURRICULUM_FILE)) {
            fs.copyFileSync(CURRICULUM_FILE, BACKUP_FILE);
          }
          writeFileAtomic(CURRICULUM_FILE, JSON.stringify(body));
          const info = reloadContentCaches();
          sendJson(req, res, 200, { ok: true, target, ...info });
          return;
        }

        if (target === "real_problems") {
          if (!body || !Array.isArray(body.problems) || body.problems.length === 0) {
            sendJson(req, res, 400, { ok: false, error: "Некорректный real_problems.json (нет problems)" });
            return;
          }
          ensureDir(SERVER_DATA_DIR);
          writeFileAtomic(REAL_PROBLEMS_FILE, JSON.stringify(body));
          const info = reloadContentCaches();
          sendJson(req, res, 200, { ok: true, target, ...info });
          return;
        }

        sendJson(req, res, 400, { ok: false, error: "Укажите target=curriculum или target=real_problems" });
        return;
      }

      if (pathname === "/api/admin/media-list" && method === "GET") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        ensureDir(REAL_MEDIA_DIR);
        const files = fs
          .readdirSync(REAL_MEDIA_DIR)
          .filter((f) => /^[a-zA-Z0-9._-]+\.(webp|png|jpg|jpeg|svg)$/.test(f));
        sendJson(req, res, 200, { ok: true, count: files.length, files });
        return;
      }

      if (pathname === "/api/admin/upload-media-batch" && method === "POST") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        if (!body || !Array.isArray(body.files) || body.files.length > 60) {
          sendJson(req, res, 400, { ok: false, error: "Ожидается массив files (до 60 файлов за батч)" });
          return;
        }

        ensureDir(REAL_MEDIA_DIR);
        const mediaRoot = path.resolve(REAL_MEDIA_DIR);
        let saved = 0;
        for (const item of body.files) {
          if (!item || typeof item.name !== "string" || typeof item.base64 !== "string") continue;
          const safeName = item.name.trim();
          if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpg|jpeg|svg)$/.test(safeName)) continue;
          const dest = path.resolve(mediaRoot, safeName);
          if (!dest.startsWith(mediaRoot + path.sep)) continue;
          fs.writeFileSync(dest, Buffer.from(item.base64, "base64"));
          saved++;
        }
        sendJson(req, res, 200, { ok: true, saved });
        return;
      }

      if (pathname === "/api/admin/decode-watermark" && method === "POST") {
        const keys = loadKeysStore();
        if (!requireAdmin(req, res, keys)) return;

        const body = await readJsonBody(req);
        const text = typeof body.text === "string" ? body.text : "";
        const match = decodeWatermarkFromText(text, keys);
        sendJson(req, res, 200, { ok: true, match });
        return;
      }

      // ==================== VALENT CONTROL: STUDENT CABINET & FACTS ====================
      if (method === "GET" && pathname === "/api/control/cabinet") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const tzParam = url.searchParams.get("tz") || "";
        const entry = ensurePresenceEntry(auth.record.code);
        const devId = auth.deviceId || getHeaderDeviceId(req);
        const legacyDetail =
          (devId && entry.devices?.[devId]?.progressDetail) ||
          Object.values(entry.devices || {}).find((d) => d?.progressDetail)?.progressDetail ||
          null;

        const analytics = controlStore.buildStudentAnalytics(auth.record.code, {
          displayName: auth.record.label || "Участник",
          timezone: isValidTimezone(tzParam) ? tzParam : undefined,
          legacyDetail,
          realProblemMap,
          resolveMeta: resolveFactMetadata,
          resolveSection: (f) => resolveFactMetadata(f.source, f.item).section || "general",
        });

        const cal = isCalendarEnabled()
          ? controlStore.getEventsForUser(auth.record, Date.now())
          : { events: [], notifications: [], unreadNotifications: 0, timezone: analytics.timezone };

        sendJson(req, res, 200, {
          ok: true,
          serverTime: new Date().toISOString(),
          analyticsEnabled: isAnalyticsEnabled(),
          calendarEnabled: isCalendarEnabled(),
          ...analytics,
          calendar: cal,
        });
        return;
      }

      if (method === "PATCH" && pathname === "/api/control/profile") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const body = await readJsonBody(req);
        // Recompute earned awards before validating avatarElement
        const entry = ensurePresenceEntry(auth.record.code);
        const legacyDetail =
          Object.values(entry.devices || {}).find((d) => d?.progressDetail)?.progressDetail || null;
        controlStore.buildStudentAnalytics(auth.record.code, {
          displayName: auth.record.label || "Участник",
          legacyDetail,
          realProblemMap,
          resolveMeta: resolveFactMetadata,
        });
        const earnedSet = controlStore.getEarnedAwardCodesSet(auth.record.code);
        const resUpd = controlStore.updateProfile(auth.record.code, {
          displayName: body.displayName,
          grade: body.grade,
          target: body.target,
          avatarElement: body.avatarElement,
          weeklyGoal: body.weeklyGoal,
          timezone: body.timezone,
        }, earnedSet);
        if (!resUpd.ok) {
          sendJson(req, res, resUpd.status || 400, { ok: false, error: resUpd.error });
          return;
        }
        sendJson(req, res, 200, { ok: true, profile: resUpd.profile });
        return;
      }

      if (method === "POST" && pathname === "/api/control/facts") {
        if (!isAnalyticsEnabled()) {
          sendJson(req, res, 200, { ok: true, disabled: true });
          return;
        }
        ensureFreshContent();
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;

        const body = await readJsonBody(req);
        const items = Array.isArray(body.facts) ? body.facts.slice(0, 50) : [body];
        const results = [];
        for (const raw of items) {
          if (!raw || typeof raw !== "object") continue;
          const r = controlStore.recordFact(raw, auth.record);
          if (!r.ok) {
            sendJson(req, res, r.status || 400, { ok: false, error: r.error });
            return;
          }
          results.push({ ok: true, deduped: Boolean(r.deduped), ignored: Boolean(r.ignored), seq: r.fact?.seq });
        }
        sendJson(req, res, 200, { ok: true, results });
        return;
      }

      if (method === "POST" && pathname === "/api/control/session-heartbeat") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const body = await readJsonBody(req);
        const devId = auth.deviceId || getHeaderDeviceId(req);
        const hb = controlStore.recordSessionHeartbeat(auth.record.code, devId, body, Date.now());
        sendJson(req, res, 200, hb);
        return;
      }

      if (method === "POST" && pathname === "/api/control/notifications/read") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const body = await readJsonBody(req);
        const out = controlStore.markNotificationsRead(auth.record.code, body.ids);
        sendJson(req, res, 200, out);
        return;
      }

      // ==================== VALENT CONTROL: UNIFIED CALENDAR ====================
      if (method === "GET" && pathname === "/api/calendar/events") {
        if (!isCalendarEnabled()) {
          sendJson(req, res, 200, { ok: true, disabled: true, events: [], notifications: [], unreadNotifications: 0 });
          return;
        }
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        controlStore.runCalendarTick(keys, Date.now(), { deliveryEnabled: isDeliveryEnabled() });
        const cal = controlStore.getEventsForUser(auth.record, Date.now());
        sendJson(req, res, 200, { ok: true, ...cal });
        return;
      }

      if (method === "POST" && pathname === "/api/calendar/private") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const body = await readJsonBody(req);
        const profile = controlStore.getProfile(auth.record.code, auth.record.label);
        const r = controlStore.createPrivateEvent(auth.record.code, body, profile.timezone);
        if (!r.ok) {
          sendJson(req, res, r.status || 400, { ok: false, error: r.error });
          return;
        }
        sendJson(req, res, 201, { ok: true, event: r.event });
        return;
      }

      if (pathname.startsWith("/api/calendar/private/") && (method === "PATCH" || method === "DELETE")) {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const evId = decodeURIComponent(pathname.slice("/api/calendar/private/".length));
        if (method === "DELETE") {
          const r = controlStore.deletePrivateEvent(auth.record.code, evId);
          sendJson(req, res, r.ok ? 200 : r.status || 400, r);
          return;
        }
        const body = await readJsonBody(req);
        const r = controlStore.updatePrivateEvent(auth.record.code, evId, body);
        sendJson(req, res, r.ok ? 200 : r.status || 400, r);
        return;
      }

      if (pathname.startsWith("/api/calendar/school/") && pathname.endsWith("/mark") && method === "PUT") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const evId = decodeURIComponent(
          pathname.slice("/api/calendar/school/".length, pathname.length - "/mark".length)
        );
        const body = await readJsonBody(req);
        const r = controlStore.setSchoolEventMark(auth.record, evId, body);
        sendJson(req, res, r.ok ? 200 : r.status || 400, r);
        return;
      }

      if (pathname.startsWith("/api/calendar/events/") && pathname.endsWith("/ics") && method === "GET") {
        const keys = loadKeysStore();
        const auth = requireValidUser(req, res, keys);
        if (!auth) return;
        const evId = decodeURIComponent(
          pathname.slice("/api/calendar/events/".length, pathname.length - "/ics".length)
        );
        const r = controlStore.getEventForIcsExport(auth.record, evId);
        if (!r.ok) {
          sendJson(req, res, r.status || 404, { ok: false, error: r.error });
          return;
        }
        const alertMin = url.searchParams.get("alert");
        const icsText = buildEventIcs(r.event, {
          alertMinutes: alertMin !== null ? Number(alertMin) : r.event.alertMinutes,
        });
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/calendar; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="Valent-${r.event.localDate || "event"}.ics"`);
        res.setHeader("Cache-Control", "no-store");
        res.end(icsText);
        return;
      }

      // ==================== VALENT CONTROL: ADMIN CALENDAR ====================
      if (pathname === "/api/admin/calendar/events" && method === "GET") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        const events = controlStore.getAdminCalendarEvents(actor, keys);
        const metaInfo = controlStore.getAdminCalendarMeta();
        sendJson(req, res, 200, { ok: true, events, scope: getRecordAdminScope(actor), ...metaInfo });
        return;
      }

      if (pathname === "/api/admin/calendar/import/preview" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        if (!getRecordAdminScope(actor).allSchool) {
          sendJson(req, res, 403, { ok: false, error: "Импорт общего расписания доступен только администраторам всей школы" });
          return;
        }
        const body = await readJsonBody(req).catch(() => ({}));
        let pkg = body.package;
        if (!pkg) {
          if (!fs.existsSync(BUILT_IN_CALENDAR_PATH)) {
            sendJson(req, res, 404, { ok: false, error: "Встроенный пакет расписания не найден" });
            return;
          }
          pkg = JSON.parse(fs.readFileSync(BUILT_IN_CALENDAR_PATH, "utf8"));
        }
        const r = controlStore.previewCalendarImport(pkg, { todayStr: body.todayStr });
        sendJson(req, res, r.ok ? 200 : 400, r);
        return;
      }

      if (pathname === "/api/admin/calendar/import/apply" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        if (!getRecordAdminScope(actor).allSchool) {
          sendJson(req, res, 403, { ok: false, error: "Импорт общего расписания доступен только администраторам всей школы" });
          return;
        }
        const body = await readJsonBody(req).catch(() => ({}));
        let pkg = body.package;
        if (!pkg) {
          if (!fs.existsSync(BUILT_IN_CALENDAR_PATH)) {
            sendJson(req, res, 404, { ok: false, error: "Встроенный пакет расписания не найден" });
            return;
          }
          pkg = JSON.parse(fs.readFileSync(BUILT_IN_CALENDAR_PATH, "utf8"));
        }
        const r = controlStore.applyCalendarImport(pkg, {
          actor,
          todayStr: body.todayStr,
          dryRun: false,
        });
        sendJson(req, res, r.ok ? 200 : 400, r);
        return;
      }

      if (pathname === "/api/admin/calendar/import/rollback" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        if (!getRecordAdminScope(actor).allSchool) {
          sendJson(req, res, 403, { ok: false, error: "Откат импорта доступен только администраторам всей школы" });
          return;
        }
        const body = await readJsonBody(req).catch(() => ({}));
        const r = controlStore.rollbackCalendarBatch(String(body.batchId || ""), actor.label || actor.code);
        sendJson(req, res, r.ok ? 200 : r.status || 400, r);
        return;
      }

      if (pathname.startsWith("/api/admin/calendar/conflicts/") && pathname.endsWith("/resolve") && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        if (!getRecordAdminScope(actor).allSchool) {
          sendJson(req, res, 403, { ok: false, error: "Разрешение конфликтов доступно только администраторам всей школы" });
          return;
        }
        const evId = decodeURIComponent(
          pathname.slice("/api/admin/calendar/conflicts/".length, pathname.length - "/resolve".length)
        );
        const body = await readJsonBody(req).catch(() => ({}));
        const resChoice = body.resolution === "accept_incoming" ? "accept_incoming" : "keep_manual";
        const r = controlStore.resolveCalendarConflict(actor, evId, resChoice);
        sendJson(req, res, r.ok ? 200 : r.status || 400, r);
        return;
      }

      if (pathname === "/api/admin/calendar/sheets/check" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        const out = await checkGoogleSheetsChemistry();
        sendJson(req, res, 200, out);
        return;
      }

      if (pathname === "/api/admin/calendar/events" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        const body = await readJsonBody(req);
        const r = controlStore.createSchoolEvent(actor, body, keys);
        sendJson(req, res, r.ok ? 201 : r.status || 400, r);
        return;
      }

      if (pathname === "/api/admin/calendar/tick" && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        const body = await readJsonBody(req).catch(() => ({}));
        const fakeNow =
          process.env.VALENT_ALLOW_TEST_FAULT === "1" && Number.isFinite(Number(body.nowMs))
            ? Number(body.nowMs)
            : Date.now();
        const out = controlStore.runCalendarTick(keys, fakeNow, {
          deliveryEnabled: isDeliveryEnabled(),
        });
        sendJson(req, res, 200, { ok: true, ...out });
        return;
      }

      if (pathname.startsWith("/api/admin/calendar/events/")) {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "publishCalendar");
        if (!actor) return;
        const rest = pathname.slice("/api/admin/calendar/events/".length);
        const parts = rest.split("/");
        const evId = decodeURIComponent(parts[0] || "");
        const action = parts[1] || "";

        if (!action && method === "PATCH") {
          const body = await readJsonBody(req);
          const r = controlStore.updateSchoolEvent(actor, evId, body, keys);
          sendJson(req, res, r.ok ? 200 : r.status || 400, r);
          return;
        }
        if (action === "publish" && method === "POST") {
          const body = await readJsonBody(req).catch(() => ({}));
          const fakeNow =
            process.env.VALENT_ALLOW_TEST_FAULT === "1" && Number.isFinite(Number(body.nowMs))
              ? Number(body.nowMs)
              : Date.now();
          const r = controlStore.publishSchoolEvent(actor, evId, body, keys, {
            nowMs: fakeNow,
            deliveryEnabled: isDeliveryEnabled(),
          });
          sendJson(req, res, r.ok ? 200 : r.status || 400, r);
          return;
        }
        if ((action === "cancel" || action === "archive") && method === "POST") {
          const body = await readJsonBody(req).catch(() => ({}));
          const target = action === "cancel" ? "cancelled" : "archived";
          const r = controlStore.changeSchoolEventState(actor, evId, target, body.expectedRevision);
          sendJson(req, res, r.ok ? 200 : r.status || 400, r);
          return;
        }
        if (action === "duplicate" && method === "POST") {
          const r = controlStore.duplicateSchoolEvent(actor, evId, keys);
          sendJson(req, res, r.ok ? 201 : r.status || 400, r);
          return;
        }
        if (action === "preview" && method === "POST") {
          const events = controlStore.getAdminCalendarEvents(actor, keys);
          const found = events.find((e) => e.id === evId);
          if (!found) {
            sendJson(req, res, 404, { ok: false, error: "Событие не найдено" });
            return;
          }
          sendJson(req, res, 200, { ok: true, event: found, recipientCount: found.stats.recipients });
          return;
        }
      }

      // ==================== VALENT CONTROL: ADMIN MONITORING / TICKETS / SYSTEM ====================
      if (pathname === "/api/admin/control/overview" && method === "GET") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "viewMonitoring");
        if (!actor) return;

        const nowMs = Date.now();
        const zone = isValidTimezone(url.searchParams.get("tz") || "")
          ? url.searchParams.get("tz")
          : DEFAULT_TIMEZONE;
        const period = url.searchParams.get("period") || "7d";
        const todayStr = formatLocalDate(nowMs, zone);
        let fromDateStr = todayStr;
        let toDateStr = addDaysToDateStr(todayStr, 1);
        if (period === "7d") fromDateStr = addDaysToDateStr(todayStr, -6);
        else if (period === "28d") fromDateStr = addDaysToDateStr(todayStr, -27);
        else if (period === "custom") {
          const qFrom = url.searchParams.get("from") || "";
          const qTo = url.searchParams.get("to") || "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(qFrom)) fromDateStr = qFrom;
          if (/^\d{4}-\d{2}-\d{2}$/.test(qTo)) toDateStr = addDaysToDateStr(qTo, 1);
        }
        const fromMs = startOfLocalDayUtc(fromDateStr, zone);
        const toMs = Math.max(fromMs + 3600_000, startOfLocalDayUtc(toDateStr, zone));
        const todayStartMs = startOfLocalDayUtc(todayStr, zone);
        const todayEndMs = startOfLocalDayUtc(addDaysToDateStr(todayStr, 1), zone);

        const scope = getRecordAdminScope(actor);
        const scopedUsers = keys.filter((k) => k.role === "user" && isStudentInAdminScope(k, actor));

        let onlineCount = 0;
        let activeUsersCount = 0;
        let firstOk = 0;
        let firstTotal = 0;
        let solvedTotal = 0;
        let totalActiveMs = 0;
        const struggling = [];
        const dayBarsMap = new Map();
        const feed = [];

        // Initialize day bars (up to 28 days)
        const daysCount = Math.min(31, Math.max(1, Math.round((toMs - fromMs) / 86400_000)));
        for (let i = 0; i < daysCount; i++) {
          const ds = addDaysToDateStr(fromDateStr, i);
          dayBarsMap.set(ds, { date: ds, solved: 0, attempts: 0, activeUsers: 0 });
        }

        for (const u of scopedUsers) {
          const entry = ensurePresenceEntry(u.code);
          const lastSeenMs = entry.lastSeenAt ? Date.parse(entry.lastSeenAt) : 0;
          const isOnline = controlStore.isUserOnlineByHeartbeat(u.code, nowMs, lastSeenMs);
          if (isOnline) onlineCount++;

          const uFacts = controlStore.getUserFacts(u.code);
          const pSum = computeSummaryFromFacts(uFacts, u.code, fromMs, toMs, zone);
          const hasActivity = pSum.days.length > 0;
          if (hasActivity) activeUsersCount++;
          firstOk += pSum.firstCorrect || 0;
          firstTotal += pSum.denominator || 0;
          solvedTotal += pSum.newSolved;
          totalActiveMs += controlStore.getUserActiveMs(u.code, fromMs, toMs);

          for (const ds of pSum.days) {
            const b = dayBarsMap.get(ds);
            if (b) b.activeUsers++;
          }
          // Count solved per day in window
          if (period === "today") {
            // Hourly buckets handled separately below
          } else {
            for (const [ds, b] of dayBarsMap.entries()) {
              const df = startOfLocalDayUtc(ds, zone);
              const dt = startOfLocalDayUtc(addDaysToDateStr(ds, 1), zone);
              const dsSum = computeSummaryFromFacts(uFacts, u.code, df, dt, zone);
              b.solved += dsSum.newSolved;
              b.attempts += dsSum.denominator;
            }
          }

          // Struggling today: >=3 wrong answers on one item today without later success
          const todayFacts = uFacts
            .filter((f) => f.at >= todayStartMs && f.at < todayEndMs && f.kind === "answer")
            .sort((a, b) => a.at - b.at || a.seq - b.seq);
          const byItem = new Map();
          for (const f of todayFacts) {
            const k = `${f.source}|${f.item}`;
            if (!byItem.has(k)) byItem.set(k, { wrong: 0, solvedLater: false, lastTitle: f.title || f.item, lessonId: f.lessonId, stepIndex: f.stepIndex, source: f.source, item: f.item });
            const st = byItem.get(k);
            if (f.ok) st.solvedLater = true;
            else { st.wrong++; st.solvedLater = false; }
          }
          const profile = controlStore.getProfile(u.code, u.label);
          for (const st of byItem.values()) {
            if (st.wrong >= 3 && !st.solvedLater) {
              struggling.push({
                code: u.code,
                displayName: profile.displayName,
                grade: profile.grade,
                title: st.lastTitle,
                source: st.source,
                item: st.item,
                lessonId: st.lessonId,
                stepIndex: st.stepIndex,
                wrongCount: st.wrong,
              });
            }
          }

          for (const f of uFacts.slice(-3)) {
            feed.push({
              id: f.id,
              at: new Date(f.at).toISOString(),
              code: u.code,
              displayName: profile.displayName,
              kind: f.kind,
              title: f.title || f.item,
              ok: f.ok,
            });
          }
        }

        let bars = [...dayBarsMap.values()];
        if (period === "today") {
          bars = Array.from({ length: 24 }, (_, h) => ({
            date: `${todayStr} ${String(h).padStart(2, "0")}:00`,
            label: `${h}`,
            solved: 0,
            attempts: 0,
            activeUsers: 0,
          }));
          for (const u of scopedUsers) {
            const uFacts = controlStore.getUserFacts(u.code);
            for (const f of uFacts) {
              if (f.at < todayStartMs || f.at >= todayEndMs || f.kind !== "answer") continue;
              const h = Number(
                new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hour12: false }).format(new Date(f.at))
              ) % 24;
              if (bars[h]) {
                bars[h].attempts++;
                if (f.ok) bars[h].solved++;
              }
            }
          }
        }

        const aiUsage = getUsageSummary(loadAiUsage(), loadAiConfig());
        const chatsStore = loadSupportChats();
        const tickets = controlStore.listTickets(chatsStore, "all");
        const waitingTickets = tickets.filter((t) => t.status !== "closed").length;
        const sysHealth = controlStore.getSystemHealth({
          analyticsEnabled: isAnalyticsEnabled(),
          calendarEnabled: isCalendarEnabled(),
          deliveryEnabled: isDeliveryEnabled(),
        });
        const adminCal = controlStore.getAdminCalendarEvents(actor, keys);
        const upcomingEvents = adminCal.filter((e) => e.state === "published" || e.state === "scheduled").length;

        feed.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

        sendJson(req, res, 200, {
          ok: true,
          serverTime: new Date(nowMs).toISOString(),
          timezone: zone,
          period,
          fromDate: fromDateStr,
          toDate: addDaysToDateStr(toDateStr, -1),
          scope,
          onlineNow: onlineCount,
          totalStudents: scopedUsers.length,
          activeStudents: activeUsersCount,
          solvedTotal,
          activeMsTotal: totalActiveMs,
          firstRate: firstTotal ? firstOk / firstTotal : null,
          firstCorrect: firstOk,
          firstDenominator: firstTotal,
          aiTodayRequests: aiUsage.todayRequests,
          aiTodayPrimary: aiUsage.todayPrimaryRequests,
          aiTodayFallback: aiUsage.todayFallbackRequests,
          aiTodayCostCny: aiUsage.todayCostCny,
          aiEnabled: isAiConfigured(loadAiConfig()),
          waitingTickets,
          upcomingEvents,
          servicesHealthy: sysHealth.services.every((s) => s.status === "ok" || s.status === "no_data"),
          bars,
          struggling: struggling.sort((a, b) => b.wrongCount - a.wrongCount).slice(0, 30),
          recentActions: feed.slice(0, 12),
        });
        return;
      }

      if (pathname === "/api/admin/control/students" && method === "GET") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "viewMonitoring");
        if (!actor) return;

        const nowMs = Date.now();
        const q = (url.searchParams.get("q") || "").trim().toLowerCase();
        const filter = url.searchParams.get("filter") || "all"; // all|online|errors
        const trackFilter = url.searchParams.get("track") || "all";
        const sort = url.searchParams.get("sort") || "activity"; // activity|progress|errors
        const page = Math.max(1, Number(url.searchParams.get("page") || 1));
        const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize") || 25)));
        const zone = DEFAULT_TIMEZONE;
        const todayStr = formatLocalDate(nowMs, zone);
        const todayStartMs = startOfLocalDayUtc(todayStr, zone);

        const scopedUsers = keys.filter((k) => k.role === "user" && isStudentInAdminScope(k, actor));
        const rows = [];
        for (const u of scopedUsers) {
          const profile = controlStore.getProfile(u.code, u.label);
          const entry = ensurePresenceEntry(u.code);
          const lastSeenMs = entry.lastSeenAt ? Date.parse(entry.lastSeenAt) : 0;
          const isOnline = controlStore.isUserOnlineByHeartbeat(u.code, nowMs, lastSeenMs);
          const uFacts = controlStore.getUserFacts(u.code);
          const todaySum = computeSummaryFromFacts(uFacts, u.code, todayStartMs, nowMs + 1000, zone);
          const accessTracks = Array.isArray(u.access?.allowedTracks) ? u.access.allowedTracks : [];
          if (trackFilter !== "all" && !accessTracks.includes(trackFilter)) continue;
          if (filter === "online" && !isOnline) continue;
          if (filter === "errors" && todaySum.wrong < 3) continue;

          const legacyDetail =
            Object.values(entry.devices || {}).find((d) => d?.progressDetail)?.progressDetail || null;
          const totalDoneSteps = legacyDetail
            ? Object.values(legacyDetail.completedSteps || {}).reduce((acc, a) => acc + (Array.isArray(a) ? a.length : 0), 0)
            : Number(entry.progressSummary?.completedSteps || 0);
          const topic = entry.currentActivity || "";
          if (q) {
            const hay = `${profile.displayName} ${u.code} ${u.label} ${profile.grade} ${topic}`.toLowerCase();
            if (!hay.includes(q)) continue;
          }
          rows.push({
            code: u.code,
            displayName: profile.displayName,
            label: u.label,
            grade: profile.grade,
            target: profile.target,
            isOnline,
            lastSeenAt: entry.lastSeenAt || null,
            currentActivity: topic,
            todayWrong: todaySum.wrong,
            todaySolved: todaySum.newSolved,
            completedSteps: totalDoneSteps,
            allowedTracks: accessTracks,
          });
        }

        if (sort === "progress") {
          rows.sort((a, b) => b.completedSteps - a.completedSteps);
        } else if (sort === "errors") {
          rows.sort((a, b) => b.todayWrong - a.todayWrong || (Date.parse(b.lastSeenAt || "") || 0) - (Date.parse(a.lastSeenAt || "") || 0));
        } else {
          rows.sort((a, b) => {
            if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
            return (Date.parse(b.lastSeenAt || "") || 0) - (Date.parse(a.lastSeenAt || "") || 0);
          });
        }

        const total = rows.length;
        const startIdx = (page - 1) * pageSize;
        sendJson(req, res, 200, {
          ok: true,
          total,
          page,
          pageSize,
          items: rows.slice(startIdx, startIdx + pageSize),
        });
        return;
      }

      if (pathname.startsWith("/api/admin/control/students/") && method === "GET") {
        ensureFreshContent();
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "viewMonitoring");
        if (!actor) return;

        const targetCode = decodeURIComponent(pathname.slice("/api/admin/control/students/".length)).trim().toUpperCase();
        const targetRec = keys.find((k) => k.code === targetCode);
        if (!targetRec || targetRec.role !== "user" || !isStudentInAdminScope(targetRec, actor)) {
          sendJson(req, res, 404, { ok: false, error: "Ученик не найден в вашей области доступа" });
          return;
        }
        const entry = ensurePresenceEntry(targetRec.code);
        const lastSeenMs = entry.lastSeenAt ? Date.parse(entry.lastSeenAt) : 0;
        const legacyDetail =
          Object.values(entry.devices || {}).find((d) => d?.progressDetail)?.progressDetail || null;
        const analytics = controlStore.buildStudentAnalytics(targetRec.code, {
          displayName: targetRec.label,
          legacyDetail,
          realProblemMap,
          resolveMeta: resolveFactMetadata,
          resolveSection: (f) => resolveFactMetadata(f.source, f.item).section || "general",
        });
        const quota = getUserQuotaSnapshot(targetRec.code, loadAiConfig());
        controlStore.appendAudit({
          actorCode: actor.code,
          actorRole: actor.role,
          action: "student.view_detail",
          target: targetRec.code,
        });
        sendJson(req, res, 200, {
          ok: true,
          student: {
            code: targetRec.code,
            label: targetRec.label,
            isOnline: controlStore.isUserOnlineByHeartbeat(targetRec.code, Date.now(), lastSeenMs),
            lastSeenAt: entry.lastSeenAt || null,
            currentActivity: entry.currentActivity || "",
            access: sanitizeAccessConfig(targetRec.access, targetRec.role),
            quota,
            legacyDetail,
            ...analytics,
            timeline: controlStore.getUserFacts(targetRec.code).slice(-40).reverse(),
          },
        });
        return;
      }

      if (pathname === "/api/admin/control/tickets" && method === "GET") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "support");
        if (!actor) return;
        const statusFilter = url.searchParams.get("status") || "all";
        const chatsStore = loadSupportChats();
        const tickets = controlStore.listTickets(chatsStore, statusFilter);
        sendJson(req, res, 200, { ok: true, tickets });
        return;
      }

      if (pathname.startsWith("/api/admin/control/tickets/") && pathname.endsWith("/reply") && method === "POST") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "support");
        if (!actor) return;
        const targetCode = decodeURIComponent(
          pathname.slice("/api/admin/control/tickets/".length, pathname.length - "/reply".length)
        ).trim().toUpperCase();
        const body = await readJsonBody(req);
        const text = typeof body.text === "string" ? body.text.trim() : "";
        const replyId = typeof body.replyId === "string" ? body.replyId.trim().slice(0, 80) : "";
        if (text.length < 1 || text.length > 3000) {
          sendJson(req, res, 400, { ok: false, error: "Ответ должен содержать от 1 до 3000 символов" });
          return;
        }
        if (replyId && controlStore.hasTicketReplyId(targetCode, replyId)) {
          sendJson(req, res, 200, { ok: true, deduped: true });
          return;
        }
        const chats = loadSupportChats();
        const thread = chats[targetCode];
        if (!thread) {
          sendJson(req, res, 404, { ok: false, error: "Обращение не найдено" });
          return;
        }
        const nowIso = new Date().toISOString();
        const messages = Array.isArray(thread.messages) ? [...thread.messages] : [];
        const latestUserMsg = [...messages].reverse().find((m) => m.sender === "user");
        messages.push({
          id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          ...(replyId ? { clientMsgId: replyId } : {}),
          sender: "admin",
          senderName: actor.label || "Администратор",
          text,
          scopeKey: latestUserMsg?.scopeKey || "general",
          ...(latestUserMsg?.context ? { context: latestUserMsg.context } : {}),
          at: nowIso,
        });
        chats[targetCode] = {
          ...thread,
          updatedAt: nowIso,
          unreadByAdmin: 0,
          unreadByUser: Number(thread.unreadByUser || 0) + 1,
          messages: messages.slice(-600),
        };
        saveSupportChats(chats);
        controlStore.recordTicketReplyId(targetCode, replyId || `r-${Date.now()}`);
        controlStore.appendAudit({ actorCode: actor.code, actorRole: actor.role, action: "ticket.reply", target: targetCode });
        sendJson(req, res, 200, { ok: true, thread: chats[targetCode] });
        return;
      }

      if (pathname.startsWith("/api/admin/control/tickets/") && method === "PATCH") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "support");
        if (!actor) return;
        const targetCode = decodeURIComponent(pathname.slice("/api/admin/control/tickets/".length)).trim().toUpperCase();
        const body = await readJsonBody(req);
        const r = controlStore.updateTicket(actor, targetCode, body);
        sendJson(req, res, r.ok ? 200 : r.status || 400, r);
        return;
      }

      if (pathname === "/api/admin/control/system" && method === "GET") {
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "manageOps");
        if (!actor) return;
        const health = controlStore.getSystemHealth({
          analyticsEnabled: isAnalyticsEnabled(),
          calendarEnabled: isCalendarEnabled(),
          deliveryEnabled: isDeliveryEnabled(),
        });
        sendJson(req, res, 200, { ok: true, ...health, curriculumVersion, realVersion });
        return;
      }

      if (pathname === "/api/admin/control/system/test-fault" && method === "POST") {
        if (process.env.VALENT_ALLOW_TEST_FAULT !== "1") {
          sendJson(req, res, 404, { ok: false, error: "Not available" });
          return;
        }
        const keys = loadKeysStore();
        const actor = requirePerm(req, res, keys, "manageOps");
        if (!actor) return;
        const body = await readJsonBody(req);
        const ok = controlStore.setTestFault(body.bucket, body);
        sendJson(req, res, ok ? 200 : 400, { ok });
        return;
      }

      sendJson(req, res, 404, { ok: false, error: `Неизвестный маршрут: ${method} ${pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ошибка сервера";
      if (msg === "BODY_TOO_LARGE") {
        sendJson(req, res, 413, { ok: false, error: "Слишком большой размер запроса" });
        return;
      }
      if (msg === "INVALID_JSON") {
        sendJson(req, res, 400, { ok: false, error: "Некорректный JSON" });
        return;
      }
      sendJson(req, res, 500, { ok: false, error: msg });
    }
  };
}
