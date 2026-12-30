import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { plan as refPlan } from "../../Valent-Calendar/plan.mjs";
import { createControlStore } from "../server/controlStore.mjs";
import { checkGoogleSheetsChemistry, validateCalendarPackage } from "../server/calendarImport.mjs";
import { buildEventIcs } from "../server/ics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(WEB_DIR, "..");
const PKG_PATH = path.join(WEB_DIR, "server", "data", "olymp_calendar_2627.json");
const REF_PKG_PATH = path.join(ROOT_DIR, "Valent-Calendar", "calendar.json");
const OUT = "C:\\Users\\Administrator\\.gemini\\antigravity\\brain\\e4338cea-d15e-4cdb-87e8-5c3a85c680dd\\scratch\\valent_calendar_qa";
const TMP_STORE_UNIT = path.join(OUT, "tmp_unit");
const TMP_STORE_HTTP = path.join(OUT, "tmp_http");
const API_PORT = 3219;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const ADMIN_KEY = fs
  .readFileSync(path.join(WEB_DIR, "src", "api.ts"), "utf8")
  .match(/export const ROOT_ADMIN_KEY\s*=\s*"([^"]+)"/)[1];

fs.rmSync(TMP_STORE_UNIT, { recursive: true, force: true });
fs.rmSync(TMP_STORE_HTTP, { recursive: true, force: true });
fs.mkdirSync(TMP_STORE_UNIT, { recursive: true });
fs.mkdirSync(TMP_STORE_HTTP, { recursive: true });

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
const refPkg = JSON.parse(fs.readFileSync(REF_PKG_PATH, "utf8"));
assert.deepEqual(pkg, refPkg, "Server copy olymp_calendar_2627.json must match Valent-Calendar/calendar.json");

const passed = [];
const pass = (id, msg) => {
  passed.push({ id, msg });
  console.log(`PASS [${id}] ${msg}`);
};

// ==================== 1. PARITY WITH Valent-Calendar/plan.mjs ====================
{
  const v = validateCalendarPackage(pkg);
  assert.equal(v.ok, true, `Validation failed: ${JSON.stringify(v.errors)}`);
  assert.equal(pkg.olympiads.length, 20);
  assert.equal(pkg.events.length, 68);

  const refFirst = refPlan(new Map(), "2026-12-29");
  const refCounts = { archive: 0, verified: 0, listed: 0, tentative: 0 };
  for (const r of refFirst) refCounts[r.mode]++;
  assert.deepEqual(refCounts, { archive: 36, verified: 26, listed: 5, tentative: 1 });

  const store = createControlStore(TMP_STORE_UNIT);
  const dry = store.previewCalendarImport(pkg, { todayStr: "2026-12-29" });
  assert.equal(dry.ok, true);
  assert.equal(dry.summary.total, 68);
  assert.equal(dry.summary.insert, 68);
  assert.equal(dry.summary.archive, 36);
  assert.equal(dry.summary.verified, 26);
  assert.equal(dry.summary.listed, 5);
  assert.equal(dry.summary.tentative, 1);
  // Dry-run must write ZERO events
  const adminAfterDry = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []);
  assert.equal(adminAfterDry.length, 0, "Dry-run must not persist events");
  pass("01", "Parity with plan.mjs (20 olympiads / 68 events: 36 archive, 26 verified, 5 listed, 1 tentative) & zero writes on dry-run");
}

