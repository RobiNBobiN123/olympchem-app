import { FULL_ACCESS_CONFIG, isAccessExpired, SUBSCRIPTION_PRESETS } from "./access";
import { getOrCreateDeviceId } from "./storage";
import { getTelegramDeviceLabel } from "./telegram";
import {
  AccessKeyRecord,
  AdminAiConfigPayload,
  AdminAiConfigView,
  AdminChatsPayload,
  AdminMonitoringPayload,
  AuthSession,
  BankProblem,
  CatalogDataset,
  ChatContextMeta,
  ChatQuotaInfo,
  CurriculumDataset,
  KeyAccessConfig,
  KeyProgressSummary,
  Lesson,
  RealProblem,
  RealProblemsCatalogDataset,
  StudentProgressDetail,
  SupportChatThread,
  TrapCard,
  UserRole,
} from "./types";

export const ROOT_ADMIN_KEY = "KELIF-ROOT-2026-CHEM9";
export const DEFAULT_NATIVE_API_BASE_URL = "https://kruzhok-studio.ru";

const API_BASE_OVERRIDE_KEY = "olympchem_api_base_url_v1";
const LOCAL_KEYS_STORAGE = "olympchem_local_keys_v1";
const LOCAL_CURRICULUM_STORAGE = "olympchem_local_curriculum_v1";
const CONTENT_CACHE_SESSION_KEY = "olympchem_content_cache_v1";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

export function getApiBaseUrl(): string {
  try {
    const override = localStorage.getItem(API_BASE_OVERRIDE_KEY);
    if (override && override.trim()) {
      return override.trim().replace(/\/+$/, "");
    }
  } catch {
    // ignore
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (typeof envUrl === "string" && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, "");
  }
  if (
    typeof window !== "undefined" &&
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  ) {
    return DEFAULT_NATIVE_API_BASE_URL;
  }
  return "";
}

