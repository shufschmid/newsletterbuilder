/**
 * The Gemeinde boxes: which Gemeinden there are, how each looks, how the
 * Dorfkönig's suggested texts and postcodes are laid over them, and how a
 * Gemeinde's crest is recognised in Mailchimp's file manager.
 *
 * The Dorfkönig's newsletter API hands over the reports the desk ticked for
 * the newsletter, grouped by Gemeinde. It is public, `GET` only, open to
 * every origin and never to be cached. The editor asks it from the browser
 * (the «Vorschläge laden» button), the API when it creates an issue
 * (`NewsletterCommunityService`); both lay the answer over the boxes with
 * `applySuggestions` from here, so the two can never disagree. What it says
 * is a suggestion: the reports are copied into the boxes, where they are
 * edited for the mail only.
 *
 * The API names a Gemeinde by slug and name and, once it sends them, its
 * postcodes (`postleitzahlen`, proposed in
 * `docs/newsletter/dorfkoenig-postleitzahlen.md`); those win over what a box
 * holds. Crests are not the Dorfkönig's: Bajour keeps one per Gemeinde in its
 * Mailchimp file manager, named after the Gemeinde, so a Gemeinde the
 * Dorfkönig starts reporting on finds its crest there (`crestKey`).
 */
import type { CommunityBox, CommunitySource } from './blocks';
import { theme } from './theme';

/**
 * The Dorfkönig's newsletter address. Public, no key; its health check is
 * `/api/v1/gesundheit` on the same host. The API can point elsewhere
 * (`DORFKOENIG_NEWSLETTER_URL`); empty disables the editor's button.
 */
export const DORFKOENIG_NEWSLETTER_URL: string =
  'https://ai-server01.wepublish.cloud/api/v1/newsletter';

/* -------------------------------------------------------- the Dorfkönig */

export interface DorfkoenigMeldung {
  id: number | string;
  position?: number;
  rolle?: string | null;
  status?: string;
  titel?: string;
  text?: string;
  quellen_urls?: string[];
}

export interface DorfkoenigGemeinde {
  /** The slug: lower case, umlauts spelled out («muenchenstein»). */
  gemeinde: string;
  name: string;
  meldungen: DorfkoenigMeldung[];
  /**
   * The Gemeinde's postcodes, four digits each; not sent yet. They replace a
   * box's own, so a Gemeinde the Dorfkönig covers goes to the right readers
   * without anybody typing them in.
   */
  postleitzahlen?: (string | number)[];
  /** The same, as some APIs spell it: tolerated, `postleitzahlen` wins. */
  plz?: string | number | (string | number)[];
  /** Not sent today: the crest's address, taken when it is https. */
  wappen?: string;
}

export interface DorfkoenigAnswer {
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
  /** Only when the API sends them; they replace the box's then. */
  zips?: string[];
  crestUrl?: string;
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
  // Composed first: a name typed or uploaded on a Mac can carry «u» plus a
  // combining diaeresis, which the replacements below would not see.
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * The most postcodes a box may list; `parseDocument` refuses more, so the
 * API's are cut to it rather than failing a new issue.
 */
export const MAX_ZIPS = 50;

/** A Swiss postcode; anything else the API sends is dropped. */
const ZIP = /^\d{4}$/;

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

/**
 * The API's postcodes as a clean list: numbers become strings, each trimmed,
 * kept when it has four digits, once each, at most `MAX_ZIPS`. Undefined when
 * none are left, so the box keeps its own.
 */
function apiZips(gemeinde: DorfkoenigGemeinde): string[] | undefined {
  const raw = gemeinde.postleitzahlen ?? gemeinde.plz;
  const values =
    Array.isArray(raw) ? raw
    : typeof raw === 'string' ? toZips(raw)
    : typeof raw === 'number' ? [raw]
    : [];
  const zips = values
    .filter(zip => typeof zip === 'string' || typeof zip === 'number')
    .map(zip => String(zip).trim())
    .filter(zip => ZIP.test(zip));

  return zips.length ? [...new Set(zips)].slice(0, MAX_ZIPS) : undefined;
}

/** An https address, or nothing: the crest ends up in the mail as an `<img>`. */
function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const url = new URL(value.trim());

    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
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
        zips: apiZips(each),
        crestUrl: httpsUrl(each.wappen),
      };
    }),
  };
}

