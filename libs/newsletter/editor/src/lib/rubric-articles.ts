/**
 * The articles the newsletter writes itself: «Basler*in des Tages», «Das
 * Nützliche zum Schluss» and the Kurz-News.
 *
 * The author no longer switches to the article editor for these: the blocks
 * create the article, schedule it («pending») and write corrections back to it
 * from the newsletter editor. Everything here goes through the same mutations
 * the article editor uses, so the article's history, its caches and the
 * website see an ordinary edit.
 *
 * Read as the *latest* revision rather than the published one: these articles
 * are usually still pending while the issue is put together.
 */
import type {
  ArticleQuery,
  ArticleQueryVariables,
  BlockContentInput,
  CreateArticleMutation,
  CreateArticleMutationVariables,
  CreateTagMutation,
  CreateTagMutationVariables,
  FullImageFragment,
  NewsletterQuestionArticlesQuery,
  NewsletterQuestionArticlesQueryVariables,
  NewsletterRubricArticlesQuery,
  NewsletterRubricArticlesQueryVariables,
  NewsletterTagsQuery,
  NewsletterTagsQueryVariables,
  PublishArticleMutation,
  PublishArticleMutationVariables,
  UpdateArticleMutation,
  UpdateArticleMutationVariables,
} from '@wepublish/editor/api';
import {
  ArticleDocument,
  CreateArticleDocument,
  CreateTagDocument,
  DateFilterComparison,
  EditorBlockType,
  getApiClientV2,
  NewsletterQuestionArticlesDocument,
  NewsletterRubricArticlesDocument,
  NewsletterTagsDocument,
  PublishArticleDocument,
  TagType,
  UpdateArticleDocument,
} from '@wepublish/editor/api';
import type {
  ArticleBlocksContent,
  ArticleSource,
  NewsItem,
  QuestionAnswer,
} from '@wepublish/newsletter/email';
import { bodyMarkup, richTextBody, theme } from '@wepublish/newsletter/email';
import {
  blockForQueryBlock,
  mapBlockValueToBlockInput,
} from '@wepublish/ui/editor';
import { rememberImages } from './images';
import { toLines } from './lines';
import { richTextDocument } from './rich-text';
import { articleSlug, lastAt, nextAt, SCHEDULE } from './schedule';

/** An article block as the article editor holds it. */
type BlockValue = Parameters<typeof mapBlockValueToBlockInput>[0];

type RubricNode = NewsletterRubricArticlesQuery['articles']['nodes'][number];

export type RubricStatus = 'pending' | 'published' | 'draft';

export interface RubricArticle extends ArticleSource {
  blocks: ArticleBlocksContent;
  slug: string | null;
  status: RubricStatus;
  /** When it goes live, or went live; absent for a draft. */
  scheduledAt: string | null;
  tags: string[];
  /** The photo of its first image block, if it shows one. */
  imageId: string | null;
}

/** What the newsletter lets an author change in such an article. */
export interface RubricEdits {
  title: string;
  preTitle: string;
  /** Prose lines joined by newlines, as the prose field holds them. */
  body: string;
  imageId: string;
  caption: string;
}

export const BLANK_EDITS: RubricEdits = {
  title: '',
  preTitle: '',
  body: '',
  imageId: '',
  caption: '',
};

function toRubric(node: RubricNode): RubricArticle | null {
  const revision = node.latest;
  const shown = revision.blocks.filter(
    block => !('disabled' in block && block.disabled)
  );
  const titleBlock = shown.find(block => block.__typename === 'TitleBlock');
  const imageBlock = shown.find(
    block => block.__typename === 'ImageBlock' && block.image
  );
  const title =
    revision.title?.trim() ||
    (titleBlock?.__typename === 'TitleBlock' ? titleBlock.title?.trim() : '') ||
    '';
  const preTitle =
    revision.preTitle?.trim() ||
    (titleBlock?.__typename === 'TitleBlock' ?
      titleBlock.preTitle?.trim()
    : '') ||
    null;
  const blockImage =
    imageBlock?.__typename === 'ImageBlock' ? imageBlock.image : null;

  return {
    id: node.id,
    url: node.url,
    slug: node.slug ?? null,
    title,
    preTitle,
    lead: revision.lead?.trim() || null,
    imageUrl: revision.image?.cardUrl ?? null,
    imageSource: revision.image?.source?.trim() || null,
    blocks: {
      body: richTextBody(
        shown.flatMap(block =>
          block.__typename === 'RichTextBlock' ? [block.richText] : []
        )
      ),
      imageUrl: blockImage?.cardUrl ?? null,
      imageSource: blockImage?.source?.trim() || null,
      imageCaption:
        imageBlock?.__typename === 'ImageBlock' ?
          imageBlock.caption?.trim() || null
        : null,
    },
    status:
      node.pending ? 'pending'
      : node.published ? 'published'
      : 'draft',
    scheduledAt:
      node.pending?.publishedAt ?? node.published?.publishedAt ?? null,
    tags: node.tags.flatMap(({ tag }) => (tag ? [tag] : [])),
    imageId: blockImage?.id ?? null,
  };
}

