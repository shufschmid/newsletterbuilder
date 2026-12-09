/**
 * The Gemeinde boxes: which Gemeinden there are, which postcodes each one
 * covers, and the suggested texts from the Dorfkönig.
 *
 * The Dorfkönig's newsletter API hands over the reports the desk ticked for
 * the newsletter, grouped by Gemeinde. It is public, `GET` only, open to
 * every origin and never to be cached, so the editor asks it straight from
 * the browser, each time afresh. What it says is a suggestion: the reports
 * are copied into the boxes, where they are edited for the mail only.
 */
import type {
  CommunityBox,
  CommunitySource,
} from '@wepublish/newsletter/email';

/**
 * The Dorfkönig's newsletter address. Public, no key; its health check is
 * `/api/v1/gesundheit` on the same host. Empty would disable the button.
 */
export const DORFKOENIG_NEWSLETTER_URL: string =
  'https://ai-server01.wepublish.cloud/api/v1/newsletter';

/** Whether the suggestions API is connected; the button says so when not. */
export const SUGGESTIONS_AVAILABLE = DORFKOENIG_NEWSLETTER_URL !== '';

export interface Community {
  label: string;
  zips: string[];
}

/**
 * The ten Gemeinden the block starts with. A starting point, edited in the
 * block itself: each box's postcodes are a field like its text. A Gemeinde
 * the Dorfkönig reports and no box covers is added as a box of its own.
 */
export const COMMUNITIES: Community[] = [
  { label: 'Riehen', zips: ['4125'] },
  { label: 'Bettingen', zips: ['4126'] },
  { label: 'Allschwil', zips: ['4123'] },
  { label: 'Binningen', zips: ['4102'] },
  { label: 'Birsfelden', zips: ['4127'] },
  { label: 'Muttenz', zips: ['4132'] },
  { label: 'Münchenstein', zips: ['4142'] },
  { label: 'Reinach', zips: ['4153'] },
  { label: 'Pratteln', zips: ['4133'] },
  { label: 'Oberwil', zips: ['4104'] },
];

/* -------------------------------------------------------- the Dorfkönig */

interface Meldung {
  id: number | string;
  position?: number;
  rolle?: string | null;
  status?: string;
  titel?: string;
  text?: string;
  quellen_urls?: string[];
}

interface DorfkoenigGemeinde {
  gemeinde: string;
  name: string;
  meldungen: Meldung[];
}

interface DorfkoenigAnswer {
  produktionstag: string | null;
  erscheinungstag: string | null;
  gemeinden: DorfkoenigGemeinde[];
}

/** One Gemeinde's suggestion, ready to lay over its box. */
export interface CommunitySuggestion {
  /** The Dorfkönig's slug for the Gemeinde; it never changes. */
  gemeinde: string;
  label: string;
  /** One paragraph per report, in the briefing's order (`inline.tsx` markup). */
  text: string[];
  sources: CommunitySource[];
}

export interface CommunitySuggestions {
  /** The day the texts were written, `YYYY-MM-DD`; null before any exist. */
  productionDay: string | null;
  /** The issue they are meant for, `YYYY-MM-DD`. */
  issueDay: string | null;
  suggestions: CommunitySuggestion[];
}

/** Statuses the desk has not cleared: shown as a hint, never filtered out. */
export const ATTENTION_STATUSES = new Set([
  'formuliert',
  'beanstandet',
  'zurueckgehalten',
  'zurueckgewiesen',
  'entfernt',
]);

export const needsAttention = (source: CommunitySource) =>
  ATTENTION_STATUSES.has(source.status);

/**
 * A report's Markdown in the newsletter's markup, one line per paragraph.
 * Links are already `[Wort](URL)`; the Dorfkönig warns that a full stop or
 * comma can stick to the end of a URL, so trailing punctuation is moved out
 * of the link target.
 */
