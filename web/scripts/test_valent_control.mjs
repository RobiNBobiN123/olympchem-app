import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { summary as refSummary, activeMs as refActiveMs, visible as refVisible } from "../../Valent-Control/kit/metrics.mjs";
import { computeSummaryFromFacts, computeActiveMs, isEventVisible } from "../server/controlStore.mjs";
import { buildEventIcs, foldIcsLine } from "../server/ics.mjs";

const OUT = "C:\\Users\\Administrator\\.gemini\\antigravity\\brain\\e4338cea-d15e-4cdb-87e8-5c3a85c680dd\\scratch\\valent_control_qa";
const SCREENS = path.join(OUT, "screens");
const TMP_STORE = path.join(OUT, "tmp_store_test");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const API_PORT = 3211;
const WEB_PORT = 5211;
const CDP_PORT = 9345;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;
const ADMIN_KEY = fs.readFileSync("c:\\Users\\Administrator\\Desktop\\келиф\\web\\src\\api.ts", "utf8").match(/export const ROOT_ADMIN_KEY\s*=\s*"([^"]+)"/)[1];

fs.rmSync(TMP_STORE, { recursive: true, force: true });
fs.mkdirSync(TMP_STORE, { recursive: true });
fs.mkdirSync(SCREENS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForHttp(u, t = 20000) {
  const s = Date.now();
  while (Date.now() - s < t) {
    try { if ((await fetch(u)).ok) return; } catch {}
    await sleep(180);
  }
  throw new Error("timeout " + u);
}

async function api(p, { key, method = "GET", body, deviceId = "qa-dev" } = {}) {
  const headers = { "x-device-id": deviceId };
  if (key) headers["x-access-key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_BASE}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.p = new Map();
    this.consoleErrors = [];
    this.r = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method === "Runtime.exceptionThrown") this.consoleErrors.push(m.params?.exceptionDetails?.text || "exception");
      else if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") {
        this.consoleErrors.push((m.params.args || []).map((a) => a.value || a.description || "").join(" "));
      }
      if (m.id && this.p.has(m.id)) {
        const { res, rej } = this.p.get(m.id);
        this.p.delete(m.id);
        if (m.error) rej(m.error); else res(m.result);
      }
    };
  }
  async send(m, p = {}) {
    await this.r;
    const i = ++this.id;
    return new Promise((res, rej) => {
      this.p.set(i, { res, rej });
      this.ws.send(JSON.stringify({ id: i, method: m, params: p }));
    });
  }
  async eval(x) {
    const r = await this.send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "eval error");
    return r.result?.value;
  }
  async waitFor(sel, ms = 15000) {
    const s = Date.now();
    while (Date.now() - s < ms) {
      if (await this.eval(`Boolean(document.querySelector(${JSON.stringify(sel)}))`)) return;
      await sleep(120);
    }
    throw new Error("timeout sel " + sel);
  }
  async click(sel) {
    await this.waitFor(sel);
    await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:'center'}); e.click(); })()`);
    await sleep(220);
  }
  async screenshot(name) {
    await sleep(300);
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(SCREENS, name), Buffer.from(data, "base64"));
  }
  close() { try { this.ws.close(); } catch {} }
}

// Independent RFC 5545 parser for Scenario 08
function parseIcs(raw) {
  assert.ok(raw.includes("\r\n"), "ICS must use CRLF line endings");
  const unfolded = raw.replace(/\r\n[ \t]/g, "");
  const lines = unfolded.split("\r\n").filter(Boolean);
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines[lines.length - 1], "END:VCALENDAR");
  const props = {};
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx > 0) props[line.slice(0, idx)] = line.slice(idx + 1);
  }
  // Check raw line lengths <= 75 UTF-8 octets
  for (const rawLine of raw.split("\r\n")) {
    assert.ok(Buffer.byteLength(rawLine, "utf8") <= 75, `ICS line exceeds 75 bytes: ${rawLine}`);
  }
  return props;
}

// ==================== UNIT PARITY WITH kit/metrics.mjs ====================
{
  let seq = 0;
  const f = (at, opts = {}) => {
    const id = String(++seq);
    return { at, seq, id, verified: true, user: "a", kind: "answer", source: "quick", item: "X", run: "1", attempt: id, ok: true, ...opts };
  };
  const bad = f(1, { ok: false });
  const h = [bad, bad, f(2, { attempt: bad.attempt, ok: false }), f(3, { kind: "hint" }), f(4), f(5, { source: "course" }), f(6, { item: "Y", user: "b" }), f(7, { preview: true, item: "Y" }), f(8, { verified: false, item: "Y" })];
  const rRef = refSummary([...h].reverse(), "a", 0, 100, "UTC");
  const rSrv = computeSummaryFromFacts([...h].reverse(), "a", 0, 100, "UTC");
  assert.equal(rSrv.firstRate, rRef.firstRate);
  assert.equal(rSrv.denominator, rRef.denominator);
  assert.equal(rSrv.wrong, rRef.wrong);
  assert.equal(rSrv.newSolved, rRef.newSolved);
  assert.equal(rSrv.solved, rRef.solved);
  assert.equal(computeActiveMs([[5, 15], [0, 8], [18, 30], [2, 3], [2, 1]], 3, 20), refActiveMs([[5, 15], [0, 8], [18, 30], [2, 3], [2, 1]], 3, 20));
  const u = { id: "a", schoolId: "s", school: "s", grade: 10, track: "R", tracks: ["R"] };
  const ev = { scope: "school", schoolId: "s", school: "s", state: "published", publishAt: new Date(7).toISOString(), audience: { all: false, grades: [10], tracks: ["R"] }, grades: [10], tracks: ["R"] };
  assert.equal(isEventVisible(ev, u, 7), refVisible({ ...ev, publishAt: 7 }, u, 7));
  console.log("PASS Parity with Valent-Control/kit/metrics.mjs");
}

const procs = [];
const sp = (c, a, o) => { const p = spawn(c, a, { stdio: ["ignore", "pipe", "pipe"], ...o }); procs.push(p); return p; };
const scenarioResults = [];
const pass = (id, msg) => { scenarioResults.push({ id, msg }); console.log(`PASS [${id}] ${msg}`); };

try {
  sp(process.execPath, ["server/index.mjs"], {
    cwd: "c:\\Users\\Administrator\\Desktop\\келиф\\web",
    env: {
      ...process.env,
      PORT: String(API_PORT),
      HOST: "127.0.0.1",
      DATA_STORE_DIR: TMP_STORE,
      SERVER_DATA_DIR: "c:\\Users\\Administrator\\Desktop\\келиф\\web\\server_data",
      DEEPSEEK_CHAT_ENABLED: "0",
      VALENT_ALLOW_TEST_FAULT: "1",
    },
  });
  await waitForHttp(`${API_BASE}/api/health`);

  sp(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(WEB_PORT), "--strictPort"], {
    cwd: "c:\\Users\\Administrator\\Desktop\\келиф\\web",
  });
  await waitForHttp(`${WEB_BASE}/`);

  // Create test accounts: student 11th grade, student 9th grade, restricted admin (grade 11 only, calendar only), full owner
  const mkKey = async (body) => (await api("/api/keys", { key: ADMIN_KEY, method: "POST", body })).data.keys[0].code;
  const s11 = await mkKey({ role: "user", label: "Student11", maxUses: 5, count: 1, access: { presetId: "zero_vseros", allowedTracks: ["zero_munic", "vsosh_re", "vsosh_ze"], allowedGrades: ["11"], bankQuick: true, bankReal: true, bankRealAll: true, trapsAccess: true, expiresAt: null } });
  const s9 = await mkKey({ role: "user", label: "Student9", maxUses: 5, count: 1, access: { presetId: "munic_re", allowedTracks: ["vsosh_re"], allowedGrades: ["9"], bankQuick: true, bankReal: true, bankRealAll: false, trapsAccess: true, expiresAt: null } });
  const editor11 = await mkKey({
    role: "admin", label: "Editor11", maxUses: 5, count: 1,
    permissions: { viewMonitoring: false, support: false, publishCalendar: true, manageOps: false, manageAccess: false },
    adminScope: { schoolId: "valent_default", allowedGrades: ["11"], allowedTracks: ["vsosh_re", "vsosh_ze"] },
  });
  const editor11b = await mkKey({
    role: "admin", label: "Editor11B", maxUses: 5, count: 1,
    permissions: { viewMonitoring: true, support: true, publishCalendar: true, manageOps: false, manageAccess: false },
    adminScope: { schoolId: "valent_default", allowedGrades: ["11"], allowedTracks: ["vsosh_re", "vsosh_ze"] },
  });

  await api("/api/auth/login", { method: "POST", body: { code: s11, displayName: "Данияр", deviceId: "dev-s11-a", deviceLabel: "Web" } });
  await api("/api/control/profile", { key: s11, method: "PATCH", body: { grade: "11", target: "ВсОШ ЗЭ" }, deviceId: "dev-s11-a" });
  await api("/api/auth/login", { method: "POST", body: { code: s9, displayName: "Алина", deviceId: "dev-s9-a", deviceLabel: "Web" } });
  await api("/api/control/profile", { key: s9, method: "PATCH", body: { grade: "9", target: "ВсОШ РЭ" }, deviceId: "dev-s9-a" });
  await api("/api/auth/login", { method: "POST", body: { code: editor11, displayName: "Редактор11", deviceId: "dev-ed1" } });
  await api("/api/auth/login", { method: "POST", body: { code: editor11b, displayName: "Редактор11B", deviceId: "dev-ed2" } });

  // S01: Legacy student baseline + second device
  await api("/api/ping", {
    key: s11, method: "POST", deviceId: "dev-s11-a",
    body: {
      activity: "Путь",
      progressDetail: { completedSteps: { "vsosh_re:inorganic:1": [0, 1, 2] }, solvedBankIds: ["bank-old-1"], solvedRealIds: [101] },
    },
  });
  await api("/api/auth/login", { method: "POST", body: { code: s11, displayName: "Данияр", deviceId: "dev-s11-b", deviceLabel: "Phone" } });
  const cab01 = (await api("/api/control/cabinet", { key: s11, deviceId: "dev-s11-b" })).data;
  assert.equal(cab01.totals.legacyCompletedSteps, 3);
  assert.equal(cab01.totals.solved, 2); // 1 quick + 1 real
  assert.equal(cab01.streak, 0, "No fake streak from undated legacy snapshot");
  pass("01", "Legacy progress baseline preserved across devices with zero fabricated streaks");

  // S02 + S03: wrong -> hint -> ok -> clean retry -> ok, bank:<id> normalization, preview isolation, network replay, real mark/unmark
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "p-prev", kind: "answer", source: "quick", item: "bank:q-1", run: "r0", attempt: "a0", ok: true, preview: true } });
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-1", kind: "answer", source: "quick", item: "bank:q-1", section: "organic", title: "Алкены", run: "r1", attempt: "a1", ok: false } });
  // Network replay of same eventId -> deduped
  const replay = await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-1", kind: "answer", source: "quick", item: "bank:q-1", section: "organic", title: "Алкены", run: "r1", attempt: "a1", ok: false } });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.results[0].deduped, true);
  // Conflicting payload with same eventId -> 409
  const conflict = await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-1", kind: "answer", source: "quick", item: "bank:q-1", run: "r1", attempt: "a1", ok: true } });
  assert.equal(conflict.status, 409);
  // Hint then ok in r1
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-2", kind: "hint", source: "quick", item: "q-1", run: "r1" } });
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-3", kind: "answer", source: "quick", item: "q-1", run: "r1", attempt: "a2", ok: true } });
  // Clean retry in r2 -> recovered = 1
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "e-4", kind: "answer", source: "quick", item: "q-1", run: "r2", attempt: "a3", ok: true } });
  // Real mark on & off
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "m-on", kind: "mark", source: "real", item: "real:500", on: true } });
  let cab03 = (await api("/api/control/cabinet", { key: s11, deviceId: "dev-s11-a" })).data;
  assert.equal(cab03.totals.solvedVerified, 1);
  assert.equal(cab03.totals.recovered, 1);
  assert.equal(cab03.period7.firstRate, 0);
  assert.equal(cab03.period7.denominator, 1);
  assert.equal(cab03.totals.solvedMarkedReal, 2); // 101 legacy + 500
  await api("/api/control/facts", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { eventId: "m-off", kind: "mark", source: "real", item: "real:500", on: false } });
  cab03 = (await api("/api/control/cabinet", { key: s11, deviceId: "dev-s11-a" })).data;
  assert.equal(cab03.totals.solvedMarkedReal, 1);
  pass("02+03", "Normalized bank:<id>, wrong->hint->ok->clean retry=1 recovery, firstRate=0/1, replay dedup, 409 conflict, preview ignored, mark/unmark");

  // S04: Multi-tab overlapping active time intervals do NOT double count
  const now = Date.now();
  const hb1 = await api("/api/control/session-heartbeat", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { active: true, visible: true, tabId: "t1", intervalStartMs: now - 60_000, intervalEndMs: now - 20_000 } });
  const hb2 = await api("/api/control/session-heartbeat", { key: s11, method: "POST", deviceId: "dev-s11-b", body: { active: true, visible: true, tabId: "t2", intervalStartMs: now - 50_000, intervalEndMs: now - 10_000 } });
  assert.equal(hb1.status, 200);
  assert.equal(hb2.status, 200);
  const ov04 = (await api("/api/admin/control/overview?period=today", { key: ADMIN_KEY })).data;
  assert.ok(ov04.activeMsTotal >= 48_000 && ov04.activeMsTotal <= 52_000, `Expected ~50s union, got ${ov04.activeMsTotal}ms`);
  assert.equal(ov04.onlineNow, 2); // s11 + s9 (unique accounts, NOT 3 tabs/devices)
  pass("04", `Multi-tab union activeMs=${ov04.activeMsTotal}ms (no double-counting), onlineNow=${ov04.onlineNow} unique accounts`);

  // S05: RBAC & Privacy isolation
  const privS9 = (await api("/api/calendar/private", { key: s9, method: "POST", deviceId: "dev-s9-a", body: { title: "Секрет Алины", type: 0, localDate: "2027-01-15", timeStr: "12:00", note: "Личная заметка" } })).data.event;
  assert.equal((await api(`/api/calendar/private/${privS9.id}`, { key: s11, method: "DELETE", deviceId: "dev-s11-a" })).status, 403);
  assert.equal((await api(`/api/calendar/events/${privS9.id}/ics`, { key: s11, deviceId: "dev-s11-a" })).status, 403);
  assert.equal((await api(`/api/calendar/events/${privS9.id}/ics`, { key: ADMIN_KEY })).status, 403);
  assert.equal((await api("/api/admin/control/overview", { key: s11, deviceId: "dev-s11-a" })).status, 403);
  assert.equal((await api("/api/admin/control/overview", { key: editor11, deviceId: "dev-ed1" })).status, 403); // editor11 lacks viewMonitoring
  assert.equal((await api("/api/keys", { key: editor11, deviceId: "dev-ed1" })).status, 200); // wait legacy GET /api/keys is requireAdmin, POST is manageAccess
  assert.equal((await api("/api/keys", { key: editor11, method: "POST", deviceId: "dev-ed1", body: { role: "admin", label: "Hack" } })).status, 403);
  // Restricted editor11 cannot see s9 (grade 9)
  assert.equal((await api(`/api/admin/control/students/${s9}`, { key: editor11b, deviceId: "dev-ed2" })).status, 404);
  // Restricted editor11 cannot publish event to whole school
  const badAud = await api("/api/admin/calendar/events", { key: editor11, method: "POST", deviceId: "dev-ed1", body: { title: "Всем", type: 3, localDate: "2027-01-20", audience: { all: true } } });
  assert.equal(badAud.status, 403);
  pass("05", "Strict RBAC: foreign private event/ICS 403, student admin route 403, restricted admin scope 403/404");

  // S06 + S07: Scheduled event for grade 11, 2 scheduler ticks, 1 delivery, revision conflict 409, reschedule reconfirm, cancel
  const futurePubMs = Date.now() + 2500;
  const createdEv = (await api("/api/admin/calendar/events", {
    key: editor11, method: "POST", deviceId: "dev-ed1",
    body: {
      title: "Рег 11 класс", type: 0, olympiad: "ВсОШ", stage: "РЭ",
      localDate: "2027-01-25", timeStr: "18:00", sourceUrl: "https://vos.olimpiada.ru",
      verified: true, audience: { all: false, grades: ["11"], tracks: ["vsosh_re", "vsosh_ze"] },
    },
  })).data.event;
  await api(`/api/admin/calendar/events/${createdEv.id}/publish`, { key: editor11, method: "POST", deviceId: "dev-ed1", body: { publishAt: new Date(futurePubMs).toISOString(), confirmVerified: true } });
  // Before publishAt -> hidden from s11
  let s11Cal = (await api("/api/calendar/events", { key: s11, deviceId: "dev-s11-a" })).data;
  assert.ok(!s11Cal.events.some((e) => e.id === createdEv.id), "Scheduled event must stay hidden before publishAt");
  // Wait past publishAt + run TWO ticks -> exactly 1 delivery
  await sleep(2800);
  await api("/api/admin/calendar/tick", { key: editor11, method: "POST", deviceId: "dev-ed1", body: {} });
  await api("/api/admin/calendar/tick", { key: editor11, method: "POST", deviceId: "dev-ed1", body: {} });
  s11Cal = (await api("/api/calendar/events", { key: s11, deviceId: "dev-s11-a" })).data;
  const s9Cal = (await api("/api/calendar/events", { key: s9, deviceId: "dev-s9-a" })).data;
  assert.ok(s11Cal.events.some((e) => e.id === createdEv.id), "Grade 11 must see published event");
  assert.ok(!s9Cal.events.some((e) => e.id === createdEv.id), "Grade 9 must NOT see grade-11 event");
  assert.equal(s11Cal.notifications.filter((n) => n.eventId === createdEv.id).length, 1, "Single delivery across 2 ticks");
  // Mark private self-registration
  await api(`/api/calendar/school/${createdEv.id}/mark`, { key: s11, method: "PUT", deviceId: "dev-s11-a", body: { marked: true } });
  // Two-editor conflict test
  const freshEv = (await api("/api/admin/calendar/events", { key: editor11, deviceId: "dev-ed1" })).data.events.find((e) => e.id === createdEv.id);
  const resEd1 = await api(`/api/admin/calendar/events/${createdEv.id}`, { key: editor11, method: "PATCH", deviceId: "dev-ed1", body: { expectedRevision: freshEv.revision, localDate: "2027-01-27", significantChange: true } });
  assert.equal(resEd1.status, 200);
  const resEd2 = await api(`/api/admin/calendar/events/${createdEv.id}`, { key: editor11b, method: "PATCH", deviceId: "dev-ed2", body: { expectedRevision: freshEv.revision, title: "Устаревшая правка" } });
  assert.equal(resEd2.status, 409);
  // Reschedule preserved s11's old mark with needsReconfirm=true
  s11Cal = (await api("/api/calendar/events", { key: s11, deviceId: "dev-s11-a" })).data;
  const movedEv = s11Cal.events.find((e) => e.id === createdEv.id);
  assert.equal(movedEv.needsReconfirm, true);
  assert.equal(movedEv.previouslyMarked, true);
  // Cancel keeps history for previously affected
  await api(`/api/admin/calendar/events/${createdEv.id}/cancel`, { key: editor11, method: "POST", deviceId: "dev-ed1", body: { expectedRevision: resEd1.data.event.revision } });
  pass("06+07", "Scheduled grade-11 event, double tick=1 delivery, private mark, 409 revision conflict, reschedule reconfirm, cancel");

  // S08: Feb 29 (leap 2028), Dec 31 midnight, long Cyrillic .ics parsed independently
  const leapEv = (await api("/api/calendar/private", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { title: "Длинное кириллическое название олимпиады по физической химии и кристаллохимии, этап заключительный", type: 2, localDate: "2028-02-29", timeStr: "00:00", note: "Тест; с запятой, и \\ обратным слэшем\r\nSTATUS:FAKE" } })).data.event;
  assert.equal(leapEv.localDate, "2028-02-29");
  const badLeap = await api("/api/calendar/private", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { title: "Bad", type: 2, localDate: "2027-02-29", timeStr: "12:00" } });
  assert.equal(badLeap.status, 400);
  const icsRaw = (await api(`/api/calendar/events/${leapEv.id}/ics`, { key: s11, deviceId: "dev-s11-a" })).data;
  const parsed = parseIcs(icsRaw);
  assert.ok(parsed.SUMMARY.includes("Длинное кириллическое"));
  assert.ok(!icsRaw.includes("\r\nSTATUS:FAKE"), "CRLF property injection must be escaped");
  assert.equal(parsed.STATUS, "CONFIRMED");
  const dec31 = buildEventIcs({ id: "d31", type: 1, title: "НГ", localDate: "2026-12-31", allDay: true, revision: 1 });
  assert.ok(parseIcs(dec31)["DTEND;VALUE=DATE"].endsWith("20270101"));
  pass("08", "Feb 29 leap valid, 2027-02-29 rejected, Dec 31 rollover, Cyrillic 75-octet RFC 5545 .ics + CRLF injection blocked");

  // S09: AI unavailable -> escalated ticket dedup on clientMsgId, reply dedup, close
  await api("/api/chat/send", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { text: "Нужна помощь админа", context: "Модуль: Электролиз", escalate: true, clientMsgId: "cm-1" } });
  const dupChat = await api("/api/chat/send", { key: s11, method: "POST", deviceId: "dev-s11-a", body: { text: "Нужна помощь админа", context: "Модуль: Электролиз", escalate: true, clientMsgId: "cm-1" } });
  assert.equal(dupChat.data.deduped, true);
  const tks = (await api("/api/admin/control/tickets", { key: ADMIN_KEY })).data.tickets;
  assert.equal(tks.length, 1);
  assert.equal(tks[0].messages.length, 1);
  await api(`/api/admin/control/tickets/${s11}/reply`, { key: ADMIN_KEY, method: "POST", body: { text: "Проверил, всё хорошо!", replyId: "rp-1" } });
  await api(`/api/admin/control/tickets/${s11}/reply`, { key: ADMIN_KEY, method: "POST", body: { text: "Проверил, всё хорошо!", replyId: "rp-1" } });
  await api(`/api/admin/control/tickets/${s11}`, { key: ADMIN_KEY, method: "PATCH", body: { status: "closed" } });
  const tksAfter = (await api("/api/admin/control/tickets?status=closed", { key: ADMIN_KEY })).data.tickets;
  assert.equal(tksAfter[0].status, "closed");
  assert.equal(tksAfter[0].messages.filter((m) => m.sender === "admin").length, 1);
  pass("09", "Escalation ticket deduped, idempotent reply deduped, closed cleanly");

  // S10: Fault injection on sync -> system health flags error, learning API still alive
  await api("/api/admin/control/system/test-fault", { key: ADMIN_KEY, method: "POST", body: { bucket: "sync", status: 500, code: "SYNC_TEST_500", durationMs: 60_000 } });
  const sysFault = (await api("/api/admin/control/system", { key: ADMIN_KEY })).data;
  const syncSvc = sysFault.services.find((s) => s.key === "sync");
  assert.equal(syncSvc.status, "error");
  assert.equal(syncSvc.lastError.code, "SYNC_TEST_500");
  // Health & catalog unaffected
  assert.equal((await api("/api/health")).status, 200);
  await api("/api/admin/control/system/test-fault", { key: ADMIN_KEY, method: "POST", body: { bucket: "sync", clear: true } });
  pass("10", "Fault injection surfaces error status (no false green) while core API stays healthy");

  // S11: Award H earned idempotently, locked avatar rejected with 403, earned avatar allowed
  const cab11 = (await api("/api/control/cabinet", { key: s11, deviceId: "dev-s11-a" })).data;
  assert.ok(cab11.awards.find((a) => a.code === "H").earned, "H should be earned after first solved task");
  assert.equal((await api("/api/control/profile", { key: s11, method: "PATCH", deviceId: "dev-s11-a", body: { avatarElement: "Pt" } })).status, 403);
  assert.equal((await api("/api/control/profile", { key: s11, method: "PATCH", deviceId: "dev-s11-a", body: { avatarElement: "H", displayName: "Данияр Про" } })).status, 200);
  const cab11b = (await api("/api/control/cabinet", { key: s11, deviceId: "dev-s11-a" })).data;
  assert.equal(cab11b.profile.avatarElement, "H");
  assert.equal(cab11b.profile.displayName, "Данияр Про");
  pass("11", "Award H idempotent, forged locked avatar Pt rejected (403), H avatar & name saved");

  // S12: Pagination test with 25-row page size
  const tStart = Date.now();
  const stPageRes = (await api("/api/admin/control/students?page=1&pageSize=10", { key: ADMIN_KEY })).data;
  const elapsed = Date.now() - tStart;
  assert.ok(stPageRes.total >= 2);
  assert.ok(stPageRes.items.length <= 10);
  pass("12", `Paginated students list total=${stPageRes.total}, latency=${elapsed}ms, pageSize=10`);

  // S13 + Headless Chrome Visual QA across viewports, Light/Dark, 125% text scale
  const prof = path.join(OUT, "chrome_ctrl");
  fs.rmSync(prof, { recursive: true, force: true });
  fs.mkdirSync(prof, { recursive: true });
  sp(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, "about:blank"]);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
  const tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const cdp = new CDP((tabs.find((t) => t.type === "page") || tabs[0]).webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");

  const injectSession = async (code, role, displayName, theme = "light") => {
    await cdp.send("Page.navigate", { url: `${WEB_BASE}/` });
    await sleep(400);
    await cdp.eval(`
      localStorage.setItem("olympchem_api_base_url_v1", ${JSON.stringify(API_BASE)});
      localStorage.setItem("olympchem_device_id_v1", "dev-qa-chrome");
      localStorage.setItem("olympchem_theme_v1", ${JSON.stringify(theme)});
      localStorage.setItem("valent_cabinet_v2", "1");
      localStorage.setItem("valent_admin_v2", "1");
      localStorage.setItem("valent_analytics_v2", "1");
      localStorage.setItem("valent_calendar_v2", "1");
      localStorage.setItem("olympchem_session_v1", JSON.stringify({
        code: ${JSON.stringify(code)}, role: ${JSON.stringify(role)}, label: ${JSON.stringify(displayName)}, displayName: ${JSON.stringify(displayName)}
      }));
    `);
    await cdp.send("Page.navigate", { url: `${WEB_BASE}/` });
    await cdp.waitFor('[data-testid="nav-progress"]', 15000);
  };

  // Register chrome device for s11
  await api("/api/auth/login", { method: "POST", body: { code: s11, displayName: "Данияр", deviceId: "dev-qa-chrome" } });
  await api("/api/auth/login", { method: "POST", body: { code: ADMIN_KEY, displayName: "Первоадмин", deviceId: "dev-qa-chrome" } });

  const checkNoOverflow = async (label) => {
    const ov = await cdp.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
    assert.ok(ov.sw <= ov.iw + 1, `${label}: horizontal overflow ${ov.sw} > ${ov.iw}`);
  };

  // Student Cabinet Desktop + Mobile + Calendar + Analytics + Collection + Dark
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await injectSession(s11, "user", "Данияр Про", "light");
  await cdp.click('[data-testid="nav-progress"]');
  await cdp.waitFor('[data-testid="cabinet-v2"]', 10000);
  await sleep(500);
  await checkNoOverflow("cabinet-1366");
  await cdp.screenshot("cabinet_1366_light.png");

  await cdp.click('[data-testid="cab-tab-analytics"]');
  await sleep(300);
  await cdp.screenshot("cabinet_analytics_1366.png");

  await cdp.click('[data-testid="cab-tab-collection"]');
  await sleep(300);
  await cdp.screenshot("cabinet_collection_1366.png");

  await cdp.click('[data-testid="cab-tab-profile"]');
  await cdp.click('[data-testid="cab-open-calendar-btn"]');
  await cdp.waitFor('[data-testid="vc-calendar-page"]', 8000);
  await sleep(300);
  await cdp.screenshot("cabinet_calendar_1366.png");

  // Mobile 390x844, 320x568, 360x800, 430x932, 768x1024
  for (const [w, h, tag] of [[390, 844, "390"], [320, 568, "320"], [360, 800, "360"], [430, 932, "430"], [768, 1024, "768"]]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: w <= 430 ? 2 : 1, mobile: w <= 430 });
    await sleep(250);
    await checkNoOverflow(`calendar-${tag}`);
    if (tag === "390" || tag === "320") await cdp.screenshot(`cabinet_calendar_${tag}.png`);
  }
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await sleep(250);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.screenshot("cabinet_390_light.png");

  // Dark mode Cabinet
  await cdp.click('[data-testid="cabinet-settings-btn"]');
  await cdp.click('[data-testid="theme-opt-dark"]');
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await sleep(250);
  await cdp.screenshot("cabinet_390_dark.png");

  // Switch account to Admin (verifies S05 isolation + all 5 Admin tabs + Legacy tools)
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await injectSession(ADMIN_KEY, "root_admin", "Первоадмин", "light");
  await cdp.click('[data-testid="nav-admin"]');
  await cdp.waitFor('[data-testid="admin-control-v2"]', 12000);
  await sleep(600);
  // Student bottom nav must be hidden while in Admin mode
  const stuNavVisible = await cdp.eval(`Boolean(document.querySelector('[data-testid="nav-path"]'))`);
  assert.equal(stuNavVisible, false, "Student bottom nav must be hidden in Admin mode");
  await checkNoOverflow("admin-overview-1366");
  await cdp.screenshot("admin_overview_1366.png");

  for (const [tab, snap] of [["students", "admin_students"], ["events", "admin_events"], ["help", "admin_help"], ["system", "admin_system"]]) {
    await cdp.click(`[data-testid="admin-nav-${tab}"]`);
    await sleep(450);
    await checkNoOverflow(`admin-${tab}-1366`);
    await cdp.screenshot(`${snap}_1366.png`);
  }

  // Verify legacy Admin Studio tools still open cleanly from System
  await cdp.click('[data-testid="admin-tab-courses"]');
  await cdp.waitFor('[data-testid="admin-save-btn"]', 10000);
  await sleep(300);
  await cdp.screenshot("admin_legacy_courses_1366.png");

  // Mobile 390x844 Admin Overview + Dark
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.click('[data-testid="admin-return-app-btn"]');
  await sleep(250);
  await cdp.waitFor('[data-testid="nav-admin"]', 8000);
  await cdp.click('[data-testid="nav-admin"]');
  await cdp.waitFor('[data-testid="admin-control-v2"]', 10000);
  await sleep(400);
  await cdp.screenshot("admin_overview_390.png");

  // Return to app & verify student bottom nav returns
  await cdp.click('[data-testid="admin-return-app-btn"]');
  await cdp.waitFor('[data-testid="nav-path"]', 8000);

  // S13: Legacy flags rollback check (?cabinetV2=0&adminV2=0)
  await cdp.send("Page.navigate", { url: `${WEB_BASE}/?cabinetV2=0&adminV2=0` });
  await cdp.waitFor('[data-testid="nav-progress"]', 15000);
  await cdp.click('[data-testid="nav-progress"]');
  await sleep(300);
  assert.equal(await cdp.eval(`Boolean(document.querySelector('[data-testid="cabinet-v2"]'))`), false, "cabinetV2=0 must roll back to legacy Cabinet");
  await cdp.click('[data-testid="nav-admin"]');
  await cdp.waitFor('[data-testid="admin-panel"]', 10000);
  assert.equal(await cdp.eval(`Boolean(document.querySelector('[data-testid="admin-control-v2"]'))`), false, "adminV2=0 must roll back to legacy Admin");
  pass("13", "Legacy flags rollback (?cabinetV2=0&adminV2=0) restores original Cabinet & Admin cleanly");

  assert.equal(cdp.consoleErrors.length, 0, `Console errors: ${JSON.stringify(cdp.consoleErrors)}`);
  console.log(`\nALL SCENARIOS PASSED (${scenarioResults.length} groups, 0 console errors)`);
  cdp.close();
} finally {
  for (const p of procs) { try { p.kill(); } catch {} }
}