/* --------------------------------------------------------------- the cache */

const cache = new Map<string, RubricArticle>();
const absent = new Set<string>();

/** Any state: the filter the API ORs together, so all three are asked for. */
const ANY_STATE = { published: true, pending: true, draft: true } as const;

async function fetchRubric(
  filter: NewsletterRubricArticlesQueryVariables['filter'],
  take = 100
): Promise<RubricArticle[]> {
  const { data } = await getApiClientV2().query<
    NewsletterRubricArticlesQuery,
    NewsletterRubricArticlesQueryVariables
  >({
    query: NewsletterRubricArticlesDocument,
    variables: { filter, take },
    fetchPolicy: 'network-only',
  });

  const found = (data?.articles.nodes ?? []).flatMap(node => {
    const article = toRubric(node);

    return article ? [article] : [];
  });

  for (const article of found) {
    cache.set(article.id, article);
    absent.delete(article.id);
  }

  // The block's image field shows the photo from the image cache.
  rememberImages(
    (data?.articles.nodes ?? []).flatMap(node =>
      node.latest.blocks.flatMap(block =>
        block.__typename === 'ImageBlock' && block.image ? [block.image] : []
      )
    )
  );

  return found;
}

/** Fetches the given articles; cached ones only on `refresh`. */
export async function loadRubricArticles(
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
    (await fetchRubric({ ids: missing, ...ANY_STATE })).map(({ id }) => id)
  );

  for (const id of missing) {
    if (!found.has(id)) {
      cache.delete(id);
      absent.add(id);
    }
  }
}

export function lookupRubric(
  id: string | undefined
): RubricArticle | undefined {
  return id ? cache.get(id) : undefined;
}

function loaded(id: string): RubricArticle {
  const article = cache.get(id);
  if (!article) {
    throw new Error(`Article ${id} could not be loaded`);
  }
  return article;
}

/* ------------------------------------------------------------------- tags */

const tagIds = new Map<string, string>();

/** The tags' ids by name, case ignored; a missing tag is simply not in the map. */
export async function findTags(names: string[]): Promise<Map<string, string>> {
  const wanted = names.filter(name => !tagIds.has(name.toLowerCase()));

  if (wanted.length) {
    const { data } = await getApiClientV2().query<
      NewsletterTagsQuery,
      NewsletterTagsQueryVariables
    >({
      query: NewsletterTagsDocument,
      variables: { names: wanted },
      fetchPolicy: 'network-only',
    });

    for (const { id, tag } of data?.tags.nodes ?? []) {
      if (tag) {
        tagIds.set(tag.toLowerCase(), id);
      }
    }
  }

  return new Map(
    names.flatMap(name => {
      const id = tagIds.get(name.toLowerCase());

      return id ? [[name, id] as const] : [];
    })
  );
}

/** The tag's id, creating the tag when the medium has none by that name yet. */
export async function ensureTag(name: string): Promise<string> {
  const known = (await findTags([name])).get(name);

  if (known) {
    return known;
  }

  const { data } = await getApiClientV2().mutate<
    CreateTagMutation,
    CreateTagMutationVariables
  >({
    mutation: CreateTagDocument,
    variables: { tag: name, type: TagType.Article },
  });
  const id = data?.createTag.id;
  if (!id) {
    throw new Error(`Tag «${name}» could not be created`);
  }

  tagIds.set(name.toLowerCase(), id);

  return id;
}

/* ------------------------------------------------------------- the queries */

/**
 * The tag's articles that are pending and have never been published, the
 * soonest first: the ones written for the next issue.
 */
