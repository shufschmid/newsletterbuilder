/**
 * Fills teaser blocks from the CMS.
 *
 * A teaser stores an article id and nothing else, so this is the only place a
 * headline, kicker, lead, link or image enters the newsletter. That is what
 * keeps the project's standing rule intact — the issue is written from the
 * wepublish API, never from what the browser posted — and it means the text
 * cannot drift from the article it came from, because no copy of it is kept.
 *
 * Runs on the server before rendering, and in the editor canvas against the
 * article list already loaded there, so both draw the same thing.
 *
 * Images work the same way: an image or panel block stores the id of an image
 * in the media library, and `resolveImages` fills in its URL.
 */
import type { BodyParagraph } from './article-body';
import { resolveBodyLinks } from './article-body';
import type { NewsletterBlock, Teaser } from './blocks';
import { shownDailyArticles } from './blocks';
import { theme } from './theme';
import type { NewsletterDocument } from './document';

/** The article fields a teaser shows. Structurally matched by `Article`. */
export interface ArticleSource {
  id: string;
  title: string;
  lead: string | null;
  url: string;
  preTitle: string | null;
  imageUrl: string | null;
  /** The image's credit; only the «Basler*in des Tages» card shows it. */
  imageSource?: string | null;
  /**
   * What only the «Basler*in des Tages» card reads, from the article's
   * displayed blocks. Loaded for the articles such a card shows, absent
   * everywhere else.
   */
  blocks?: ArticleBlocksContent;
}

/** An article's own text and first photo, as its blocks hold them. */
export interface ArticleBlocksContent {
  /** The rich-text blocks' paragraphs, in order (see `richTextBody`). */
  body: BodyParagraph[];
  /** The first image block's image, ready to use, and its credit. */
  imageUrl: string | null;
  imageSource: string | null;
  /** That image block's caption. */
  imageCaption?: string | null;
}

/**
 * The site's kicker is `preTitle`; everything else maps across directly. The
 * image URL arrives ready to use: the server asks the media server for a format
 * Outlook can read (see `NewsletterRenderService`), the editor canvas for
 * whatever the browser draws.
 */
export function teaserFromArticle(article: ArticleSource): Teaser {
  return {
    kicker: article.preTitle ?? undefined,
    title: article.title,
    lead: article.lead ?? '',
    url: article.url,
    imageUrl: article.imageUrl ?? undefined,
    imageSource: article.imageSource?.trim() || undefined,
  };
}

/**
 * The «Basler*in des Tages» card's view of an article: the teaser fields,
 * plus the text and photo from its blocks.
 *
 * The article's own image wins over the first image block, with the credit of
 * whichever is shown. The body stays empty when the blocks have no text, and
 * the card falls back to the lead.
 */
export function portraitFromArticle(article: ArticleSource): Teaser {
  const teaser = teaserFromArticle(article);
  const blocks = article.blocks;

  if (!blocks) {
    return teaser;
  }

  const image =
    teaser.imageUrl ?
      { imageUrl: teaser.imageUrl, imageSource: teaser.imageSource }
    : {
        imageUrl: blocks.imageUrl ?? undefined,
        imageSource: blocks.imageSource?.trim() || undefined,
        imageCaption: blocks.imageCaption?.trim() || undefined,
      };

  return {
    ...teaser,
    ...image,
    body: resolveBodyLinks(blocks.body, article.url),
  };
}

/**
 * The blocks that show an article: teasers, and the rubric cards the
 * newsletter writes itself — «Basler*in des Tages» and «Das Nützliche zum
 * Schluss».
 */
type ArticleBlock = Extract<
  NewsletterBlock,
  { type: 'teaser' | 'portrait' | 'useful' }
>;

type RubricBlock = Extract<NewsletterBlock, { type: 'portrait' | 'useful' }>;

function isArticleBlock(block: NewsletterBlock): block is ArticleBlock {
  return (
    block.type === 'teaser' ||
    block.type === 'portrait' ||
    block.type === 'useful'
  );
}

export function isRubricBlock(block: NewsletterBlock): block is RubricBlock {
  return block.type === 'portrait' || block.type === 'useful';
}

/**
 * The articles the rubric cards show. Their text and photo are in the
 * article's blocks, and they are read pending or published: these articles
 * are written for the issue and usually go live with it.
 */
export function rubricIdsIn(document: NewsletterDocument): string[] {
  return [
    ...new Set(
      document.blocks.flatMap(block =>
        isRubricBlock(block) ? [block.articleId] : []
      )
    ),
  ];
}

/**
 * The articles «Bajour-Artikel des Tages» shows. Read pending or published:
 * the list holds what goes live before the issue does, and it is sent to
 * Mailchimp the evening before.
 */
export function dailyIdsIn(document: NewsletterDocument): string[] {
  return [
    ...new Set(
      document.blocks.flatMap(block =>
        block.type === 'dailyArticles' ?
          shownDailyArticles(block).map(({ articleId }) => articleId)
        : []
      )
    ),
  ];
}

