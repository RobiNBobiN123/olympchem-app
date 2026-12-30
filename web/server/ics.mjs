// RFC 5545 iCalendar (.ics) generator with UTF-8-safe 75-octet line folding
// and strict CRLF/property-injection escaping.

function stripControlChars(s) {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function escapeIcsText(raw) {
  const clean = stripControlChars(raw).replace(/\r\n|\r|\n/g, "\n");
  return clean
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function escapeIcsHeaderToken(raw) {
  // Single-line token (UID, TZID, etc.) — reject CRLF / control chars completely
  return stripControlChars(raw).replace(/[\r\n;,:]/g, "-").trim();
}

export function foldIcsLine(line) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out = [];
  let current = "";
  let currentBytes = 0;
  let maxBytes = 75;
  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      out.push(current);
      current = " " + ch;
      currentBytes = 1 + chBytes;
      maxBytes = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) out.push(current);
  return out.join("\r\n");
}

export function formatUtcStamp(dateOrMs) {
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  if (!Number.isFinite(d.getTime())) {
    return formatUtcStamp(Date.now());
  }
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    "T" +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    "Z"
  );
}

function nextDateStr(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function sanitizeHttpsUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return "";
    return u.toString().slice(0, 500);
  } catch {
    return "";
  }
}

const EVENT_TYPE_LABELS = ["Регистрация", "Сдать работу", "Очный тур", "Тренировка"];

export function buildEventIcs(ev, opts = {}) {
  const uidBase = escapeIcsHeaderToken(ev.id || "event");
  const sequence = Math.max(0, Math.floor(Number(ev.revision || ev.sequence || 1) - 1));
  const dtStamp = formatUtcStamp(opts.nowMs ?? Date.now());
  const typeLabel = EVENT_TYPE_LABELS[Number(ev.type)] || "Событие";
  const summaryTitle = ev.title || ev.name || "Событие";
  const summaryText = `${typeLabel} — ${summaryTitle}`;

  const descParts = [];
  if (ev.olympiad) descParts.push(`Олимпиада: ${ev.olympiad}`);
  if (ev.stage) descParts.push(`Этап: ${ev.stage}`);
  if (ev.note) descParts.push(String(ev.note));
  if (ev.sourceUrl) {
    const safeUrl = sanitizeHttpsUrl(ev.sourceUrl);
    if (safeUrl) descParts.push(`Источник: ${safeUrl}`);
  }
  descParts.push("Копия из Valent (обновляется вручную при переносе срока).");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Valent//Calendar//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uidBase}@valent.kruzhok-studio.ru`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${dtStamp}`,
  ];

  if (ev.allDay) {
    const startDate = String(ev.startDate || ev.localDate || "");
    const endDate = String(ev.endDateInclusive || ev.localDate || startDate);
    const dateCompact = startDate.replace(/-/g, "");
    const endCompact = String(nextDateStr(endDate)).replace(/-/g, "");
    lines.push(`DTSTART;VALUE=DATE:${dateCompact}`);
    lines.push(`DTEND;VALUE=DATE:${endCompact}`);
  } else {
    const startMs =
      ev.dueAtUtc && Number.isFinite(Date.parse(ev.dueAtUtc))
        ? Date.parse(ev.dueAtUtc)
        : Date.parse(`${ev.localDate}T${ev.timeStr || "12:00"}:00Z`);
    const safeStart = Number.isFinite(startMs) ? startMs : Date.now();
    const durationMin = Math.max(15, Math.min(24 * 60, Number(ev.durationMinutes || 60)));
    const endMs = safeStart + durationMin * 60 * 1000;
    lines.push(`DTSTART:${formatUtcStamp(safeStart)}`);
    lines.push(`DTEND:${formatUtcStamp(endMs)}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(summaryText)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);

  const safeUrl = sanitizeHttpsUrl(ev.sourceUrl);
  if (safeUrl) {
    lines.push(`URL:${safeUrl}`);
  }
  if (ev.state === "cancelled") {
    lines.push("STATUS:CANCELLED");
  } else {
    lines.push("STATUS:CONFIRMED");
  }

  const alertMin = Number(opts.alertMinutes ?? ev.alertMinutes ?? 0);
  if (Number.isFinite(alertMin) && alertMin > 0 && ev.state !== "cancelled") {
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(summaryText)}`,
      `TRIGGER:-PT${Math.floor(alertMin)}M`,
      "END:VALARM"
    );
  }

  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