export async function pendingWithTag(
  tag: string,
  now = new Date()
): Promise<RubricArticle[]> {
  const id = (await findTags([tag])).get(tag);

  if (!id) {
    return [];
  }

  const found = await fetchRubric({
    tags: [id],
    pending: true,
    publicationDateFrom: {
      comparison: DateFilterComparison.GreaterThan,
      date: now.toISOString(),
    },
  });

  return found.filter(article => article.status === 'pending');
}

/** The tag's articles that appeared since `since` or are scheduled after it. */
export async function withTagSince(
  tag: string,
  since: Date
): Promise<RubricArticle[]> {
  const id = (await findTags([tag])).get(tag);

  if (!id) {
    return [];
  }

  return fetchRubric({
    tags: [id],
    published: true,
    pending: true,
    publicationDateFrom: {
      comparison: DateFilterComparison.GreaterThanOrEqual,
      date: since.toISOString(),
    },
  });
}

/* ------------------------------------------------------------- the edits */

export function editsOf(article: RubricArticle): RubricEdits {
  return {
    title: article.title,
    preTitle: article.preTitle ?? '',
    body: bodyMarkup(article.blocks.body).join('\n'),
    imageId: article.imageId ?? '',
    caption: article.blocks.imageCaption ?? '',
  };
}

export function sameEdits(a: RubricEdits, b: RubricEdits): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.preTitle.trim() === b.preTitle.trim() &&
    toLines(a.body).join('\n') === toLines(b.body).join('\n') &&
    a.imageId === b.imageId &&
    a.caption.trim() === b.caption.trim()
  );
}

export const isBlank = (edits: RubricEdits) => sameEdits(edits, BLANK_EDITS);

function blocksFor(edits: RubricEdits): BlockContentInput[] {
  const body = toLines(edits.body);

  return [
    {
      title: {
        title: edits.title.trim() || undefined,
        preTitle: edits.preTitle.trim() || undefined,
      },
    },
    ...(edits.imageId ?
      [
        {
          image: {
            imageID: edits.imageId,
            caption: edits.caption.trim() || undefined,
          },
        },
      ]
    : []),
    ...(body.length ?
      [{ richText: { richText: richTextDocument(body) } }]
    : []),
  ];
}

async function publish(id: string, at: string): Promise<void> {
  await getApiClientV2().mutate<
    PublishArticleMutation,
    PublishArticleMutationVariables
  >({ mutation: PublishArticleDocument, variables: { id, publishedAt: at } });
}

/**
 * A new article with the tag, scheduled for `publishAt`: title block, photo
 * and text, as Bajour writes these by hand. No author, no lead, the title as
 * SEO title — the defaults of a new article in the article editor.
 */
export async function createRubricArticle(
  tag: string,
  edits: RubricEdits,
  publishAt: Date
): Promise<RubricArticle> {
  const title = edits.title.trim();

  if (!title) {
    throw new Error('Ohne Titel kann kein Artikel erstellt werden.');
  }

  const tagId = await ensureTag(tag);
  const { data } = await getApiClientV2().mutate<
    CreateArticleMutation,
    CreateArticleMutationVariables
  >({
    mutation: CreateArticleDocument,
    variables: {
      title,
      preTitle: edits.preTitle.trim() || undefined,
      lead: undefined,
      seoTitle: title,
      slug: articleSlug(title, publishAt),
      tagIds: [tagId],
      authors: [],
      properties: [],
      socialMediaAuthorIds: [],
      breaking: false,
      hideAuthor: false,
      hidden: false,
      disableComments: false,
      shared: false,
      canonicalUrl: '',
      likes: 0,
      blocks: blocksFor(edits),
    },
  });
  const id = data?.createArticle.id;
  if (!id) {
    throw new Error('The article could not be created');
  }

  await publish(id, publishAt.toISOString());
  await loadRubricArticles([id], { refresh: true });

  return loaded(id);
}

const imageValue = (id: string) => ({ id }) as FullImageFragment;

/**
 * Writes the edits into the article: its title block, its first image block
 * and its text, every other block and setting as they were. Then publishes the
 * new revision at the time the article was already scheduled for — without
 * that the old pending revision would still go live and the edit stay a draft.
 *
 * The text is replaced only when it was changed: the newsletter's markup has
 * no headings or italics, so a round trip would flatten an article nobody
 * touched.
 */