// ==================== 2. APPLY, IDEMPOTENCY, LEGACY LINK, PRIVATE UNTOUCHED ====================
{
  const store = createControlStore(TMP_STORE_UNIT);
  // Pre-seed a private student event & a legacy school event without externalId
  const priv = store.createPrivateEvent("STU-A", {
    title: "Моя личная тренировка",
    type: 3,
    localDate: "2027-01-20",
    timeStr: "19:00",
    note: "Повторить ОВР",
  });
  assert.equal(priv.ok, true);

  // Seed legacy school event matching КФУ final (or МОШ theory)
  const legacyRes = store.createSchoolEvent(
    { code: ADMIN_KEY, role: "root_admin", label: "Root" },
    {
      title: "МОШ · Теоретический тур",
      olympiad: "МОШ",
      stage: "Теоретический тур",
      type: 2,
      localDate: "2027-02-14",
      allDay: true,
      note: "Старая карточка без externalId",
      sourceUrl: "https://moschem.olimpiada.ru/",
      audience: { all: true },
      verified: true,
    },
    []
  );
  assert.equal(legacyRes.ok, true);
  const legacyId = legacyRes.event.id;
  // Publish legacy event so it represents an existing live calendar entry
  store.publishSchoolEvent({ code: ADMIN_KEY, role: "root_admin", label: "Root" }, legacyId, { confirmVerified: true }, []);

  const first = store.applyCalendarImport(pkg, {
    actor: { code: ADMIN_KEY, role: "root_admin", label: "Test" },
    todayStr: "2026-12-29",
  });
  assert.equal(first.ok, true);
  assert.ok(first.batchId);
  assert.equal(first.summary.link, 1, `Expected 1 legacy link, got ${first.summary.link}`);
  assert.equal(first.summary.insert, 67, `Expected 67 inserts, got ${first.summary.insert}`);
  assert.equal(first.summary.conflict, 0);

  const afterFirst = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []);
  assert.equal(afterFirst.length, 68, "No duplicate created for linked legacy event");
  const linkedEv = afterFirst.find((e) => e.id === legacyId);
  assert.ok(linkedEv, "Legacy event ID preserved after link");

  // Re-run import -> ALL 68 must skip, 0 revision bumps
  const revSnapshot = new Map(afterFirst.map((e) => [e.id, e.revision]));
  const second = store.applyCalendarImport(pkg, {
    actor: { code: ADMIN_KEY, role: "root_admin", label: "Test" },
    todayStr: "2026-12-29",
  });
  assert.equal(second.ok, true);
  assert.equal(second.summary.skip, 68, "Second run must skip all 68 events");
  assert.equal(second.summary.insert, 0);
  assert.equal(second.summary.update, 0);
  assert.equal(second.summary.link, 0);
  const afterSecond = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []);
  for (const ev of afterSecond) {
    assert.equal(ev.revision, revSnapshot.get(ev.id), `Revision bumped on skip for ${ev.id}`);
  }

  // Verify private event untouched
  const stuACal = store.getEventsForUser({ code: "STU-A", access: { allowedTracks: ["vsosh_re"], allowedGrades: ["8"] } });
  assert.ok(stuACal.events.some((e) => e.id === priv.event.id && e.title === "Моя личная тренировка"));
  // Verify NO bulk notifications sent by import
  assert.equal(stuACal.notifications.length, 0, "Import must not trigger bulk notifications");
  pass("02", "Legacy link without duplicate, private event untouched, 2nd apply=68 skip (0 rev bumps, 0 bulk notifications)");
}