export function reportText(markdown: string): string[] {
  return markdown
    .replace(LINK, (_match, label: string, target: string) => {
      const trailing = /[.,;:!?]+$/.exec(target)?.[0] ?? '';
      // `inline.tsx` ends a link target at the first `)`, so a URL with
      // parentheses of its own (Wikipedia's «Riehen_(BS)») keeps them encoded.
      const url = target
        .slice(0, target.length - trailing.length)
        .replace(/\(/g, '%28')
        .replace(/\)/g, '%29');

      return `[${label}](${url})${trailing}`;
    })
    .split(/\n\s*\n/)
    .map(paragraph => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

/** `[Wort](URL)`, the URL allowed one level of balanced parentheses. */
const LINK = /\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

/** «Münchenstein» and «muenchenstein» name the same Gemeinde. */
export function gemeindeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function toSuggestions(answer: DorfkoenigAnswer): CommunitySuggestions {
  return {
    productionDay: answer.produktionstag ?? null,
    issueDay: answer.erscheinungstag ?? null,
    suggestions: (answer.gemeinden ?? []).map(each => {
      const reports = [...(each.meldungen ?? [])]
        .filter(report => (report.text ?? '').trim() !== '')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      return {
        gemeinde: each.gemeinde,
        label: each.name || each.gemeinde,
        text: reports.flatMap(report => reportText(report.text ?? '')),
        sources: reports.map(report => ({
          id: String(report.id),
          status: report.status ?? '',
        })),
      };
    }),
  };
}

/** Today's suggestions, fetched afresh: the desk's ticks apply at once. */
export async function loadCommunitySuggestions(): Promise<CommunitySuggestions> {
  if (!SUGGESTIONS_AVAILABLE) {
    return { productionDay: null, issueDay: null, suggestions: [] };
  }

  const response = await fetch(DORFKOENIG_NEWSLETTER_URL, {
    cache: 'no-store',
    headers: { accept: 'application/json' },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      fehler?: { meldung?: string };
    } | null;

    throw new Error(
      body?.fehler?.meldung ?? `Dorfkönig antwortet mit ${response.status}`
    );
  }

  return toSuggestions((await response.json()) as DorfkoenigAnswer);
}

/** Whether a suggestion is meant for this box: by slug, else by name. */
const isFor = (box: CommunityBox, suggestion: CommunitySuggestion) =>
  box.gemeinde ?
    box.gemeinde === suggestion.gemeinde
  : gemeindeKey(box.label) === gemeindeKey(suggestion.label) ||
    gemeindeKey(box.label) === gemeindeKey(suggestion.gemeinde);

/** Whether a box's text came from the Dorfkönig, at an earlier load. */
const fromDorfkoenig = (box: CommunityBox) => (box.sources?.length ?? 0) > 0;

/**
 * The boxes a load would change, to ask before overwriting them: those whose
 * text differs from their Gemeinde's suggestion, and those an earlier load
 * filled that today's answer no longer mentions — they are emptied.
 */
export function overwrittenBoxes(
  boxes: CommunityBox[],
  suggestions: CommunitySuggestion[]
): CommunityBox[] {
  return boxes.filter(box => {
    if (!box.text.length) {
      return false;
    }

    const found = suggestions.find(each => isFor(box, each));

    return found ?
        box.text.join('\n') !== found.text.join('\n')
      : fromDorfkoenig(box);
  });
}

/**
 * The suggestions laid over the boxes. A box takes its Gemeinde's reports as
 * its text and keeps its postcodes, heading and emoji; a Gemeinde the desk
 * cleared entirely (`meldungen: []`) empties its box, so it is not sent, and
 * so does one an earlier load filled that today's answer leaves out. A box
 * written by hand that the Dorfkönig does not mention is left alone, and a
 * Gemeinde no box covers becomes a box of its own, without postcodes until
 * they are added.
 */
export function applySuggestions(
  boxes: CommunityBox[],
  suggestions: CommunitySuggestion[]
): CommunityBox[] {
  const used = new Set<CommunitySuggestion>();
  const merged = boxes.map(box => {
    const found = suggestions.find(each => isFor(box, each));

    // The Dorfkönig lists a Gemeinde only while the desk ticked something
    // for it: a box an earlier load filled, missing today, has nothing new.
    if (!found) {
      return fromDorfkoenig(box) ? { ...box, text: [], sources: [] } : box;
    }

    used.add(found);

    return {
      ...box,
      gemeinde: found.gemeinde,
      text: found.text,
      sources: found.sources,
    };
  });

  return [
    ...merged,
    ...suggestions
      .filter(each => !used.has(each) && each.text.length > 0)
      .map(each => ({
        label: each.label,
        zips: [],
        emoji: '📍',
        title: each.label,
        text: each.text,
        gemeinde: each.gemeinde,
        sources: each.sources,
      })),
  ];
}

/** «4125, 4126» → the postcodes, in order, once each. */
export const toZips = (value: unknown): string[] =>
  typeof value === 'string' ?
    [
      ...new Set(
        value
          .split(/[\s,;]+/)
          .map(zip => zip.trim())
          .filter(Boolean)
      ),
    ]
  : [];