export async function saveRubricArticle(
  id: string,
  edits: RubricEdits,
  fallbackHour: number = SCHEDULE.rubric
): Promise<RubricArticle> {
  const client = getApiClientV2();
  const before = cache.get(id);
  const { data } = await client.query<ArticleQuery, ArticleQueryVariables>({
    query: ArticleDocument,
    variables: { id },
    fetchPolicy: 'network-only',
  });
  const article = data?.article;
  if (!article) {
    throw new Error(`Article ${id} not found`);
  }
  const latest = article.latest;
  let blocks = latest.blocks.map(
    block => blockForQueryBlock(block) as BlockValue
  );

  const titleAt = blocks.findIndex(
    block => block.type === EditorBlockType.Title
  );

  if (titleAt >= 0) {
    const block = blocks[titleAt] as Extract<
      BlockValue,
      { type: EditorBlockType.Title }
    >;

    blocks[titleAt] = {
      ...block,
      value: {
        ...block.value,
        title: edits.title.trim(),
        preTitle: edits.preTitle.trim(),
      },
    };
  } else {
    blocks.unshift({
      key: 'newsletter-title',
      type: EditorBlockType.Title,
      value: {
        title: edits.title.trim(),
        preTitle: edits.preTitle.trim(),
        lead: '',
      },
    } as BlockValue);
  }

  const imageAt = blocks.findIndex(
    block => block.type === EditorBlockType.Image
  );

  if (edits.imageId) {
    if (imageAt >= 0) {
      const block = blocks[imageAt] as Extract<
        BlockValue,
        { type: EditorBlockType.Image }
      >;

      blocks[imageAt] = {
        ...block,
        value: {
          ...block.value,
          image: imageValue(edits.imageId),
          caption: edits.caption.trim(),
        },
      };
    } else {
      const after =
        blocks.findIndex(block => block.type === EditorBlockType.Title) + 1;

      blocks.splice(after, 0, {
        key: 'newsletter-image',
        type: EditorBlockType.Image,
        value: { image: imageValue(edits.imageId), caption: edits.caption },
      } as BlockValue);
    }
  } else if (imageAt >= 0) {
    blocks = blocks.filter((_, index) => index !== imageAt);
  }

  const bodyBefore = before ? editsOf(before).body : undefined;

  // The edited text takes the place of the first text block; the others go,
  // since it holds all of them now.
  if (bodyBefore === undefined || !sameBody(bodyBefore, edits.body)) {
    const lines = toLines(edits.body);
    const isText = (block: BlockValue) =>
      block.type === EditorBlockType.RichText;
    const first = blocks.findIndex(isText);
    // Typed, or the filter's inferred predicate drops the text member and
    // the new text block could not go back in.
    const kept: BlockValue[] = blocks.filter(block => !isText(block));
    const at =
      first >= 0 ?
        blocks.slice(0, first).filter(block => !isText(block)).length
      : kept.length;

    if (lines.length) {
      kept.splice(at, 0, {
        ...(first >= 0 ? blocks[first] : { key: 'newsletter-text' }),
        type: EditorBlockType.RichText,
        value: {
          ...(first >= 0 ? blocks[first].value : {}),
          richText: richTextDocument(lines),
        },
      } as BlockValue);
    }

    blocks = kept;
  }

  const title = edits.title.trim();
  const revisionImage = latest.image ? edits.imageId || null : null;

  await client.mutate<UpdateArticleMutation, UpdateArticleMutationVariables>({
    mutation: UpdateArticleDocument,
    variables: {
      id,
      title,
      preTitle: edits.preTitle.trim() || null,
      lead: latest.lead,
      seoTitle:
        !latest.seoTitle || latest.seoTitle === latest.title ?
          title
        : latest.seoTitle,
      seoDescription: latest.seoDescription,
      canonicalUrl: latest.canonicalUrl ?? '',
      slug: article.slug,
      paywallId: article.paywallId,
      imageID: revisionImage,
      breaking: latest.breaking,
      hideAuthor: latest.hideAuthor,
      hidden: article.hidden,
      disableComments: article.disableComments,
      shared: article.shared,
      authors: latest.authors.flatMap(({ author, role }) =>
        author ? [{ authorId: author.id, role }] : []
      ),
      socialMediaAuthorIds: latest.socialMediaAuthors.map(({ id }) => id),
      socialMediaTitle: latest.socialMediaTitle,
      socialMediaDescription: latest.socialMediaDescription,
      socialMediaImageID: latest.socialMediaImage?.id ?? null,
      properties: latest.properties.map(({ key, value, public: open }) => ({
        key,
        value,
        public: open,
      })),
      tagIds: article.tags.map(({ id }) => id),
      blocks: blocks.map(mapBlockValueToBlockInput),
    },
  });

  await publish(
    id,
    article.pending?.publishedAt ??
      article.published?.publishedAt ??
      nextAt(fallbackHour).toISOString()
  );
  await loadRubricArticles([id], { refresh: true });

  return loaded(id);
}