export function setApiBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, "");
    if (!cleaned) {
      localStorage.removeItem(API_BASE_OVERRIDE_KEY);
    } else {
      localStorage.setItem(API_BASE_OVERRIDE_KEY, cleaned);
    }
  } catch {
    // ignore
  }
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith("data:")) {
    return pathOrUrl;
  }
  const base = getApiBaseUrl();
  if (!base) return pathOrUrl;
  const rel = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${rel}`;
}

export function detectDeviceLabel(): string {
  if (typeof window === "undefined") return "Web";
  const tgLabel = getTelegramDeviceLabel();
  if (tgLabel) return tgLabel;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    const plat = cap.getPlatform?.() || "mobile";
    return plat === "android" ? "Android APK" : plat === "ios" ? "iOS App" : `${plat} App`;
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Android/i.test(ua)) return "Android Browser";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS Browser";
  if (/Windows/i.test(ua)) return "Windows Browser";
  if (/Mac OS X/i.test(ua)) return "macOS Browser";
  if (/Linux/i.test(ua)) return "Linux Browser";
  return "Web Browser";
}

// ==================== CONTENT MEMORY + SESSION CACHE ====================

interface ContentCacheState {
  version: string;
  lessons: Record<string, Lesson>;
  quickProblems: Record<string, BankProblem>;
  realProblems: Record<string, RealProblem>;
}

let memContentCache: ContentCacheState = {
  version: "",
  lessons: {},
  quickProblems: {},
  realProblems: {},
};

function ensureCacheVersion(version?: string): ContentCacheState {
  if (version && memContentCache.version && memContentCache.version !== version) {
    clearContentCache();
  }
  if (version) {
    memContentCache.version = version;
  }
  return memContentCache;
}

export function clearContentCache(): void {
  memContentCache = { version: "", lessons: {}, quickProblems: {}, realProblems: {} };
  try {
    sessionStorage.removeItem(CONTENT_CACHE_SESSION_KEY);
  } catch {
    // ignore
  }
}

function hydrateCacheFromSession(version?: string): void {
  try {
    const raw = sessionStorage.getItem(CONTENT_CACHE_SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as ContentCacheState;
    if (!parsed || typeof parsed !== "object") return;
    if (version && parsed.version && parsed.version !== version) return;
    if (!memContentCache.version || memContentCache.version === parsed.version) {
      memContentCache = {
        version: parsed.version || version || "",
        lessons: { ...(parsed.lessons || {}), ...memContentCache.lessons },
        quickProblems: { ...(parsed.quickProblems || {}), ...memContentCache.quickProblems },
        realProblems: { ...(parsed.realProblems || {}), ...memContentCache.realProblems },
      };
    }
  } catch {
    // ignore
  }
}

function persistCacheToSession(): void {
  try {
    const serialized = JSON.stringify(memContentCache);
    if (serialized.length < 3_500_000) {
      sessionStorage.setItem(CONTENT_CACHE_SESSION_KEY, serialized);
    }
  } catch {
    // ignore quota errors
  }
}

// ==================== LOCAL FALLBACK HELPERS ====================

function createLocalRootRecord(): AccessKeyRecord {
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

function loadLocalKeys(): AccessKeyRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEYS_STORAGE);
    const parsed = raw ? (JSON.parse(raw) as AccessKeyRecord[]) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    if (!list.some((k) => k.code === ROOT_ADMIN_KEY)) {
      list.unshift(createLocalRootRecord());
    }
    localStorage.setItem(LOCAL_KEYS_STORAGE, JSON.stringify(list));
    return list;
  } catch {
    return [createLocalRootRecord()];
  }
}

function saveLocalKeys(keys: AccessKeyRecord[]): void {
  try {
    localStorage.setItem(LOCAL_KEYS_STORAGE, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

function randomChunk(len: number): string {
  const arr = new Uint8Array(len);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let s = "";
  for (let i = 0; i < len; i++) {
    s += ALPHABET[arr[i] % ALPHABET.length];
  }
  return s;
}

function generateLocalCode(role: "admin" | "user", existing: Set<string>, presetId?: string): string {
  const presetMap: Record<string, string> = {
    zero_munic: "KELIF-0M",
    munic_re: "KELIF-MR",
    re_ze: "KELIF-RZ",
    munic_ze: "KELIF-MZ",
    zero_vseros: "KELIF-ALL",
  };
  const prefix = role === "admin" ? "KELIF-ADM" : (presetId && presetMap[presetId]) || "KELIF-USR";
  for (let i = 0; i < 40; i++) {
    const candidate = `${prefix}-${randomChunk(4)}-${randomChunk(4)}`;
    if (!existing.has(candidate)) {
      existing.add(candidate);
      return candidate;
    }
  }
  return `${prefix}-${randomChunk(4)}-${randomChunk(6)}`;
}

// ==================== CORE FETCH ====================

async function tryApiFetch(
  apiPath: string,
  init?: RequestInit
): Promise<{ reachable: boolean; status: number; json: Record<string, unknown> | null }> {
  try {
    const headers = new Headers(init?.headers || {});
    if (!headers.has("x-device-id")) {
      headers.set("x-device-id", getOrCreateDeviceId());
    }
    const res = await fetch(resolveApiUrl(apiPath), { ...init, headers });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return { reachable: false, status: res.status, json: null };
    }
    const json = (await res.json()) as Record<string, unknown>;
    return { reachable: true, status: res.status, json };
  } catch {
    return { reachable: false, status: 0, json: null };
  }
}

function assertApiOk(
  res: { reachable: boolean; status: number; json: Record<string, unknown> | null },
  fallbackErr: string
): Record<string, unknown> {
  if (!res.reachable || !res.json) {
    throw new ApiRequestError("Нет связи с сервером. Проверьте интернет-соединение.", 0, "OFFLINE");
  }
  if (res.status >= 400 || res.json.ok === false) {
    const msg = typeof res.json.error === "string" ? res.json.error : fallbackErr;
    const code = typeof res.json.code === "string" ? res.json.code : undefined;
    throw new ApiRequestError(msg, res.status, code);
  }
  return res.json;
}

// ==================== AUTH & PRESENCE ====================

export async function checkServerMode(): Promise<"server" | "local"> {
  const res = await tryApiFetch("/api/health");
  return res.reachable && res.json?.ok === true ? "server" : "local";
}

export async function loginWithKey(
  rawCode: string,
  displayName: string
): Promise<{ ok: boolean; session?: AuthSession; error?: string; mode: "server" | "local" }> {
  const code = rawCode.trim().toUpperCase();
  const deviceId = getOrCreateDeviceId();
  const deviceLabel = detectDeviceLabel();

  const res = await tryApiFetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, displayName, deviceId, deviceLabel }),
  });

  if (res.reachable && res.json) {
    if (res.status >= 200 && res.status < 300 && res.json.ok && res.json.session) {
      return {
        ok: true,
        session: res.json.session as AuthSession,
        mode: "server",
      };
    }
    return {
      ok: false,
      error: typeof res.json.error === "string" ? res.json.error : "Ошибка авторизации",
      mode: "server",
    };
  }

  // Offline fallback
  if (!code) {
    return { ok: false, error: "Введите ключ доступа", mode: "local" };
  }
  const keys = loadLocalKeys();
  const idx = keys.findIndex((k) => k.code === code);
  if (idx === -1) {
    return { ok: false, error: "Неверный ключ доступа", mode: "local" };
  }
  const rec = keys[idx];
  if (rec.revoked) {
    return { ok: false, error: "Ключ деактивирован", mode: "local" };
  }
  if (rec.role === "user" && isAccessExpired(rec.access?.expiresAt)) {
    return { ok: false, error: "Срок действия ключа истёк", mode: "local" };
  }
  const activations = [...(rec.activations || [])];
  const actIdx = activations.findIndex((a) => a.deviceId === deviceId);
  const name =
    displayName.trim() ||
    (rec.role === "root_admin"
      ? "Первоадмин"
      : rec.role === "admin"
      ? "Администратор"
      : rec.label || "Участник");

  if (actIdx === -1) {
    if (rec.maxUses !== null && rec.usedCount >= rec.maxUses) {
      return { ok: false, error: "Лимит активаций исчерпан", mode: "local" };
    }
    activations.push({ deviceId, displayName: name, deviceLabel, at: new Date().toISOString() });
  } else {
    activations[actIdx] = { ...activations[actIdx], displayName: name, deviceLabel, at: new Date().toISOString() };
  }
  keys[idx] = { ...rec, activations, usedCount: activations.length };
  saveLocalKeys(keys);

  return {
    ok: true,
    session: {
      code: rec.code,
      role: rec.role,
      label: rec.label,
      displayName: name,
      access: rec.role === "user" ? rec.access ?? FULL_ACCESS_CONFIG : FULL_ACCESS_CONFIG,
    },
    mode: "local",
  };
}

export async function verifySessionKey(code: string): Promise<{
  valid: boolean;
  reason?: string;
  role?: UserRole;
  label?: string;
  access?: KeyAccessConfig;
  curriculumVersion?: string;
}> {
  const res = await tryApiFetch("/api/auth/verify", {
    headers: { "x-access-key": code },
    cache: "no-store",
  });
  if (res.reachable && res.json) {
    return {
      valid: Boolean(res.json.valid),
      reason: typeof res.json.reason === "string" ? res.json.reason : undefined,
      role: res.json.role as UserRole | undefined,
      label: typeof res.json.label === "string" ? res.json.label : undefined,
      access: res.json.access as KeyAccessConfig | undefined,
      curriculumVersion:
        typeof res.json.curriculumVersion === "string" ? res.json.curriculumVersion : undefined,
    };
  }
  const keys = loadLocalKeys();
  const found = keys.find(
    (k) => k.code === code && !k.revoked && (k.role !== "user" || !isAccessExpired(k.access?.expiresAt))
  );
  return found
    ? {
        valid: true,
        role: found.role,
        label: found.label,
        access: found.role === "user" ? found.access ?? FULL_ACCESS_CONFIG : FULL_ACCESS_CONFIG,
      }
    : { valid: false };
}

export interface PresencePingResult {
  reachable: boolean;
  valid: boolean;
  code?: string;
  curriculumVersion?: string;
  access?: KeyAccessConfig;
  unreadAdminChats?: number;
  unreadUserChats?: number;
}

export async function sendPresencePing(
  accessKey: string,
  payload: {
    activity: string;
    displayName?: string;
    progressSummary?: KeyProgressSummary;
    progressDetail?: StudentProgressDetail;
  }
): Promise<PresencePingResult> {
  const res = await tryApiFetch("/api/ping", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify({
      activity: payload.activity,
      displayName: payload.displayName,
      deviceLabel: detectDeviceLabel(),
      progressSummary: payload.progressSummary,
      progressDetail: payload.progressDetail,
    }),
  });
  if (!res.reachable || !res.json) {
    return { reachable: false, valid: true };
  }
  if (res.status === 401 || res.status === 403 || res.json.valid === false) {
    return {
      reachable: true,
      valid: false,
      code: typeof res.json.code === "string" ? res.json.code : undefined,
    };
  }
  return {
    reachable: true,
    valid: true,
    curriculumVersion:
      typeof res.json.curriculumVersion === "string" ? res.json.curriculumVersion : undefined,
    access: res.json.access as KeyAccessConfig | undefined,
    unreadAdminChats:
      typeof res.json.unreadAdminChats === "number" ? res.json.unreadAdminChats : undefined,
    unreadUserChats:
      typeof res.json.unreadUserChats === "number" ? res.json.unreadUserChats : undefined,
  };
}

// ==================== THIN-CLIENT ON-DEMAND CONTENT API ====================

export async function fetchCatalog(accessKey: string): Promise<CatalogDataset> {
  const res = await tryApiFetch("/api/catalog", {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить каталог курса");
  const dataset = json as unknown as CatalogDataset;
  if (dataset.version) {
    ensureCacheVersion(dataset.version);
  }
  return dataset;
}

export async function fetchLessonById(
  accessKey: string,
  lessonId: string,
  catalogVersion?: string
): Promise<Lesson> {
  hydrateCacheFromSession(catalogVersion);
  const cache = ensureCacheVersion(catalogVersion);
  if (cache.lessons[lessonId] && cache.lessons[lessonId].steps?.length > 0) {
    return cache.lessons[lessonId];
  }
  const res = await tryApiFetch(`/api/lesson/${encodeURIComponent(lessonId)}`, {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить модуль");
  const lesson = json.lesson as Lesson;
  const ver = typeof json.version === "string" ? json.version : catalogVersion;
  ensureCacheVersion(ver).lessons[lessonId] = lesson;
  persistCacheToSession();
  return lesson;
}

export async function fetchQuickProblemById(
  accessKey: string,
  problemId: string,
  catalogVersion?: string
): Promise<BankProblem> {
  hydrateCacheFromSession(catalogVersion);
  const cache = ensureCacheVersion(catalogVersion);
  if (cache.quickProblems[problemId]?.step) {
    return cache.quickProblems[problemId];
  }
  const res = await tryApiFetch(`/api/quick-problem/${encodeURIComponent(problemId)}`, {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить задачу");
  const problem = json.problem as BankProblem;
  const ver = typeof json.version === "string" ? json.version : catalogVersion;
  ensureCacheVersion(ver).quickProblems[problemId] = problem;
  persistCacheToSession();
  return problem;
}

let realCatalogCache: RealProblemsCatalogDataset | null = null;
let realCatalogPromise: Promise<RealProblemsCatalogDataset> | null = null;

export function clearRealCatalogCache(): void {
  realCatalogCache = null;
  realCatalogPromise = null;
}

export async function fetchRealProblemsCatalog(
  accessKey: string
): Promise<RealProblemsCatalogDataset> {
  if (realCatalogCache) return realCatalogCache;
  if (!realCatalogPromise) {
    realCatalogPromise = tryApiFetch("/api/real-problems/catalog", {
      headers: { "x-access-key": accessKey },
      cache: "no-store",
    })
      .then((res) => {
        const json = assertApiOk(res, "Не удалось загрузить каталог олимпиадных задач");
        const data = json as unknown as RealProblemsCatalogDataset;
        if (!Array.isArray(data.problems)) {
          throw new ApiRequestError("Некорректный формат каталога реальных задач", 500);
        }
        realCatalogCache = data;
        return data;
      })
      .catch((err) => {
        realCatalogPromise = null;
        throw err;
      });
  }
  return realCatalogPromise;
}

export async function fetchRealProblemById(
  accessKey: string,
  problemId: number
): Promise<RealProblem> {
  const cacheKey = String(problemId);
  if (memContentCache.realProblems[cacheKey]) {
    return memContentCache.realProblems[cacheKey];
  }
  const res = await tryApiFetch(`/api/real-problem/${problemId}`, {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить условие задачи");
  const rawProblem = json.problem as RealProblem;
  const problem: RealProblem = {
    ...rawProblem,
    statementImages: rawProblem.statementImages?.map((src) => resolveApiUrl(src)),
    solutionImages: rawProblem.solutionImages?.map((src) => resolveApiUrl(src)),
  };
  memContentCache.realProblems[cacheKey] = problem;
  persistCacheToSession();
  return problem;
}

export async function fetchTrapsDeck(accessKey: string): Promise<TrapCard[]> {
  const res = await tryApiFetch("/api/traps", {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить колоду ловушек");
  return Array.isArray(json.traps) ? (json.traps as TrapCard[]) : [];
}

// ==================== ADMIN CURRICULUM & SERVER TOOLS ====================

export async function fetchFullCurriculumForAdmin(
  accessKey: string
): Promise<{ data: CurriculumDataset; mode: "server" | "local" }> {
  const res = await tryApiFetch("/api/curriculum", {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  if (res.reachable && res.status === 200 && res.json && Array.isArray(res.json.tracks)) {
    return { data: res.json as unknown as CurriculumDataset, mode: "server" };
  }
  if (res.reachable && res.status >= 400) {
    throw new ApiRequestError(
      typeof res.json?.error === "string" ? res.json.error : "Нет прав для загрузки полного курса",
      res.status
    );
  }
  const localRaw = localStorage.getItem(LOCAL_CURRICULUM_STORAGE);
  if (localRaw) {
    const parsed = JSON.parse(localRaw) as CurriculumDataset;
    if (parsed && Array.isArray(parsed.tracks)) {
      return { data: parsed, mode: "local" };
    }
  }
  throw new ApiRequestError("Сервер недоступен для редактирования курса", 0, "OFFLINE");
}

export async function saveCurriculum(
  accessKey: string,
  data: CurriculumDataset
): Promise<{ ok: boolean; savedAt?: string; mode: "server" | "local"; error?: string }> {
  const res = await tryApiFetch("/api/curriculum", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify(data),
  });

  if (res.reachable && res.json) {
    if (res.status >= 200 && res.status < 300 && res.json.ok) {
      clearContentCache();
      return {
        ok: true,
        savedAt: typeof res.json.savedAt === "string" ? res.json.savedAt : new Date().toISOString(),
        mode: "server",
      };
    }
    return {
      ok: false,
      mode: "server",
      error: typeof res.json.error === "string" ? res.json.error : "Не удалось сохранить курс",
    };
  }

  try {
    const savedAt = new Date().toISOString();
    localStorage.setItem(LOCAL_CURRICULUM_STORAGE, JSON.stringify({ ...data, generatedAt: savedAt }));
    return { ok: true, savedAt, mode: "local" };
  } catch {
    return { ok: false, mode: "local", error: "Переполнена локальная память браузера" };
  }
}

export async function reloadServerContent(accessKey: string): Promise<{
  curriculumVersion: string;
  realVersion: string;
  lessonsCount: number;
  quickCount: number;
  realCount: number;
}> {
  const res = await tryApiFetch("/api/admin/reload", {
    method: "POST",
    headers: { "x-access-key": accessKey },
  });
  const json = assertApiOk(res, "Не удалось перечитать файлы контента");
  clearContentCache();
  clearRealCatalogCache();
  return {
    curriculumVersion: String(json.curriculumVersion || ""),
    realVersion: String(json.realVersion || ""),
    lessonsCount: Number(json.lessonsCount || 0),
    quickCount: Number(json.quickCount || 0),
    realCount: Number(json.realCount || 0),
  };
}

export async function decodeWatermark(
  accessKey: string,
  text: string
): Promise<{ found: boolean; code?: string; label?: string; role?: string }> {
  const res = await tryApiFetch("/api/admin/decode-watermark", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify({ text }),
  });
  const json = assertApiOk(res, "Ошибка проверки водяного знака");
  return (json.match as { found: boolean; code?: string; label?: string; role?: string }) || { found: false };
}

// ==================== KEYS MANAGEMENT ====================

export async function listAccessKeys(accessKey: string): Promise<{
  keys: AccessKeyRecord[];
  onlineCount: number;
  curriculumVersion?: string;
  serverTime?: string;
  mode: "server" | "local";
}> {
  const res = await tryApiFetch("/api/keys", {
    headers: { "x-access-key": accessKey },
    cache: "no-store",
  });
  if (res.reachable && res.json && Array.isArray(res.json.keys)) {
    return {
      keys: res.json.keys as AccessKeyRecord[],
      onlineCount: Number(res.json.onlineCount || 0),
      curriculumVersion:
        typeof res.json.curriculumVersion === "string" ? res.json.curriculumVersion : undefined,
      serverTime: typeof res.json.serverTime === "string" ? res.json.serverTime : undefined,
      mode: "server",
    };
  }
  if (res.reachable && res.status >= 400) {
    throw new Error(typeof res.json?.error === "string" ? res.json.error : "Нет доступа к ключам");
  }
  return { keys: loadLocalKeys(), onlineCount: 0, mode: "local" };
}

export async function createAccessKeys(
  accessKey: string,
  payload: {
    role: "admin" | "user";
    label: string;
    maxUses: number | null;
    count: number;
    access?: KeyAccessConfig;
  }
): Promise<AccessKeyRecord[]> {
  const res = await tryApiFetch("/api/keys", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify(payload),
  });
  if (res.reachable && res.json) {
    if (res.status >= 200 && res.status < 300 && Array.isArray(res.json.keys)) {
      return res.json.keys as AccessKeyRecord[];
    }
    throw new Error(typeof res.json.error === "string" ? res.json.error : "Ошибка генерации ключей");
  }

  const keys = loadLocalKeys();
  const existing = new Set(keys.map((k) => k.code));
  const now = new Date().toISOString();
  const resolvedAccess: KeyAccessConfig =
    payload.role === "admin"
      ? FULL_ACCESS_CONFIG
      : payload.access ?? SUBSCRIPTION_PRESETS.zero_vseros.config;
  const created: AccessKeyRecord[] = [];
  for (let i = 0; i < payload.count; i++) {
    const code = generateLocalCode(payload.role, existing, resolvedAccess.presetId);
    created.push({
      code,
      role: payload.role,
      label: payload.count > 1 ? `${payload.label} #${i + 1}` : payload.label,
      maxUses: payload.maxUses,
      usedCount: 0,
      activations: [],
      createdAt: now,
      createdBy: accessKey,
      revoked: false,
      access: resolvedAccess,
    });
  }
  saveLocalKeys([keys[0], ...created, ...keys.slice(1)]);
  return created;
}