// ==================== 3. MANUAL EDIT CONFLICT, RESCHEDULE RECONFIRM & ROLLBACK ====================
{
  const tmpConflict = path.join(OUT, "tmp_conflict");
  fs.rmSync(tmpConflict, { recursive: true, force: true });
  fs.mkdirSync(tmpConflict, { recursive: true });
  const store = createControlStore(tmpConflict);

  const b1 = store.applyCalendarImport(pkg, {
    actor: { code: ADMIN_KEY, role: "root_admin", label: "Seed" },
    todayStr: "2026-12-29",
  });
  assert.equal(b1.ok, true);

  // Student marks КФУ final & ОХО final
  store.setSchoolEventMark({ code: "STU-8" }, "sch-chem-2627-kfu-final", { marked: true });
  store.setSchoolEventMark({ code: "STU-8" }, "sch-chem-2627-oho-final", { marked: true });
  store.setSchoolEventMark({ code: "STU-11" }, "sch-chem-2627-kfu-final", { marked: false });

  // Manual admin edit on КФУ final (title + note)
  const kfuBefore = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []).find((e) => e.id === "sch-chem-2627-kfu-final");
  const editRes = store.updateSchoolEvent(
    { code: ADMIN_KEY, role: "root_admin", label: "Editor" },
    kfuBefore.id,
    { expectedRevision: kfuBefore.revision, note: "Ручная заметка редактора" },
    []
  );
  assert.equal(editRes.ok, true);

  // Prepare modified package:
  // (a) Change КФУ final note -> MUST create conflict, NOT overwrite manual edit
  // (b) Reschedule ОХО final from 2027-02-07 to 2027-02-08 -> MUST update in place + needsReconfirm for STU-8
  const modPkg = structuredClone(pkg);
  modPkg.asOf = "2026-12-30";
  const modKfu = modPkg.events.find((e) => e.id === "chem-2627-kfu-final");
  modKfu.note = "Обновление от организатора КФУ (новое примечание)";
  const modOxo = modPkg.events.find((e) => e.id === "chem-2627-oho-final");
  modOxo.startDate = "2027-02-08";
  modOxo.endDateInclusive = "2027-02-08";
  modOxo.actionDate = "2027-02-08";

  const b2 = store.applyCalendarImport(modPkg, {
    actor: { code: ADMIN_KEY, role: "root_admin", label: "Updater" },
    todayStr: "2026-12-29",
  });
  assert.equal(b2.ok, true);
  assert.equal(b2.summary.conflict, 1);
  assert.equal(b2.summary.update, 1);

  const meta = store.getAdminCalendarMeta();
  assert.equal(meta.conflicts.filter((c) => c.status === "open").length, 1);

  const kfuAfterConflict = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []).find((e) => e.id === "sch-chem-2627-kfu-final");
  assert.equal(kfuAfterConflict.note, "Ручная заметка редактора", "Manual edit must be preserved on conflict");

  // Resolve conflict with keep_manual -> stays manual
  const resKeep = store.resolveCalendarConflict({ code: ADMIN_KEY, role: "root_admin", label: "Editor" }, "sch-chem-2627-kfu-final", "keep_manual");
  assert.equal(resKeep.ok, true);
  assert.equal(store.getAdminCalendarMeta().conflicts.filter((c) => c.status === "open").length, 0);

  // Check ОХО reschedule preserved STU-8's mark with needsReconfirm=true & NO notifications spam
  const stu8 = store.getEventsForUser({ code: "STU-8" });
  const oxo8 = stu8.events.find((e) => e.id === "sch-chem-2627-oho-final");
  assert.equal(oxo8.localDate, "2027-02-08");
  assert.equal(oxo8.needsReconfirm, true);
  assert.equal(oxo8.previouslyMarked, true);
  assert.equal(stu8.notifications.length, 0);

  // Verify mark isolation: STU-11 does not see STU-8's mark
  const stu11 = store.getEventsForUser({ code: "STU-11" });
  const oxo11 = stu11.events.find((e) => e.id === "sch-chem-2627-oho-final");
  assert.equal(Boolean(oxo11.previouslyMarked), false);

  // Test accept_incoming conflict resolution path
  const modPkg2 = structuredClone(modPkg);
  modPkg2.asOf = "2026-12-31";
  modPkg2.events.find((e) => e.id === "chem-2627-kfu-final").note = "Вторая версия организатора";
  const b3 = store.applyCalendarImport(modPkg2, {
    actor: { code: ADMIN_KEY, role: "root_admin", label: "Updater" },
    todayStr: "2026-12-29",
  });
  assert.equal(b3.summary.conflict, 1);
  const resAccept = store.resolveCalendarConflict({ code: ADMIN_KEY, role: "root_admin", label: "Editor" }, "sch-chem-2627-kfu-final", "accept_incoming");
  assert.equal(resAccept.ok, true);
  const kfuAfterAccept = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []).find((e) => e.id === "sch-chem-2627-kfu-final");
  assert.ok(kfuAfterAccept.note.includes("Вторая версия организатора"), "accept_incoming should update field");

  // Test rollback of b2 (restores ОХО date back to 2027-02-07)
  const rb2 = store.rollbackCalendarBatch(b2.batchId, "Admin");
  assert.equal(rb2.ok, true);
  const oxoRestored = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []).find((e) => e.id === "sch-chem-2627-oho-final");
  assert.equal(oxoRestored.localDate, "2027-02-07", "Rollback must restore untouched rescheduled date");

  // Test rollback of b1 with one post-batch manually edited event -> keeps manual edit, removes untouched events
  const spbuBefore = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []).find((e) => e.id === "sch-chem-2627-spbu-reg-open");
  const spbuEdit = store.updateSchoolEvent(
    { code: ADMIN_KEY, role: "root_admin", label: "Editor" },
    spbuBefore.id,
    { expectedRevision: spbuBefore.revision, note: "Личная правка СПбГУ после импорта" },
    []
  );
  assert.equal(spbuEdit.ok, true);
  store.createPrivateEvent("STU-8", { title: "Личное при откате", type: 3, localDate: "2027-01-10", timeStr: "10:00" });
  const rb1 = store.rollbackCalendarBatch(b1.batchId, "Admin");
  assert.equal(rb1.ok, true);
  assert.ok(rb1.keptManual >= 1, "Rollback must keep manually edited event");
  const remaining = store.getAdminCalendarEvents({ code: ADMIN_KEY, role: "root_admin" }, []);
  assert.ok(remaining.some((e) => e.id === "sch-chem-2627-spbu-reg-open"), "Manually edited event must survive rollback");
  assert.ok(store.getEventsForUser({ code: "STU-8" }).events.some((e) => e.title === "Личное при откате"));
  pass("03", "Conflict protection (keep_manual + accept_incoming), reschedule reconfirm, mark isolation, safe rollback preserving manual & private events");
}

