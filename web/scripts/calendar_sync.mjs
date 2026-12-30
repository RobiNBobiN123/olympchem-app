#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createControlStore } from "../server/controlStore.mjs";
import { checkGoogleSheetsChemistry } from "../server/calendarImport.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const DEFAULT_SOURCE = path.join(WEB_DIR, "server", "data", "olymp_calendar_2627.json");
const DEFAULT_DATA_DIR = process.env.DATA_STORE_DIR
  ? path.resolve(process.env.DATA_STORE_DIR)
  : path.join(WEB_DIR, "data_store");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : null;
};

const dataDir = opt("--data-dir") ? path.resolve(opt("--data-dir")) : DEFAULT_DATA_DIR;
const sourcePath = opt("--source") ? path.resolve(opt("--source")) : DEFAULT_SOURCE;
const todayStr = opt("--today") || undefined;
const rollbackId = opt("--rollback");
const doApply = flag("--apply");
const doCheckSheets = flag("--check-sheets");

if (doCheckSheets) {
  const out = await checkGoogleSheetsChemistry({ enabled: flag("--force-sheets") || undefined });
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
}

const store = createControlStore(dataDir);

if (rollbackId) {
  const res = store.rollbackCalendarBatch(rollbackId, "cli:calendar_sync");
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.ok ? 0 : 1);
}

if (!fs.existsSync(sourcePath)) {
  console.error(`Source file not found: ${sourcePath}`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const res = doApply
  ? store.applyCalendarImport(pkg, {
      actor: { code: "cli", role: "system", label: "cli:calendar_sync" },
      todayStr,
      dryRun: false,
    })
  : store.previewCalendarImport(pkg, { todayStr });

console.log(
  JSON.stringify(
    {
      ok: res.ok,
      dryRun: !doApply,
      batchId: res.batchId || null,
      season: res.season,
      asOf: res.asOf,
      todayStr: res.todayStr,
      summary: res.summary,
      errors: res.errors || undefined,
    },
    null,
    2
  )
);
process.exit(res.ok ? 0 : 1);
