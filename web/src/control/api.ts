import { resolveApiUrl } from "../api";
import { getOrCreateDeviceId } from "../storage";
import {
  ControlCabinetPayload,
  ControlCalendarConflict,
  ControlCalendarEvent,
  ControlImportBatch,
  ControlOverviewPayload,
  ControlProfile,
  ControlScheduleMeta,
  ControlStudentDetailPayload,
  ControlStudentsPayload,
  ControlSystemHealthPayload,
  ControlTicket,
} from "../types";

export class ControlApiError extends Error {
  status: number;
  serverEvent?: ControlCalendarEvent;
  constructor(message: string, status: number, serverEvent?: ControlCalendarEvent) {
    super(message);
    this.name = "ControlApiError";
    this.status = status;
    this.serverEvent = serverEvent;
  }
}

function getClientTz(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Yekaterinburg";
  } catch {
    return "Asia/Yekaterinburg";
  }
}

async function ctrlFetch<T>(
  path: string,
  accessKey: string,
  init?: RequestInit & { signal?: AbortSignal }
): Promise<T> {
  const headers = new Headers(init?.headers || {});
  headers.set("x-access-key", accessKey);
  headers.set("x-device-id", getOrCreateDeviceId());
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(resolveApiUrl(path), {
    ...init,
    headers,
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.ok === false) {
    throw new ControlApiError(
      (json && typeof json.error === "string" && json.error) || `Ошибка сервера (${res.status})`,
      res.status,
      json?.serverEvent
    );
  }
  return json as T;
}

// Per-account offline cache snapshot (strictly keyed by accessKey and cleared on logout)
function cacheKey(scope: string, code: string): string {
  return `valent_ctrl_cache_${scope}_${code}`;
}

export function saveControlCache<T>(scope: string, code: string, data: T): void {
  try {
    localStorage.setItem(cacheKey(scope, code), JSON.stringify({ at: Date.now(), data }));
  } catch {
    // ignore quota
  }
}

export function loadControlCache<T>(scope: string, code: string): { at: number; data: T } | null {
  try {
    const raw = localStorage.getItem(cacheKey(scope, code));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== "number") return null;
    return parsed as { at: number; data: T };
  } catch {
    return null;
  }
}

export function clearControlCaches(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("valent_ctrl_cache_")) toRemove.push(k);
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

// ==================== STUDENT API ====================

export async function fetchControlCabinet(
  code: string,
  opts?: { tz?: string; signal?: AbortSignal }
): Promise<ControlCabinetPayload> {
  const tz = opts?.tz || getClientTz();
  const data = await ctrlFetch<ControlCabinetPayload>(
    `/api/control/cabinet?tz=${encodeURIComponent(tz)}`,
    code,
    { signal: opts?.signal }
  );
  saveControlCache("cabinet", code, data);
  return data;
}