export async function updateAccessKey(
  accessKey: string,
  code: string,
  patch: {
    revoked?: boolean;
    label?: string;
    maxUses?: number | null;
    role?: "admin" | "user";
    access?: KeyAccessConfig;
  }
): Promise<void> {
  const res = await tryApiFetch(`/api/keys/${encodeURIComponent(code)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify(patch),
  });
  if (res.reachable) {
    if (res.status >= 400) {
      throw new Error(typeof res.json?.error === "string" ? res.json.error : "Ошибка обновления ключа");
    }
    return;
  }

  const keys = loadLocalKeys();
  const idx = keys.findIndex((k) => k.code === code);
  if (idx !== -1 && code !== ROOT_ADMIN_KEY) {
    keys[idx] = { ...keys[idx], ...patch };
    saveLocalKeys(keys);
  }
}

export async function resetKeyDevices(accessKey: string, code: string): Promise<void> {
  const res = await tryApiFetch(`/api/keys/${encodeURIComponent(code)}/reset-devices`, {
    method: "POST",
    headers: { "x-access-key": accessKey },
  });
  assertApiOk(res, "Не удалось сбросить устройства");
}

export async function deleteAccessKey(accessKey: string, code: string): Promise<void> {
  const res = await tryApiFetch(`/api/keys/${encodeURIComponent(code)}`, {
    method: "DELETE",
    headers: { "x-access-key": accessKey },
  });
  if (res.reachable) {
    if (res.status >= 400) {
      throw new Error(typeof res.json?.error === "string" ? res.json.error : "Ошибка удаления ключа");
    }
    return;
  }

  if (code !== ROOT_ADMIN_KEY) {
    saveLocalKeys(loadLocalKeys().filter((k) => k.code !== code));
  }
}

// ==================== SUPPORT CHAT ====================

export function buildChatScopeKey(contextMeta?: ChatContextMeta, contextLabel?: string): string {
  if (contextMeta?.kind === "lesson" && contextMeta.lessonId) {
    const cleanId = contextMeta.lessonId.trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    const sIdx =
      typeof contextMeta.stepIndex === "number" && Number.isFinite(contextMeta.stepIndex)
        ? Math.max(0, Math.floor(contextMeta.stepIndex))
        : 0;
    if (cleanId) return `lesson:${cleanId}:s${sIdx}`;
  }
  if (contextMeta?.kind === "quick_problem" && contextMeta.problemId) {
    const cleanPid = contextMeta.problemId.trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    if (cleanPid) return `quick:${cleanPid}`;
  }
  if (
    contextMeta?.kind === "real_problem" &&
    typeof contextMeta.realProblemId === "number" &&
    Number.isFinite(contextMeta.realProblemId)
  ) {
    return `real:${Math.floor(contextMeta.realProblemId)}`;
  }
  const label = (contextLabel || "").trim();
  const realMatch = label.match(/^Реальная #(\d+):/);
  if (realMatch) return `real:${realMatch[1]}`;
  return "general";
}

export async function fetchMyChat(
  code: string,
  scope?: string
): Promise<{
  ok: boolean;
  mode: "human" | "deepseek";
  quota?: ChatQuotaInfo;
  scopeKey?: string;
  allMessagesCount?: number;
  thread: SupportChatThread;
  error?: string;
}> {
  const emptyThread: SupportChatThread = {
    code,
    displayName: "",
    label: "",
    updatedAt: "",
    unreadByAdmin: 0,
    unreadByUser: 0,
    messages: [],
  };
  const pathUrl = scope
    ? `/api/chat/messages?scope=${encodeURIComponent(scope)}`
    : "/api/chat/messages";
  const res = await tryApiFetch(pathUrl, {
    headers: { "x-access-key": code },
    cache: "no-store",
  });
  if (!res.reachable || !res.json) {
    return { ok: false, mode: "human", thread: emptyThread, error: "Нет связи с сервером" };
  }
  if (res.status >= 400 || res.json.ok === false) {
    return {
      ok: false,
      mode: "human",
      thread: emptyThread,
      error: typeof res.json.error === "string" ? res.json.error : "Не удалось загрузить чат",
    };
  }
  return {
    ok: true,
    mode: res.json.mode === "deepseek" ? "deepseek" : "human",
    quota: res.json.quota as ChatQuotaInfo | undefined,
    scopeKey: typeof res.json.scopeKey === "string" ? res.json.scopeKey : undefined,
    allMessagesCount:
      typeof res.json.allMessagesCount === "number" ? res.json.allMessagesCount : undefined,
    thread: (res.json.thread as SupportChatThread) || emptyThread,
  };
}

export async function sendMyChatMessage(
  code: string,
  text: string,
  context?: string,
  escalate?: boolean,
  contextMeta?: ChatContextMeta,
  returnScope?: "current" | "all",
  clientMsgId?: string
): Promise<{
  ok: boolean;
  mode: "human" | "deepseek";
  quota?: ChatQuotaInfo;
  scopeKey?: string;
  allMessagesCount?: number;
  thread?: SupportChatThread;
  error?: string;
}> {
  const res = await tryApiFetch("/api/chat/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": code,
    },
    body: JSON.stringify({
      text,
      context,
      ...(contextMeta ? { contextMeta } : {}),
      ...(returnScope ? { returnScope } : {}),
      ...(escalate ? { escalate: true } : {}),
      ...(clientMsgId ? { clientMsgId } : {}),
    }),
  });
  if (!res.reachable || !res.json) {
    return { ok: false, mode: "human", error: "Нет связи с сервером" };
  }
  if (res.status >= 400 || res.json.ok === false) {
    return {
      ok: false,
      mode: res.json.mode === "deepseek" ? "deepseek" : "human",
      error: typeof res.json.error === "string" ? res.json.error : "Не удалось отправить сообщение",
    };
  }
  return {
    ok: true,
    mode: res.json.mode === "deepseek" ? "deepseek" : "human",
    quota: res.json.quota as ChatQuotaInfo | undefined,
    scopeKey: typeof res.json.scopeKey === "string" ? res.json.scopeKey : undefined,
    allMessagesCount:
      typeof res.json.allMessagesCount === "number" ? res.json.allMessagesCount : undefined,
    thread: res.json.thread as SupportChatThread | undefined,
  };
}

export async function markMyChatRead(code: string): Promise<void> {
  await tryApiFetch("/api/chat/read", {
    method: "POST",
    headers: { "x-access-key": code },
  });
}

export async function fetchAdminChats(code: string): Promise<AdminChatsPayload> {
  const res = await tryApiFetch("/api/admin/chats", {
    headers: { "x-access-key": code },
    cache: "no-store",
  });
  const json = assertApiOk(res, "Не удалось загрузить обращения учеников");
  return {
    ok: true,
    mode: json.mode === "deepseek" ? "deepseek" : "human",
    totalUnread: Number(json.totalUnread || 0),
    threads: Array.isArray(json.threads) ? (json.threads as SupportChatThread[]) : [],
  };
}

export async function replyAdminChat(
  code: string,
  targetCode: string,
  text: string
): Promise<{ ok: boolean; thread?: SupportChatThread; error?: string }> {
  const res = await tryApiFetch("/api/admin/chats/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": code,
    },
    body: JSON.stringify({ code: targetCode, text }),
  });
  if (!res.reachable || !res.json) {
    return { ok: false, error: "Нет связи с сервером" };
  }
  if (res.status >= 400 || res.json.ok === false) {
    return {
      ok: false,
      error: typeof res.json.error === "string" ? res.json.error : "Не удалось отправить ответ",
    };
  }
  return {
    ok: true,
    thread: res.json.thread as SupportChatThread | undefined,
  };
}

export async function markAdminChatRead(code: string, targetCode: string): Promise<void> {
  await tryApiFetch("/api/admin/chats/read", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": code,
    },
    body: JSON.stringify({ code: targetCode }),
  });
}

export async function fetchAdminAiConfig(code: string): Promise<AdminAiConfigPayload> {
  const res = await tryApiFetch("/api/admin/ai-config", {
    headers: { "x-access-key": code },
    cache: "no-store",
  });
  return assertApiOk(res, "Не удалось загрузить настройки ИИ") as unknown as AdminAiConfigPayload;
}

export async function saveAdminAiConfig(
  code: string,
  patch: Partial<AdminAiConfigView> & {
    apiKey?: string;
    clearApiKey?: boolean;
    primaryApiKey?: string;
    clearPrimaryApiKey?: boolean;
  }
): Promise<AdminAiConfigPayload> {
  const res = await tryApiFetch("/api/admin/ai-config", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": code,
    },
    body: JSON.stringify(patch),
  });
  return assertApiOk(res, "Не удалось сохранить настройки ИИ") as unknown as AdminAiConfigPayload;
}

export async function testAdminAiConfig(
  code: string,
  draft?: {
    target?: "primary" | "fallback";
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    primaryApiKey?: string;
    primaryBaseUrl?: string;
    primaryModel?: string;
  }
): Promise<{
  ok: boolean;
  target?: "primary" | "fallback";
  latencyMs?: number;
  model?: string;
  reply?: string;
  error?: string;
}> {
  const res = await tryApiFetch("/api/admin/ai-config/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": code,
    },
    body: JSON.stringify(draft || {}),
  });
  if (!res.reachable || !res.json) {
    return { ok: false, error: "Нет связи с сервером" };
  }
  return {
    ok: Boolean(res.json.ok),
    latencyMs: typeof res.json.latencyMs === "number" ? res.json.latencyMs : undefined,
    model: typeof res.json.model === "string" ? res.json.model : undefined,
    reply: typeof res.json.reply === "string" ? res.json.reply : undefined,
    error: typeof res.json.error === "string" ? res.json.error : undefined,
  };
}

export function reportActivityEvent(
  accessKey: string,
  payload: {
    type:
      | "step_done"
      | "lesson_done"
      | "quick_solved"
      | "real_solved"
      | "answer_wrong"
      | "answer_revealed"
      | "hint_used";
    title?: string;
    detail?: string;
    lessonId?: string;
    stepIndex?: number;
    problemId?: string;
    realProblemId?: number;
    displayName?: string;
    progressSummary?: KeyProgressSummary;
    progressDetail?: StudentProgressDetail;
  }
): void {
  if (!accessKey) return;
  void tryApiFetch("/api/activity/event", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-access-key": accessKey,
    },
    body: JSON.stringify({
      ...payload,
      deviceLabel: detectDeviceLabel(),
    }),
  }).catch(() => {
    // fire-and-forget telemetry
  });
}

export async function fetchAdminMonitoring(
  code: string,
  opts?: { code?: string; includeAdmins?: boolean; limit?: number }
): Promise<AdminMonitoringPayload> {
  const params = new URLSearchParams();
  if (opts?.code) params.set("code", opts.code);
  if (opts?.includeAdmins) params.set("includeAdmins", "1");
  if (typeof opts?.limit === "number") params.set("limit", String(opts.limit));
  const qs = params.toString();
  const res = await tryApiFetch(`/api/admin/monitoring${qs ? `?${qs}` : ""}`, {
    headers: { "x-access-key": code },
    cache: "no-store",
  });
  return assertApiOk(
    res,
    "Не удалось загрузить статистику учеников"
  ) as unknown as AdminMonitoringPayload;
}
