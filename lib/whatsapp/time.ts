/** Utilitaires de date/heure et génération des créneaux de rendez-vous. */

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Jour ISO : 1 = lundi … 7 = dimanche. */
  weekday: number;
};

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    });
  }
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = Number(map.hour) % 24;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAY_INDEX[map.weekday] ?? 1,
  };
}

function offsetMsAt(utcMs: number, timeZone: string): number {
  const parts = getZonedParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - utcMs;
}

/** Convertit une date/heure locale (dans le fuseau donné) en Date UTC. */
export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = wall;
  for (let index = 0; index < 3; index += 1) {
    const offset = offsetMsAt(guess, timeZone);
    const next = wall - offset;
    if (Math.abs(next - guess) < 1000) {
      guess = next;
      break;
    }
    guess = next;
  }
  return new Date(guess);
}

export function formatInTimezone(iso: string | Date, timeZone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return iso.toString();
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone,
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Clé de date locale AAAA-MM-JJ dans le fuseau donné. */
export function localDateKey(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function isQuietHour(date: Date, timeZone: string, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  const hour = getZonedParts(date, timeZone).hour;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

/** Retourne la prochaine Date autorisée pour un message proactif (fin des heures calmes). */
export function nextAllowedProactiveTime(date: Date, timeZone: string, startHour: number, endHour: number): Date {
  if (!isQuietHour(date, timeZone, startHour, endHour)) return date;
  const parts = getZonedParts(date, timeZone);
  let year = parts.year;
  let month = parts.month;
  let day = parts.day;
  if (startHour > endHour) {
    if (parts.hour >= startHour) {
      // Après le début des heures calmes : lendemain matin.
      const next = new Date(Date.UTC(year, month - 1, day + 1));
      year = next.getUTCFullYear();
      month = next.getUTCMonth() + 1;
      day = next.getUTCDate();
    }
  }
  return zonedDateTimeToUtc(year, month, day, endHour, 0, timeZone);
}

/** Bornes UTC de la journée locale (00:00 → 00:00 lendemain) dans le fuseau donné. */
export function localDayRange(date: Date, timeZone: string): { start: Date; end: Date } {
  const tz = timezoneIsValid(timeZone) ? timeZone : "Europe/Paris";
  const parts = getZonedParts(date, tz);
  const start = zonedDateTimeToUtc(parts.year, parts.month, parts.day, 0, 0, tz);
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  const end = zonedDateTimeToUtc(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate(),
    0,
    0,
    tz,
  );
  return { start, end };
}

export function timezoneIsValid(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export const APPOINTMENT_DURATION_MINUTES = 30;

export type AppointmentSlot = {
  startsAt: string;
  endsAt: string;
  label: string;
};

export type SlotSettings = {
  appointmentsEnabled: boolean;
  availabilityDays: number[];
  availabilityStartHour: number;
  availabilityEndHour: number;
  timezone: string;
};

/** Génère des créneaux libres (30 min) sur les 7 prochains jours, à partir de maintenant + 2 h. */
export function generateAvailableSlots(
  settings: SlotSettings,
  busy: Array<{ startsAt: string; endsAt: string }>,
  now: Date,
  limit = 40,
): AppointmentSlot[] {
  if (!settings.appointmentsEnabled) return [];
  const tz = timezoneIsValid(settings.timezone) ? settings.timezone : "Europe/Paris";
  const days = new Set(settings.availabilityDays.filter((day) => day >= 1 && day <= 7));
  if (days.size === 0) return [];
  const startHour = Math.max(0, Math.min(23, settings.availabilityStartHour));
  const endHour = Math.max(startHour + 1, Math.min(24, settings.availabilityEndHour));
  const durationMs = APPOINTMENT_DURATION_MINUTES * 60_000;
  const earliest = now.getTime() + 2 * 60 * 60_000;
  const busyMs = busy
    .map((item) => ({ start: Date.parse(item.startsAt), end: Date.parse(item.endsAt) }))
    .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end));

  const today = getZonedParts(now, tz);
  const slots: AppointmentSlot[] = [];
  // Parcours de 10 jours calendaires pour couvrir 7 jours ouvrés.
  for (let dayOffset = 0; dayOffset < 12 && slots.length < limit; dayOffset += 1) {
    const calendar = new Date(Date.UTC(today.year, today.month - 1, today.day + dayOffset));
    const year = calendar.getUTCFullYear();
    const month = calendar.getUTCMonth() + 1;
    const day = calendar.getUTCDate();
    const weekday = calendar.getUTCDay() || 7;
    if (!days.has(weekday)) continue;
    for (let hour = startHour; hour < endHour && slots.length < limit; hour += 1) {
      for (const minute of [0, 30]) {
        const startDate = zonedDateTimeToUtc(year, month, day, hour, minute, tz);
        const endDate = new Date(startDate.getTime() + durationMs);
        // Ne pas dépasser l'heure de fin de disponibilité.
        const endParts = getZonedParts(endDate, tz);
        const endMinutes = endParts.hour * 60 + endParts.minute;
        const closeMinutes = endHour * 60;
        // Un créneau finissant à minuit est accepté (endParts.hour vaut 0).
        const endsAtClose = endMinutes === 0 && endParts.day !== day;
        if (endMinutes > closeMinutes && !endsAtClose) continue;
        const startMs = startDate.getTime();
        if (startMs < earliest) continue;
        const endMs = endDate.getTime();
        const conflict = busyMs.some((item) => startMs < item.end && endMs > item.start);
        if (conflict) continue;
        slots.push({
          startsAt: startDate.toISOString(),
          endsAt: endDate.toISOString(),
          label: formatInTimezone(startDate, tz),
        });
      }
    }
  }
  return slots;
}