/* ------------------------------------------------------------ the boxes */

/** «News aus Riehen»: a box's heading when none is written. */
export const communityTitle = (label: string): string =>
  label.trim() ? `News aus ${label.trim()}` : '';

/**
 * The Gemeinde's own page on the website, which the crest links to: the
 * lower-case name, umlauts and all (`bajour.ch/m%C3%BCnchenstein`; the
 * spelled-out `muenchenstein` is a 404 there).
 */
export const communityHref = (label: string): string =>
  label.trim() ?
    `${theme.community.pageUrl}${encodeURIComponent(label.trim().toLocaleLowerCase('de-CH'))}`
  : '';

const CREST_BASE =
  'https://mcusercontent.com/c30add995be4a0a845d9e933a/images/';

/**
 * The Gemeinden the block starts with: the ten the Dorfkönig covers, in its
 * (alphabetical) order. Crests, colours and postcodes as Bajour has sent
 * them (campaign bcd24a48d9); the crests are already in Bajour's Mailchimp
 * file manager. A starting point, edited in the block itself, and a Gemeinde
 * the Dorfkönig adds becomes a box of its own (`applySuggestions`).
 */
// prettier-ignore
const DEFAULTS = [
  // slug, name, postcode, crest file, crest width × height, colour
  ['aesch', 'Aesch', '4147', 'f0a7a9d6-d105-a213-c4b5-472dc2674616', 100, 113, '#FF0000'],
  ['allschwil', 'Allschwil', '4123', 'a58c9890-7287-05c6-2d3e-f8a15a4894da', 87, 100, '#005EA6'],
  ['arlesheim', 'Arlesheim', '4144', '2e9bb5df-2c0b-dd1f-ec85-260d2519249d', 100, 115, '#0056AD'],
  ['binningen', 'Binningen', '4102', '6c3f9799-c0ae-467c-59e2-fa7f5d79e6f0', 100, 111, '#000000'],
  ['bottmingen', 'Bottmingen', '4103', 'a505d8b4-1e6a-79fe-9f9e-6010ce13cd2f', 100, 115, '#D32F2F'],
  ['muenchenstein', 'Münchenstein', '4142', 'd356059d-cddb-5f55-b965-ac7cccffd19c', 100, 111, '#FF0000'],
  ['muttenz', 'Muttenz', '4132', '1ed2517b-2c7e-8829-4fad-5dc606732757', 100, 127, '#FF0000'],
  ['pratteln', 'Pratteln', '4133', '751eaaa5-63ea-b036-510c-8b46a076babd', 100, 116, '#FF0000'],
  ['reinach', 'Reinach', '4153', '660d101f-dfaf-e0a7-4f63-93b11ba7d469', 100, 115, '#D32F2F'],
  ['riehen', 'Riehen', '4125', 'a13d9a53-6c0c-a983-57fc-4f95351e1cc8', 100, 114, '#067CFF'],
] as const;

export const DEFAULT_COMMUNITY_BOXES: CommunityBox[] = DEFAULTS.map(
  ([gemeinde, label, zip, crest, width, height, color]) => ({
    label,
    zips: [zip],
    // Heading and link are left to the name (`CommunityBoxView`), so a
    // renamed box follows it.
    title: '',
    text: [],
    gemeinde,
    color,
    crestUrl: `${CREST_BASE}${crest}.png`,
    crestWidth: width,
    crestHeight: height,
  })
);

/** A fresh copy of the default boxes, safe to change. */
export const defaultCommunityBoxes = (): CommunityBox[] =>
  DEFAULT_COMMUNITY_BOXES.map(box => ({ ...box, zips: [...box.zips] }));