// ==================== 4. INVALID JSON, SHEETS GUARD & RFC 5545 .ICS ====================
{
  const invalid1 = validateCalendarPackage(null);
  assert.equal(invalid1.ok, false);
  const invalid2 = validateCalendarPackage({ season: "2026/27", asOf: "2026-12-29", olympiads: [], events: [] });
  assert.equal(invalid2.ok, false);
  const invalid3 = structuredClone(pkg);
  invalid3.events[0].source = "javascript:alert(1)";
  assert.equal(validateCalendarPackage(invalid3).ok, false);

  const sheetsDisabled = await checkGoogleSheetsChemistry({ enabled: false });
  assert.equal(sheetsDisabled.ok, false);
  assert.equal(sheetsDisabled.disabled, true);

  // Multi-day all-day event RFC 5545 exclusive DTEND
  const urfuIcs = buildEventIcs({
    id: "sch-chem-2627-test-multi",
    type: 2,
    title: "Многодневный тур",
    startDate: "2027-01-20",
    endDateInclusive: "2027-01-24",
    localDate: "2027-01-20",
    allDay: true,
    revision: 1,
  });
  assert.ok(urfuIcs.includes("DTSTART;VALUE=DATE:20270120"), "ICS DTSTART must match startDate");
  assert.ok(urfuIcs.includes("DTEND;VALUE=DATE:20270125"), "ICS DTEND must be exclusive (endDateInclusive + 1 day)");
  pass("04", "Invalid packages rejected, Sheets sync disabled by default, RFC 5545 multi-day DTEND exclusive");
}

// ==================== 5. LIVE HTTP SERVER: AUTO-MIGRATION, RBAC, TIMEZONES, WHITELIST, RESTART ====================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForHttp(u, t = 20000) {
  const s = Date.now();
  while (Date.now() - s < t) {
    try { if ((await fetch(u)).ok) return; } catch {}
    await sleep(180);
  }
  throw new Error("timeout " + u);
}
async function api(p, { key, method = "GET", body, deviceId = "qa-cal" } = {}) {
  const headers = { "x-device-id": deviceId };
  if (key) headers["x-access-key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_BASE}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function startServer() {
  return spawn(process.execPath, ["server/index.mjs"], {
    cwd: WEB_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(API_PORT),
      HOST: "127.0.0.1",
      DATA_STORE_DIR: TMP_STORE_HTTP,
      SERVER_DATA_DIR: path.join(WEB_DIR, "server_data"),
      DEEPSEEK_CHAT_ENABLED: "0",
      VALENT_SHEETS_SYNC_ENABLED: "0",
    },
  });
}