const sameBody = (a: string, b: string) =>
  toLines(a).join('\n') === toLines(b).join('\n');

/* ------------------------------------------------------------ Kurz-News */

const EMOJI =
  /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier})*)\s*/u;

/** «🏙️ Neues Basel Haus» → the emoji and the words, either possibly empty. */
export function splitEmoji(text: string): { emoji: string; rest: string } {
  const match = text.trim().match(EMOJI);

  return match ?
      { emoji: match[1], rest: text.trim().slice(match[0].length) }
    : { emoji: '', rest: text.trim() };
}

/** A Kurz-News article as the newsletter's own copy of it. */
export function newsItemOf(article: RubricArticle): NewsItem {
  const { emoji, rest } = splitEmoji(article.title);
  const text = bodyMarkup(article.blocks.body);

  return {
    articleId: article.id,
    emoji,
    title: rest.replace(/:\s*$/, ''),
    text: text.length ? text : toLines(article.lead ?? ''),
  };
}

/** The Kurz-News since the last issue went out, oldest first. */
export async function loadShortNews(now = new Date()): Promise<NewsItem[]> {
  const found = await withTagSince(
    theme.shortNews.tag,
    lastAt(SCHEDULE.since, now)
  );

  return found.map(newsItemOf);
}

/**
 * A Kurz-News written in the issue, as an article of its own: title and text,
 * no photo, on the homepage at 4 in the morning. The issue keeps its own copy.
 */
export async function createShortNewsArticle(item: {
  emoji: string;
  title: string;
  text: string[];
}): Promise<RubricArticle> {
  return createRubricArticle(
    theme.shortNews.tag,
    {
      ...BLANK_EDITS,
      title: item.title.trim().replace(/:\s*$/, ''),
      body: item.text.join('\n'),
    },
    nextAt(SCHEDULE.shortNews)
  );
}

/* ------------------------------------------------------ Frage des Tages */

export interface QuestionContent {
  articleId: string;
  pollId: string;
  url: string;
  /**
   * The article's own image: the question as a graphic, which the mail shows
   * linked in place of the question line. Empty when the article has none.
   */
  imageId: string;
  question: string;
  intro: string[];
  answers: QuestionAnswer[];
}

/**
 * The newest «Frage des Tages» since the last issue, if one was made: the
 * article with a poll in its blocks. Null when there is none, which is the
 * case the block shows a note for rather than yesterday's question.
 */
export async function loadQuestion(
  now = new Date()
): Promise<QuestionContent | null> {
  const ids = [...(await findTags([...theme.question.tags])).values()];

  if (!ids.length) {
    return null;
  }

  const { data } = await getApiClientV2().query<
    NewsletterQuestionArticlesQuery,
    NewsletterQuestionArticlesQueryVariables
  >({
    query: NewsletterQuestionArticlesDocument,
    variables: {
      filter: {
        tags: ids,
        published: true,
        pending: true,
        publicationDateFrom: {
          comparison: DateFilterComparison.GreaterThanOrEqual,
          date: lastAt(SCHEDULE.since, now).toISOString(),
        },
      },
    },
    fetchPolicy: 'network-only',
  });

  for (const node of data?.articles.nodes ?? []) {
    const poll = node.latest.blocks.flatMap(block =>
      block.__typename === 'PollBlock' && block.poll ? [block.poll] : []
    )[0];

    if (poll) {
      const image = node.latest.image;

      // The block's image field and the canvas read the picture from here.
      if (image) {
        rememberImages([image]);
      }

      return {
        articleId: node.id,
        pollId: poll.id,
        url: node.url,
        imageId: image?.id ?? '',
        question: poll.question?.trim() || node.latest.title?.trim() || '',
        intro: bodyMarkup(richTextBody([poll.infoText])),
        answers: poll.answers.map(({ id, answer }) => ({
          id,
          label: answer?.trim() ?? '',
        })),
      };
    }
  }

  return null;
}