export interface ResolvedDocument {
  document: NewsletterDocument;
  /** Article ids the CMS did not return — deleted, unpublished, or mistyped. */
  missing: string[];
}

export function resolveTeasers(
  document: NewsletterDocument,
  articles: Map<string, ArticleSource>
): ResolvedDocument {
  const missing: string[] = [];

  const blocks = document.blocks.map((block): NewsletterBlock => {
    // A hidden card is not in the mail, so it is neither loaded nor missed.
    if (block.type === 'dailyArticles') {
      return {
        ...block,
        articles: block.articles.map(entry => {
          if (entry.hidden || !entry.articleId.trim()) {
            return { ...entry, teaser: undefined };
          }

          const article = articles.get(entry.articleId);

          if (!article) {
            missing.push(entry.articleId);
          }

          return {
            ...entry,
            teaser: article ? teaserFromArticle(article) : undefined,
          };
        }),
      };
    }

    if (!isArticleBlock(block)) {
      return block;
    }

    const article = articles.get(block.articleId);

    if (!article) {
      missing.push(block.articleId);

      return { ...block, teaser: undefined };
    }

    return {
      ...block,
      teaser:
        isRubricBlock(block) ?
          portraitFromArticle(article)
        : teaserFromArticle(article),
    };
  });

  return { document: { ...document, blocks }, missing };
}

/** Every article a document needs loading, in document order. */
export function articleIdsIn(document: NewsletterDocument): string[] {
  return document.blocks.flatMap(block =>
    isArticleBlock(block) ? [block.articleId]
    : block.type === 'dailyArticles' ?
      shownDailyArticles(block).map(({ articleId }) => articleId)
    : []
  );
}

/** A card of «Bajour-Artikel des Tages» is at most half the column wide. */
const DAILY_IMAGE_WIDTH = Math.ceil(
  (theme.contentWidth - theme.dailyArticles.gap) / 2
);

/**
 * The widest each article's image is drawn, in CSS pixels. A teaser draws it in
 * the 180px column, the «Basler*in des Tages» card across the whole column, so
 * an article shown in both is asked for at the larger size.
 */
export function articleImageWidths(
  document: NewsletterDocument
): Map<string, number> {
  const widest = new Map<string, number>();

  for (const block of document.blocks) {
    if (block.type === 'dailyArticles') {
      for (const { articleId } of shownDailyArticles(block)) {
        widest.set(
          articleId,
          Math.max(widest.get(articleId) ?? 0, DAILY_IMAGE_WIDTH)
        );
      }
    }

    if (isArticleBlock(block)) {
      const width =
        isRubricBlock(block) ? theme.contentWidth : theme.bigTeaser.imageWidth;

      widest.set(
        block.articleId,
        Math.max(widest.get(block.articleId) ?? 0, width)
      );
    }
  }

  return widest;
}

/**
 * The width a block draws its image at. A big teaser and a panel put it in a
 * column of `theme.bigTeaser.imageWidth`; an image block and the «Frage des
 * Tages» span at most the whole content column.
 */
function renderedWidth(block: NewsletterBlock): number {
  return block.type === 'image' || block.type === 'question' ?
      theme.contentWidth
    : theme.bigTeaser.imageWidth;
}

function imageIdOf(block: NewsletterBlock): string | undefined {
  return (
      block.type === 'image' ||
        block.type === 'panel' ||
        block.type === 'question'
    ) ?
      block.imageId
    : undefined;
}

export interface DocumentImage {
  id: string;
  /** The widest the document ever draws it, in CSS pixels. */
  renderedWidth: number;
}

/**
 * Every media-library image the document shows, deduplicated. An image used
 * twice keeps the larger of its widths, so the file asked for is never smaller
 * than the place it renders biggest.
 */
export function imagesIn(document: NewsletterDocument): DocumentImage[] {
  const widest = new Map<string, number>();

  for (const block of document.blocks) {
    const id = imageIdOf(block);

    if (id) {
      widest.set(id, Math.max(widest.get(id) ?? 0, renderedWidth(block)));
    }
  }

  return [...widest].map(([id, width]) => ({ id, renderedWidth: width }));
}

/**
 * Points every image, panel and question block at the URL of its image. An id the map
 * does not know — the image was deleted from the media library — leaves the
 * block without one, which renders as no image at all.
 */
export function resolveImages(
  document: NewsletterDocument,
  urls: Map<string, string>
): NewsletterDocument {
  const blocks = document.blocks.map((block): NewsletterBlock => {
    if (block.type === 'image' && block.imageId) {
      return { ...block, src: urls.get(block.imageId) };
    }

    if (
      (block.type === 'panel' || block.type === 'question') &&
      block.imageId
    ) {
      return { ...block, imageUrl: urls.get(block.imageId) };
    }

    return block;
  });

  return { ...document, blocks };
}
