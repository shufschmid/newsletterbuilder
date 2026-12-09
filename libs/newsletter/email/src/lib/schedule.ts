/**
 * The newsletter's clock: Basel's.
 *
 * «Um 6 Uhr» is six in the morning in Basel whatever the browser's time zone,
 * and in winter that is 05:00 UTC, in summer 04:00 UTC — so every moment is
 * built in Europe/Zurich and only then turned into an instant.
 */
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export const SITE_TIME_ZONE = 'Europe/Zurich';

/** When the articles the newsletter writes go live. */
export const SCHEDULE = {
  /** «Basler*in des Tages» and «Das Nützliche zum Schluss». */
  rubric: 6,
  /** A Kurz-News written in the issue appears on the homepage at 4. */
  shortNews: 4,
  /** The issue collects what appeared since the last one went out. */
  since: 6,
} as const;

const DAY = 24 * 60 * 60 * 1000;

function atHour(day: string, hour: number): Date {
  return fromZonedTime(
    `${day}T${String(hour).padStart(2, '0')}:00:00`,
    SITE_TIME_ZONE
  );
}

const dayOf = (moment: Date) =>
  formatInTimeZone(moment, SITE_TIME_ZONE, 'yyyy-MM-dd');

/** The next `hour`:00 in Basel: today's if it is still ahead, else tomorrow's. */
export function nextAt(hour: number, now = new Date()): Date {
  const today = atHour(dayOf(now), hour);

  // Noon of the next day, so a 23- or 25-hour day cannot skip or repeat one.
  return today > now ? today : (
      atHour(dayOf(new Date(atHour(dayOf(now), 12).getTime() + DAY)), hour)
    );
}

/** The last `hour`:00 in Basel at or before `now`. */
export function lastAt(hour: number, now = new Date()): Date {
  const today = atHour(dayOf(now), hour);

  return today <= now ? today : (
      atHour(dayOf(new Date(atHour(dayOf(now), 12).getTime() - DAY)), hour)
    );
}

/** `YYYY-MM-DD` `days` calendar days after `day`, counted in Basel. */
export function addDays(day: string, days: number): string {
  return dayOf(new Date(atHour(day, 12).getTime() + days * DAY));
}

/**
 * The day of the issue being built (`YYYY-MM-DD`, Basel): the Briefing goes
 * out at 6 on weekdays, so before 6 it is today's, afterwards tomorrow's,
 * and from Friday morning on Monday's.
 */
export function issueDay(now = new Date()): string {
  let day = dayOf(nextAt(SCHEDULE.since, now));

  // 6 = Saturday, 7 = Sunday (ISO weekday).
  while (Number(formatInTimeZone(atHour(day, 12), SITE_TIME_ZONE, 'i')) > 5) {
    day = addDays(day, 1);
  }

  return day;
}

const isWeekend = (day: string) =>
  Number(formatInTimeZone(atHour(day, 12), SITE_TIME_ZONE, 'i')) > 5;

/** The issue before the one of `day`: the weekday before it, Friday for a Monday. */
export function previousIssueDay(day: string): string {
  let previous = addDays(day, -1);

  while (isWeekend(previous)) {
    previous = addDays(previous, -1);
  }

  return previous;
}

/** When the issue of `day` goes out: 6:00 in Basel. */
export function issueMoment(day: string): Date {
  return atHour(day, SCHEDULE.since);
}

/**
 * What an issue collects: from the moment the previous one went out to the
 * moment it goes out itself — the day's articles, the weekend's for Monday.
 */
export function issueWindow(day: string): { from: Date; to: Date } {
  return {
    from: issueMoment(previousIssueDay(day)),
    to: issueMoment(day),
  };
}

/** «Mi 9.12.2026» for a `YYYY-MM-DD` day. */
export function formatDay(day: string): string {
  const noon = atHour(day, 12);

  if (Number.isNaN(noon.getTime())) {
    return day;
  }

  const weekday = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][
    Number(formatInTimeZone(noon, SITE_TIME_ZONE, 'i')) % 7
  ];

  return `${weekday} ${formatInTimeZone(noon, SITE_TIME_ZONE, 'd.M.yyyy')}`;
}

/** «Di 8.12. 06:00», in Basel time. */
export function formatMoment(iso: string | Date): string {
  const moment = typeof iso === 'string' ? new Date(iso) : iso;

  if (Number.isNaN(moment.getTime())) {
    return String(iso);
  }

  const weekday = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][
    Number(formatInTimeZone(moment, SITE_TIME_ZONE, 'i')) % 7
  ];

  return `${weekday} ${formatInTimeZone(moment, SITE_TIME_ZONE, 'd.M. HH:mm')}`;
}

/** `lakis-sgouridis-2026-12-08`: the title, made URL-safe, and the day it appears. */
export function articleSlug(title: string, publishAt: Date): string {
  const words = title
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');

  return [words || 'artikel', dayOf(publishAt)].join('-');
}
