/**
 * Sokrates' «Rückführung»: the result of yesterday's «Frage des Tages» as a
 * paragraph and a chart, written on the weekday before an issue from about
 * 16:10 and fetched here by the issue's date.
 *
 * The API is public, read-only and open to every origin, so the editor asks
 * it straight from the browser. Its answer is copied into the block: the
 * issue keeps what was fetched, and the paragraph can be reworded for the
 * mail without touching Sokrates.
 */

export const SOKRATES_URL =
  'https://sokrates.raumschiffenterprise.ch/api/rueckfuehrung';

interface SokratesAnswer {
  option: string;
  stimmen: number;
  prozent: number;
}

/** The parts of Sokrates' answer the block uses. */
interface Rueckfuehrung {
  datum_frage?: string;
  datum_newsletter?: string;
  frage?: string;
  artikel_url?: string | null;
  link?: string | null;
  bild_url?: string | null;
  bild_breite?: number | null;
  bild_hoehe?: number | null;
  resultat?: { antworten?: SokratesAnswer[]; stimmen_total?: number | null };
  bezug?: string;
  text?: string;
  text_markdown?: string;
}

/** A result as the block stores it. */
export interface QuestionResultContent {
  /** The issue it was written for, `YYYY-MM-DD`. */
  date: string;
  /** The day the question appeared, `YYYY-MM-DD`. */
  questionDate?: string;
  question: string;
  slug: string;
  url?: string;
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  alt: string;
  /** Prose lines (`inline.tsx` markup). */
  text: string[];
}

/** Sokrates answered, but not with JSON: Cloudflare Access wants a login. */
export class SokratesBlockedError extends Error {}

/**
 * The article's slug, the last part of its path: `https://bajour.ch/a/foo`
 * → `foo`. It is what Mailchimp's FDT field holds for everyone who voted.
 */
export function slugFromUrl(url: string | null | undefined): string {
  if (!url) {
    return '';
  }

  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);

    return decodeURIComponent(parts.at(-1) ?? '');
  } catch {
    return '';
  }
}

/** «Resultat der Frage des Tages: Ja: 61 Prozent (412 Stimmen); …», as Sokrates suggests. */
export function altText(answers: SokratesAnswer[] = []): string {
  const votes = (count: number) =>
    count === 1 ? '1 Stimme' : `${count} Stimmen`;
  const parts = answers.map(
    answer =>
      `${answer.option}: ${answer.prozent} Prozent (${votes(answer.stimmen)})`
  );

  const full =
    parts.length ?
      `Resultat der Frage des Tages: ${parts.join('; ')}`
    : 'Resultat der Frage des Tages';

  // The document allows 500 characters; a long poll is cut between answers.
  if (full.length <= MAX_ALT) {
    return full;
  }

  const cut = full.lastIndexOf('; ', MAX_ALT - 1);

  return `${full.slice(0, cut > 0 ? cut : MAX_ALT - 1)}…`;
}

const MAX_ALT = 500;

/**
 * The paragraph in the newsletter's markup. Sokrates' Markdown carries the
 * bold, its HTML the link; the link is put back by turning the one `bezug`
 * phrase into `[bezug](artikel_url)`, which is exactly what `text_html` does.
 */
export function resultText(found: Rueckfuehrung): string[] {
  let markdown = found.text_markdown ?? found.text ?? '';
  const phrase = found.bezug?.trim();
  const url = found.artikel_url ?? found.link;

  if (phrase && url && markdown.includes(phrase)) {
    markdown = markdown.replace(phrase, `[${phrase}](${url})`);
  }

  return markdown
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

const positive = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ?
    value
  : undefined;

export function toQuestionResult(
  found: Rueckfuehrung,
  date: string
): QuestionResultContent {
  const url = found.artikel_url ?? found.link ?? undefined;

  return {
    date: found.datum_newsletter ?? date,
    questionDate: found.datum_frage,
    question: found.frage ?? '',
    slug: slugFromUrl(url),
    url: url || undefined,
    imageUrl: found.bild_url || undefined,
    imageWidth: positive(found.bild_breite),
    imageHeight: positive(found.bild_hoehe),
    alt: altText(found.resultat?.antworten),
    text: resultText(found),
  };
}

/**
 * The result written for the issue of `date` (`YYYY-MM-DD`, Basel), or null
 * when Sokrates has none — not yet, no question that day, a holiday.
 *
 * Asked by date on purpose, never `/neueste`: that one answers even when
 * there is nothing for this issue, with an older result that does not
 * belong in it.
 */
export async function loadQuestionResult(
  date: string
): Promise<QuestionResultContent | null> {
  let response: Response;

  try {
    response = await fetch(`${SOKRATES_URL}/${encodeURIComponent(date)}`, {
      headers: { accept: 'application/json' },
    });
  } catch {
    // Cloudflare Access redirects to its login on another origin, which the
    // browser reports as nothing but a failed fetch (checked 2026-12-08).
    throw new SokratesBlockedError(
      'Sokrates ist nicht erreichbar — vermutlich verlangt Cloudflare Access ein Login'
    );
  }

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Sokrates antwortet mit ${response.status}`);
  }

  if (!(response.headers.get('content-type') ?? '').includes('json')) {
    throw new SokratesBlockedError(
      'Sokrates antwortet nicht mit JSON (Cloudflare Access verlangt ein Login)'
    );
  }

  return toQuestionResult((await response.json()) as Rueckfuehrung, date);
}