let srv = startServer();
try {
  await waitForHttp(`${API_BASE}/api/health`);

  // Verify auto-seeded migration ran on startup
  const admEvRes = await api("/api/admin/calendar/events", { key: ADMIN_KEY });
  assert.equal(admEvRes.status, 200);
  assert.equal(admEvRes.data.events.length, 68, "Auto-migration must seed 68 events on fresh server");
  assert.equal(admEvRes.data.scheduleMeta.olympiads.length, 20);
  assert.ok(admEvRes.data.importLog.length === 1);

  // Create student 8, student 11, and restricted admin
  const mkKey = async (body) => (await api("/api/keys", { key: ADMIN_KEY, method: "POST", body })).data.keys[0].code;
  const s8 = await mkKey({ role: "user", label: "S8", maxUses: 5, count: 1, access: { presetId: "zero_vseros", allowedTracks: ["zero_munic"], allowedGrades: ["8"], bankQuick: true, bankReal: false, bankRealAll: false, trapsAccess: true, expiresAt: null } });
  const s11 = await mkKey({ role: "user", label: "S11", maxUses: 5, count: 1, access: { presetId: "zero_vseros", allowedTracks: ["vsosh_ze"], allowedGrades: ["11"], bankQuick: true, bankReal: true, bankRealAll: true, trapsAccess: true, expiresAt: null } });
  const restricted = await mkKey({
    role: "admin", label: "Restricted", maxUses: 5, count: 1,
    permissions: { viewMonitoring: false, support: false, publishCalendar: true, manageOps: false, manageAccess: false },
    adminScope: { schoolId: "valent_default", allowedGrades: ["11"], allowedTracks: ["vsosh_ze"] },
  });

  await api("/api/auth/login", { method: "POST", body: { code: s8, displayName: "Восьмиклассник", deviceId: "d-s8" } });
  await api("/api/control/profile", { key: s8, method: "PATCH", body: { grade: "8" }, deviceId: "d-s8" });
  await api("/api/auth/login", { method: "POST", body: { code: s11, displayName: "Одиннадцатиклассник", deviceId: "d-s11" } });
  await api("/api/control/profile", { key: s11, method: "PATCH", body: { grade: "11" }, deviceId: "d-s11" });
  await api("/api/auth/login", { method: "POST", body: { code: restricted, displayName: "Ограниченный", deviceId: "d-res" } });

  // RBAC: student & restricted admin get 403 on import / rollback / conflict resolve
  assert.equal((await api("/api/admin/calendar/import/preview", { key: s8, method: "POST", body: {}, deviceId: "d-s8" })).status, 403);
  assert.equal((await api("/api/admin/calendar/import/apply", { key: s8, method: "POST", body: {}, deviceId: "d-s8" })).status, 403);
  assert.equal((await api("/api/admin/calendar/import/rollback", { key: s8, method: "POST", body: { batchId: "x" }, deviceId: "d-s8" })).status, 403);
  assert.equal((await api("/api/admin/calendar/conflicts/x/resolve", { key: s8, method: "POST", body: { resolution: "keep_manual" }, deviceId: "d-s8" })).status, 403);
  assert.equal((await api("/api/admin/calendar/import/preview", { key: restricted, method: "POST", body: {}, deviceId: "d-res" })).status, 403);
  assert.equal((await api("/api/admin/calendar/import/apply", { key: restricted, method: "POST", body: {}, deviceId: "d-res" })).status, 403);
  assert.equal((await api("/api/admin/calendar/import/rollback", { key: restricted, method: "POST", body: { batchId: "x" }, deviceId: "d-res" })).status, 403);
  assert.equal((await api("/api/admin/calendar/conflicts/x/resolve", { key: restricted, method: "POST", body: { resolution: "keep_manual" }, deviceId: "d-res" })).status, 403);
  pass("05", "RBAC: students & restricted-scope admins receive 403 on import/apply/rollback/conflict-resolve");

  // Both grade 8 and grade 11 see ALL 68 school events (no hidden grade filtering)
  const cal8 = (await api("/api/calendar/events", { key: s8, deviceId: "d-s8" })).data;
  const cal11 = (await api("/api/calendar/events", { key: s11, deviceId: "d-s11" })).data;
  assert.equal(cal8.events.filter((e) => e.scope === "school").length, 68);
  assert.equal(cal11.events.filter((e) => e.scope === "school").length, 68);

  // Strict student whitelist: adminNote / sheetCell / importedSnapshot / manualEditedFields must NEVER leak
  for (const ev of cal8.events) {
    assert.equal(ev.adminNote, undefined, `adminNote leaked on ${ev.id}`);
    assert.equal(ev.sheetCell, undefined, `sheetCell leaked on ${ev.id}`);
    assert.equal(ev.importedSnapshot, undefined, `importedSnapshot leaked on ${ev.id}`);
    assert.equal(ev.manualEditedFields, undefined, `manualEditedFields leaked on ${ev.id}`);
  }

  // Control dates & timezone assertions
  const byId = new Map(cal8.events.map((e) => [e.id, e]));
  // Dec 30: КФУ closing + СПбГУ opening
  assert.ok(byId.get("sch-chem-2627-kfu-reg-final"));
  assert.ok(byId.get("sch-chem-2627-spbu-reg-open"));
  // Jan 20: КФУ final 14:00 Europe/Moscow == 16:00 Asia/Yekaterinburg
  const kfu = byId.get("sch-chem-2627-kfu-final");
  assert.equal(kfu.timeStr, "14:00");
  assert.equal(kfu.sourceTimezone, "Europe/Moscow");
  const kfuYek = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Yekaterinburg", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(kfu.dueAtUtc));
  assert.equal(kfuYek, "16:00", `Expected KFU 14:00 MSK -> 16:00 Yekaterinburg, got ${kfuYek}`);
  // Изумруд select: 23:59 Asia/Yekaterinburg == 21:59 Europe/Moscow
  const urfu = byId.get("sch-chem-2627-urfu-select");
  assert.equal(urfu.timeStr, "23:59");
  assert.equal(urfu.sourceTimezone, "Asia/Yekaterinburg");
  const urfuMsk = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(urfu.dueAtUtc));
  assert.equal(urfuMsk, "21:59", `Expected UrFU 23:59 YEK -> 21:59 MSK, got ${urfuMsk}`);
  // Jan 30 Изумруд docs deadline (all-day)
  assert.equal(byId.get("sch-chem-2627-urfu-docs").allDay, true);
  // Feb 7 ОХО, Feb 14 МОШ + Бельчонок, Feb 21 Будущее Сибири + Физтех
  assert.equal(byId.get("sch-chem-2627-oho-final").startDate, "2027-02-07");
  assert.equal(byId.get("sch-chem-2627-bel-final").startDate, "2027-02-14");
  assert.equal(byId.get("sch-chem-2627-mosh-theory").startDate, "2027-02-14");
  assert.equal(byId.get("sch-chem-2627-sibir-final").startDate, "2027-02-21");
  assert.equal(byId.get("sch-chem-2627-fiztech-final").startDate, "2027-02-21");
  // 3 distinct Ломоносов entities
  const orgIds = new Set(cal8.scheduleMeta.olympiads.map((o) => o.id));
  assert.ok(orgIds.has("msu") && orgIds.has("msu-tech") && orgIds.has("turlom"));
  // БИБН in awaitingDates
  const bibn = cal8.scheduleMeta.olympiads.find((o) => o.id === "bibn");
  assert.ok(bibn && bibn.awaitingDates && bibn.watch);
  pass("06", "Visibility across grades 8 & 11, strict whitelist, timezone conversion (MSK↔YEK), all control dates, 3 Ломоносов entities, БИБН watch");

  // Restart server -> newly registered student AFTER import sees all 68 events & no duplicate batch
  srv.kill();
  await sleep(400);
  srv = startServer();
  await waitForHttp(`${API_BASE}/api/health`);

  const sNew = await mkKey({ role: "user", label: "SNew", maxUses: 5, count: 1, access: { presetId: "zero_vseros", allowedTracks: ["zero_munic"], allowedGrades: ["10"], bankQuick: true, bankReal: false, bankRealAll: false, trapsAccess: true, expiresAt: null } });
  await api("/api/auth/login", { method: "POST", body: { code: sNew, displayName: "Новенький", deviceId: "d-new" } });
  const calNew = (await api("/api/calendar/events", { key: sNew, deviceId: "d-new" })).data;
  assert.equal(calNew.events.filter((e) => e.scope === "school").length, 68);
  const admAfterRestart = (await api("/api/admin/calendar/events", { key: ADMIN_KEY })).data;
  assert.equal(admAfterRestart.events.length, 68);
  assert.equal(admAfterRestart.importLog.length, 1, "Auto-migration must not re-apply on restart");
  pass("07", "Persistence across server restart & newly registered student sees all 68 events without duplicate batch");

  console.log(`\nALL VALENT-CALENDAR TESTS PASSED (${passed.length}/7 groups)`);
} finally {
  try { srv.kill(); } catch {}
}