export async function updateControlProfile(
  code: string,
  patch: Partial<ControlProfile>
): Promise<{ ok: true; profile: ControlProfile }> {
  return ctrlFetch(`/api/control/profile`, code, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export interface ClientFactPayload {
  eventId: string;
  kind: "answer" | "hint" | "reveal" | "theory" | "mark";
  source: "course" | "quick" | "real";
  item: string;
  section?: string;
  trackId?: string;
  lessonId?: string;
  stepIndex?: number;
  title?: string;
  run?: string;
  attempt?: string;
  ok?: boolean;
  on?: boolean;
  preview?: boolean;
  at?: number;
}

export function sendControlFactFireAndForget(code: string, fact: ClientFactPayload): void {
  if (!code || fact.preview) return;
  void ctrlFetch(`/api/control/facts`, code, {
    method: "POST",
    body: JSON.stringify(fact),
  }).catch(() => {
    // Analytics must never block or break learning flow
  });
}

export function sendControlSessionHeartbeat(
  code: string,
  payload: {
    active: boolean;
    visible: boolean;
    tabId: string;
    intervalStartMs?: number;
    intervalEndMs?: number;
  }
): void {
  if (!code) return;
  void ctrlFetch(`/api/control/session-heartbeat`, code, {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function markControlNotificationsRead(code: string, ids?: string[]): Promise<void> {
  await ctrlFetch(`/api/control/notifications/read`, code, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
}

// ==================== CALENDAR API ====================

export async function fetchCalendarEvents(code: string, signal?: AbortSignal): Promise<{
  ok: true;
  events: ControlCalendarEvent[];
  notifications: ControlCabinetPayload["calendar"]["notifications"];
  unreadNotifications: number;
  timezone: string;
  scheduleMeta?: ControlScheduleMeta | null;
}> {
  return ctrlFetch(`/api/calendar/events`, code, { signal });
}

export async function createPrivateEventApi(
  code: string,
  payload: {
    title: string;
    type: number;
    localDate: string;
    timeStr?: string;
    allDay?: boolean;
    note?: string;
    alertMinutes?: number;
    sourceTimezone?: string;
  }
): Promise<{ ok: true; event: ControlCalendarEvent }> {
  return ctrlFetch(`/api/calendar/private`, code, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updatePrivateEventApi(
  code: string,
  id: string,
  payload: Partial<{
    title: string;
    type: number;
    localDate: string;
    timeStr: string;
    allDay: boolean;
    note: string;
    alertMinutes: number;
    done: boolean;
  }>
): Promise<{ ok: true; event: ControlCalendarEvent }> {
  return ctrlFetch(`/api/calendar/private/${encodeURIComponent(id)}`, code, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deletePrivateEventApi(code: string, id: string): Promise<void> {
  await ctrlFetch(`/api/calendar/private/${encodeURIComponent(id)}`, code, {
    method: "DELETE",
  });
}

export async function setSchoolEventMarkApi(
  code: string,
  id: string,
  payload: { marked?: boolean; alertMinutes?: number }
): Promise<void> {
  await ctrlFetch(`/api/calendar/school/${encodeURIComponent(id)}/mark`, code, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ==================== ADMIN CONTROL API ====================

export async function fetchAdminOverview(
  code: string,
  params: { period: string; from?: string; to?: string; tz?: string },
  signal?: AbortSignal
): Promise<ControlOverviewPayload> {
  const qs = new URLSearchParams();
  qs.set("period", params.period);
  qs.set("tz", params.tz || getClientTz());
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  return ctrlFetch<ControlOverviewPayload>(`/api/admin/control/overview?${qs.toString()}`, code, {
    signal,
  });
}

export async function fetchAdminStudents(
  code: string,
  params: { q?: string; filter?: string; track?: string; sort?: string; page?: number; pageSize?: number },
  signal?: AbortSignal
): Promise<ControlStudentsPayload> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.filter) qs.set("filter", params.filter);
  if (params.track) qs.set("track", params.track);
  if (params.sort) qs.set("sort", params.sort);
  qs.set("page", String(params.page || 1));
  qs.set("pageSize", String(params.pageSize || 25));
  return ctrlFetch<ControlStudentsPayload>(`/api/admin/control/students?${qs.toString()}`, code, {
    signal,
  });
}

export async function fetchAdminStudentDetail(
  code: string,
  studentCode: string,
  signal?: AbortSignal
): Promise<ControlStudentDetailPayload> {
  return ctrlFetch<ControlStudentDetailPayload>(
    `/api/admin/control/students/${encodeURIComponent(studentCode)}`,
    code,
    { signal }
  );
}

export async function fetchAdminCalendarEvents(
  code: string,
  signal?: AbortSignal
): Promise<{
  ok: true;
  events: ControlCalendarEvent[];
  scope: { schoolId: string; allSchool?: boolean; allowedGrades: string[]; allowedTracks: string[] };
  scheduleMeta?: ControlScheduleMeta | null;
  importLog?: ControlImportBatch[];
  conflicts?: ControlCalendarConflict[];
}> {
  return ctrlFetch(`/api/admin/calendar/events`, code, { signal });
}

export interface CalendarImportPlanResult {
  ok: true;
  dryRun: boolean;
  batchId: string | null;
  season: string;
  asOf: string;
  todayStr: string;
  summary: ControlImportBatch["summary"];
  items: Array<{
    change: "insert" | "link" | "skip" | "update" | "conflict" | "ambiguous";
    externalId: string;
    eventId?: string;
    title: string;
    mode: string;
    conflictingKeys?: string[];
  }>;
}

export async function previewAdminCalendarImport(
  code: string,
  pkg?: unknown,
  todayStr?: string
): Promise<CalendarImportPlanResult> {
  return ctrlFetch(`/api/admin/calendar/import/preview`, code, {
    method: "POST",
    body: JSON.stringify({ ...(pkg !== undefined ? { package: pkg } : {}), ...(todayStr ? { todayStr } : {}) }),
  });
}

export async function applyAdminCalendarImport(
  code: string,
  pkg?: unknown,
  todayStr?: string
): Promise<CalendarImportPlanResult> {
  return ctrlFetch(`/api/admin/calendar/import/apply`, code, {
    method: "POST",
    body: JSON.stringify({ ...(pkg !== undefined ? { package: pkg } : {}), ...(todayStr ? { todayStr } : {}) }),
  });
}

export async function rollbackAdminCalendarBatch(
  code: string,
  batchId: string
): Promise<{ ok: true; batchId: string; removed: number; restored: number; keptManual: number }> {
  return ctrlFetch(`/api/admin/calendar/import/rollback`, code, {
    method: "POST",
    body: JSON.stringify({ batchId }),
  });
}

export async function resolveAdminCalendarConflict(
  code: string,
  eventId: string,
  resolution: "keep_manual" | "accept_incoming"
): Promise<{ ok: true }> {
  return ctrlFetch(`/api/admin/calendar/conflicts/${encodeURIComponent(eventId)}/resolve`, code, {
    method: "POST",
    body: JSON.stringify({ resolution }),
  });
}

export async function checkAdminSheetsSync(
  code: string
): Promise<{ ok: boolean; disabled?: boolean; message?: string; error?: string }> {
  return ctrlFetch(`/api/admin/calendar/sheets/check`, code, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function createAdminCalendarEvent(
  code: string,
  payload: Record<string, unknown>
): Promise<{ ok: true; event: ControlCalendarEvent; recipientCount: number }> {
  return ctrlFetch(`/api/admin/calendar/events`, code, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminCalendarEvent(
  code: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ ok: true; event: ControlCalendarEvent; recipientCount: number }> {
  return ctrlFetch(`/api/admin/calendar/events/${encodeURIComponent(id)}`, code, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function actionAdminCalendarEvent(
  code: string,
  id: string,
  action: "publish" | "cancel" | "archive" | "duplicate" | "preview",
  body?: Record<string, unknown>
): Promise<{ ok: true; event: ControlCalendarEvent; recipientCount?: number }> {
  return ctrlFetch(`/api/admin/calendar/events/${encodeURIComponent(id)}/${action}`, code, {
    method: "POST",
    body: JSON.stringify(body || {}),
  });
}

export async function fetchAdminTickets(
  code: string,
  status = "all",
  signal?: AbortSignal
): Promise<{ ok: true; tickets: ControlTicket[] }> {
  return ctrlFetch(`/api/admin/control/tickets?status=${encodeURIComponent(status)}`, code, {
    signal,
  });
}

export async function replyAdminTicket(
  code: string,
  targetCode: string,
  text: string,
  replyId: string
): Promise<{ ok: true }> {
  return ctrlFetch(`/api/admin/control/tickets/${encodeURIComponent(targetCode)}/reply`, code, {
    method: "POST",
    body: JSON.stringify({ text, replyId }),
  });
}

export async function updateAdminTicket(
  code: string,
  targetCode: string,
  patch: { status?: "new" | "in_progress" | "closed"; assignSelf?: boolean; assigneeCode?: null }
): Promise<{ ok: true; ticket: ControlTicket }> {
  return ctrlFetch(`/api/admin/control/tickets/${encodeURIComponent(targetCode)}`, code, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function fetchAdminSystemHealth(
  code: string,
  signal?: AbortSignal
): Promise<ControlSystemHealthPayload> {
  return ctrlFetch<ControlSystemHealthPayload>(`/api/admin/control/system`, code, { signal });
}
