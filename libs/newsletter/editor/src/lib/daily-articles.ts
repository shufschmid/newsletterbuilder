/**
 * «Bajour-Artikel des Tages»: the articles an issue collects, and the cache
 * the canvas draws its cards from.
 *
 * An article is read as the server reads it for the mail
 * (`NewsletterRenderService.loadArticles`): the pending revision first, then
 * the published one. A scheduled article shows what goes live; an unsaved
 * draft of a live one is in neither.
 */
import {
  DateFilterComparison,
  getApiClientV2,
  NewsletterDailyArticlesDocument,
  NewsletterDailyArticlesQuery,
  NewsletterDailyArticlesQueryVariables,
} from '@wepublish/editor/api';
import type { ArticleSource, DailyArticle } from '@wepublish/newsletter/email';
import { theme } from '@wepublish/newsletter/email';
import { issueDay, issueMoment, issueWindow } from './schedule';

type DailyNode = NewsletterDailyArticlesQuery['articles']['nodes'][number];

export interface DailyChoice extends ArticleSource {
  /** Live already, or scheduled to go live. */
  status: 'published' | 'pending';
  /** When it went or goes live. */
  scheduledAt: string;
  tags: string[];
}

/** The API's cap on `take`. */
const TAKE = 100;

/**
 * The Briefing's own rubrics. The issue shows them in their own blocks, so
 * the list offers them unticked.
 */
const OWN_RUBRICS = new Set(
  [
    theme.portrait.tag,
    theme.useful.tag,
    theme.shortNews.tag,
    ...theme.question.tags,
  ].map(tag => tag.toLowerCase())
);

export function ownRubric(article: DailyChoice): string | undefined {
  return article.tags.find(tag => OWN_RUBRICS.has(tag.toLowerCase()));
}

function toChoice(node: DailyNode, now: Date): DailyChoice | null {
  const revision = node.pending ?? node.published;
  const title = revision?.title?.trim();
  const scheduledAt = node.publishedAt ?? revision?.publishedAt;

  if (!revision || !title || !scheduledAt) {
    return null;
  }

  return {
    id: node.id,
    title,
    preTitle: revision.preTitle?.trim() || null,
    lead: revision.lead?.trim() || null,
    url: node.url,
    imageUrl: revision.image?.url ?? null,
    imageSource: revision.image?.source?.trim() || null,
    status: new Date(scheduledAt) <= now ? 'published' : 'pending',
    scheduledAt,
    tags: node.tags.flatMap(({ tag }) => (tag ? [tag] : [])),
  };
}

/* --------------------------------------------------------------- the cache */

const cache = new Map<string, DailyChoice>();
const absent = new Set<string>();

async function fetchDaily(
  filter: NewsletterDailyArticlesQueryVariables['filter']
): Promise<DailyChoice[]> {
  const { data } = await getApiClientV2().query<
    NewsletterDailyArticlesQuery,
    NewsletterDailyArticlesQueryVariables
  >({
    query: NewsletterDailyArticlesDocument,
    variables: { filter, take: TAKE },
    fetchPolicy: 'network-only',
  });
  const now = new Date();
  const found = (data?.articles.nodes ?? []).flatMap(node => {
    const choice = toChoice(node, now);

    return choice ? [choice] : [];
  });

  for (const choice of found) {
    cache.set(choice.id, choice);
    absent.delete(choice.id);
  }

  return found;
}

/** Published or scheduled: the two states the server accepts for the list. */
const LIVE_OR_SCHEDULED = { published: true, pending: true } as const;

/**
 * What the issue of `day` collects: published since the previous issue went
 * out, or scheduled to go live by the time this one does — oldest first.
 */
export function loadDailyWindow(day: string): Promise<DailyChoice[]> {
  const { from, to } = issueWindow(day);

  return fetchDaily({
    ...LIVE_OR_SCHEDULED,
    publicationDateFrom: {
      comparison: DateFilterComparison.GreaterThanOrEqual,
      date: from.toISOString(),
    },
    publicationDateTo: {
      comparison: DateFilterComparison.LowerThanOrEqual,
      date: to.toISOString(),
    },
  });
}

/** Everything scheduled from now on, to add one that goes live later. */
export function loadScheduled(): Promise<DailyChoice[]> {
  return fetchDaily({ pending: true });
}

/** Fetches the given articles; cached ones only on `refresh`. */
export async function loadDailyArticles(
  ids: string[],
  { refresh = false }: { refresh?: boolean } = {}
): Promise<void> {
  const wanted = [...new Set(ids)].filter(Boolean);
  const missing =
    refresh ? wanted : wanted.filter(id => !cache.has(id) && !absent.has(id));

  if (!missing.length) {
    return;
  }

  const found = new Set(
    (await fetchDaily({ ids: missing, ...LIVE_OR_SCHEDULED })).map(
      ({ id }) => id
    )
  );

  for (const id of missing) {
    if (!found.has(id)) {
      cache.delete(id);
      absent.add(id);
    }
  }
}

export function lookupDaily(id: string | undefined): DailyChoice | undefined {
  return id ? cache.get(id) : undefined;
}

/**
 * The issue the list is for, and whether that is an earlier one than the
 * issue being built — a duplicated issue keeps last time's list.
 */
export function dailyDay(
  stored: unknown,
  today = issueDay()
): { day: string; stale: boolean } {
  const day = typeof stored === 'string' ? stored.trim() : '';
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day);

  return { day: valid ? day : today, stale: valid && day < today };
}

/** Scheduled for after the issue of `day` went out: its link would be dead. */
export function goesLiveLate(article: DailyChoice, day: string): boolean {
  return (
    article.status === 'pending' &&
    new Date(article.scheduledAt) > issueMoment(day)
  );
}

/** The window's articles as the list holds them; own rubrics unticked. */
export function dailyEntries(articles: DailyChoice[]): DailyArticle[] {
  return articles.map(article =>
    ownRubric(article) ?
      { articleId: article.id, hidden: true }
    : { articleId: article.id }
  );
}

/**
 * The window's articles the list does not hold yet, appended in order. What
 * the author took out stays out: it is still in the list, as hidden.
 */
export function withNewArticles(
  entries: DailyArticle[],
  articles: DailyChoice[]
): { entries: DailyArticle[]; added: number } {
  const known = new Set(entries.map(({ articleId }) => articleId));
  const additions = dailyEntries(
    articles.filter(article => !known.has(article.id))
  );

  return { entries: [...entries, ...additions], added: additions.length };
}