/** Whether a suggestion is meant for this box: by slug, else by name. */
export const isFor = (box: CommunityBox, suggestion: CommunitySuggestion) =>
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
 * its text and keeps its postcodes, heading, colour, crest and link; a
 * Gemeinde the desk cleared entirely (`meldungen: []`) empties its box, so it
 * is not sent, and so does one an earlier load filled that today's answer
 * leaves out. A box written by hand that the Dorfkönig does not mention is
 * left alone. Postcodes the API sends for a Gemeinde replace its box's;
 * without them a box keeps its own, typed in by hand if need be. A Gemeinde
 * no box covers becomes a box of its own, with the API's postcodes (none
 * without: not sent until some are typed in) and its own page as the link;
 * its crest is looked up in Mailchimp by name afterwards (`crestKey`), as
 * that needs the API's Mailchimp key.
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
      zips: found.zips ?? box.zips,
      text: found.text,
      sources: found.sources,
      crestUrl: box.crestUrl || found.crestUrl,
    };
  });

  return [
    ...merged,
    ...suggestions
      .filter(each => !used.has(each) && each.text.length > 0)
      .map((each): CommunityBox => ({
        label: each.label,
        zips: each.zips ?? [],
        title: '',
        text: each.text,
        gemeinde: each.gemeinde,
        sources: each.sources,
        color: theme.community.color,
        crestUrl: each.crestUrl,
      })),
  ];
}

/* ----------------------------------------------------------- the crests */

/**
 * The longer side a crest's stored size is scaled to at most. Only the
 * aspect ratio is used, and `parseDocument` refuses sizes above 4000, so a
 * large picture's size is scaled down rather than refusing the document.
 */
const MAX_CREST_SIDE = 1000;

/** A crest's width and height as a box stores them, or nothing unknown. */
export function crestRatio(
  width: number | undefined,
  height: number | undefined
): { crestWidth?: number; crestHeight?: number } {
  if (!width || !height || width < 0 || height < 0) {
    return {};
  }

  const scale = Math.min(1, MAX_CREST_SIDE / Math.max(width, height));

  return {
    crestWidth: Math.max(1, Math.round(width * scale)),
    crestHeight: Math.max(1, Math.round(height * scale)),
  };
}

/** Words naming the picture rather than the Gemeinde. */
const CREST_NOISE = new Set([
  'wappen',
  'gemeindewappen',
  'gemeinde',
  'von',
  'crest',
  'coat',
  'of',
  'arms',
]);

/** A canton after the name («Aesch BL»): one of the cantons around Basel. */
const CANTONS = new Set(['bl', 'bs', 'so', 'ag']);

/**
 * The Gemeinde a file in Mailchimp's file manager is the crest of, as a key
 * to compare with `gemeindeKey`. Bajour names each crest after its Gemeinde,
 * but how exactly is not fixed, so the name is reduced to the Gemeinde's:
 * the extension goes, it is lower-cased, ä/ö/ü become ae/oe/ue and other
 * accents go, it is split into words at anything but a letter or digit, the
 * words «wappen», «gemeindewappen», «gemeinde», «von», «crest», «coat», «of»
 * and «arms» go, and so does a canton (bl, bs, so, ag) as the last word; the
 * rest is joined. «Wappen_Aesch_BL.png», «Gemeindewappen von Aesch.PNG» and
 * «aesch.png» are all «aesch»; «basel-briefing-logo.png» stays
 * «baselbriefinglogo», so it is no crest of Basel.
 */
export function crestKey(fileName: string): string {
  const words = fileName
    .normalize('NFC')
    .replace(/\.[A-Za-z0-9]{2,5}$/, '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(word => word && !CREST_NOISE.has(word));

  if (words.length > 1 && CANTONS.has(words[words.length - 1])) {
    words.pop();
  }

  return words.join('');
}

/** A picture in Mailchimp's file manager, as far as matching needs it. */
export interface CrestCandidate {
  name: string;
  /** When it was uploaded, ISO 8601: the newer of two crests wins. */
  createdAt?: string;
}

/**
 * The crest for each Gemeinde key (`gemeindeKey` of its name or slug), from
 * every picture in the file manager. A file is the crest of the Gemeinde its
 * `crestKey` names. Where several are, one with «wappen» in its name wins —
 * it was meant as a crest —, then the newest.
 */
export function crestIndex<T extends CrestCandidate>(
  files: T[]
): Map<string, T> {
  const index = new Map<string, T>();
  const preferred = (file: T) => /wappen/i.test(file.name);

  for (const file of files) {
    const key = crestKey(file.name);
    const held = key ? index.get(key) : undefined;

    if (!key) {
      continue;
    }

    if (
      !held ||
      (preferred(file) && !preferred(held)) ||
      (preferred(file) === preferred(held) &&
        (file.createdAt ?? '') > (held.createdAt ?? ''))
    ) {
      index.set(key, file);
    }
  }

  return index;
}
