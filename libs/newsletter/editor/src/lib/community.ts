/**
 * The Dorfkönig's suggestions for the Gemeinde boxes, fetched from the
 * browser. The API is public, `GET` only, open to every origin and never to
 * be cached, so the editor asks it straight, each time afresh. Crests a
 * box lacks are asked from the API, which finds them in Mailchimp's file
 * manager by the Gemeinde's name. Everything else — the answer's shape, the
 * default boxes and how suggestions are laid over the boxes — lives in
 * `@wepublish/newsletter/email` (`community.ts`), which the API uses as well
 * when it fills a new issue.
 */
import {
  getApiClientV2,
  NewsletterCrestsDocument,
  NewsletterCrestsQuery,
  NewsletterCrestsQueryVariables,
} from '@wepublish/editor/api';
import type {
  CommunitySuggestions,
  DorfkoenigAnswer,
} from '@wepublish/newsletter/email';
import {
  crestRatio,
  DORFKOENIG_NEWSLETTER_URL,
  gemeindeKey,
  toSuggestions,
} from '@wepublish/newsletter/email';

export type {
  CommunitySuggestion,
  CommunitySuggestions,
} from '@wepublish/newsletter/email';
export {
  applySuggestions,
  ATTENTION_STATUSES,
  defaultCommunityBoxes,
  needsAttention,
  overwrittenBoxes,
  toZips,
} from '@wepublish/newsletter/email';

/** Whether the suggestions API is connected; the button says so when not. */
export const SUGGESTIONS_AVAILABLE = DORFKOENIG_NEWSLETTER_URL !== '';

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

type CrestSize = { width: number; height: number };

/** Measured once per address, failures too, so typing does not reload them. */
const measured = new Map<string, Promise<CrestSize | null>>();

/**
 * The finished measurements, readable without waiting: the block's
 * `resolveData` and the converter only ever take a size that is already
 * known. Awaiting the image there would hold back every edit to the block
 * until it loaded, and a late answer would overwrite newer typing.
 */
const settled = new Map<string, CrestSize | null>();

/**
 * A crest's natural size, read by loading it in the browser: the mail needs
 * its aspect ratio to give the `<img>` a height (Word ignores `height: auto`).
 * Null when it does not load within ten seconds.
 */
export function measureCrest(url: string): Promise<CrestSize | null> {
  const known = measured.get(url);

  if (known) {
    return known;
  }

  const pending = new Promise<CrestSize | null>(resolve => {
    const image = new Image();
    const timer = window.setTimeout(() => resolve(null), 10_000);

    image.onload = () => {
      window.clearTimeout(timer);
      resolve(
        image.naturalWidth && image.naturalHeight ?
          { width: image.naturalWidth, height: image.naturalHeight }
        : null
      );
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  }).then(size => {
    settled.set(url, size);

    return size;
  });

  measured.set(url, pending);

  return pending;
}

/**
 * The crest's size if it has been measured already, null if it failed to
 * load, undefined while unknown. Never waits.
 */
export const knownCrestSize = (url: string): CrestSize | null | undefined =>
  settled.get(url);

/** A box as Puck holds it, as far as its crest goes. */
type CrestProps = Record<string, unknown>;

type FoundCrest = {
  url: string;
  width?: number | null;
  height?: number | null;
};

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** The names a box's crest is looked up by: its slug, then its name. */
const crestNames = (box: CrestProps): string[] =>
  [text(box.gemeinde), text(box.label)].filter(Boolean);

/**
 * The crests of the boxes that have none, from Mailchimp's file manager
 * through the API, by `gemeindeKey`. Empty when every box has one, and when
 * the lookup fails: the box then only lacks its crest, which the canvas
 * points out.
 */
export async function loadCrests(
  boxes: CrestProps[]
): Promise<Map<string, FoundCrest>> {
  const names = [
    ...new Set(boxes.filter(box => !text(box.crestUrl)).flatMap(crestNames)),
  ];
  const found = new Map<string, FoundCrest>();

  if (!names.length) {
    return found;
  }

  try {
    const { data } = await getApiClientV2().query<
      NewsletterCrestsQuery,
      NewsletterCrestsQueryVariables
    >({
      query: NewsletterCrestsDocument,
      variables: { names },
      // A crest uploaded meanwhile is found on the next load.
      fetchPolicy: 'network-only',
    });

    for (const crest of data?.newsletterCrests ?? []) {
      found.set(gemeindeKey(crest.name), crest);
    }
  } catch {
    // Left without a crest, as if there were none.
  }

  return found;
}

/**
 * The boxes with the crests found laid into those still without one, or
 * null when none changed. The size goes with the address (`crestSizedFor`),
 * so the crest need not be measured in the browser again.
 */
export function withCrests<T extends CrestProps>(
  boxes: T[],
  crests: Map<string, FoundCrest>
): T[] | null {
  let changed = false;
  const result = boxes.map(box => {
    if (text(box.crestUrl)) {
      return box;
    }

    const crest = crestNames(box)
      .map(name => crests.get(gemeindeKey(name)))
      .find(Boolean);

    if (!crest) {
      return box;
    }

    changed = true;

    const size = crestRatio(
      crest.width ?? undefined,
      crest.height ?? undefined
    );

    return {
      ...box,
      crestUrl: crest.url,
      crestWidth: size.crestWidth,
      crestHeight: size.crestHeight,
      crestSizedFor: size.crestWidth ? crest.url : '',
    };
  });

  return changed ? result : null;
}
