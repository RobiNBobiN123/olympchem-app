import { ControlCalendarEvent } from "../types";

export const EVENT_TYPE_LABELS = ["Регистрация", "Сдать работу", "Очный тур", "Тренировка"] as const;

export const EVENT_TYPE_COLORS: ReadonlyArray<{ bg: string; fg: string; dot: string }> = [
  { bg: "#ffebe3", fg: "#ae4728", dot: "#c44d2a" },
  { bg: "#eae6ff", fg: "#6147af", dot: "#6b4cc3" },
  { bg: "#fff2cd", fg: "#935607", dot: "#b06b0f" },
  { bg: "#dbf6ed", fg: "#17654c", dot: "#147a58" },
];

export function escapeIcsText(raw: string): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n|\r|\n/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > 75 && current.length > 0) {
      out.push(current);
      current = " " + ch;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) out.push(current);
  return out.join("\r\n");
}

function formatUtcStamp(ms: number): string {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    d.getUTCFullYear() +
    p(d.getUTCMonth() + 1) +
    p(d.getUTCDate()) +
    "T" +
    p(d.getUTCHours()) +
    p(d.getUTCMinutes()) +
    p(d.getUTCSeconds()) +
    "Z"
  );
}

function nextDateStr(dateStr: string): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

export function buildClientIcs(ev: ControlCalendarEvent, alertMinutes?: number): string {
  const uid = String(ev.id || "event").replace(/[\r\n;,:]/g, "-");
  const seq = Math.max(0, (ev.revision || 1) - 1);
  const typeLabel = EVENT_TYPE_LABELS[ev.type] || "Событие";
  const summary = `${typeLabel} — ${ev.title}`;
  const descParts: string[] = [];
  if (ev.olympiad) descParts.push(`Олимпиада: ${ev.olympiad}`);
  if (ev.stage) descParts.push(`Этап: ${ev.stage}`);
  if (ev.note) descParts.push(ev.note);
  if (ev.sourceUrl) descParts.push(`Источник: ${ev.sourceUrl}`);
  descParts.push("Копия из Valent (обновляется вручную при переносе срока).");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Valent//Calendar//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}@valent.kruzhok-studio.ru`,
    `SEQUENCE:${seq}`,
    `DTSTAMP:${formatUtcStamp(Date.now())}`,
  ];

  if (ev.allDay) {
    const startDate = ev.startDate || ev.localDate;
    const endDate = ev.endDateInclusive || ev.localDate || startDate;
    lines.push(`DTSTART;VALUE=DATE:${startDate.replace(/-/g, "")}`);
    lines.push(`DTEND;VALUE=DATE:${nextDateStr(endDate).replace(/-/g, "")}`);
  } else {
    const startMs = Date.parse(ev.dueAtUtc || `${ev.localDate}T${ev.timeStr || "12:00"}:00Z`);
    const safeStart = Number.isFinite(startMs) ? startMs : Date.now();
    const durMin = Math.max(15, ev.durationMinutes || 60);
    lines.push(`DTSTART:${formatUtcStamp(safeStart)}`);
    lines.push(`DTEND:${formatUtcStamp(safeStart + durMin * 60_000)}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(summary)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
  if (ev.sourceUrl && /^https:\/\//i.test(ev.sourceUrl)) {
    lines.push(`URL:${ev.sourceUrl}`);
  }
  lines.push(`STATUS:${ev.state === "cancelled" ? "CANCELLED" : "CONFIRMED"}`);

  const alert = Number(alertMinutes ?? ev.alertMinutes ?? 0);
  if (Number.isFinite(alert) && alert > 0 && ev.state !== "cancelled") {
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(summary)}`,
      `TRIGGER:-PT${Math.floor(alert)}M`,
      "END:VALARM"
    );
  }

  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

export function downloadIcsCopy(ev: ControlCalendarEvent, alertMinutes?: number): void {
  const ics = buildClientIcs(ev, alertMinutes);
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Valent-${ev.localDate || "event"}.ics`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
