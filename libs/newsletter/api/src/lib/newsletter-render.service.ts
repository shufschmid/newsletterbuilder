import { Injectable } from '@nestjs/common';
import { Image, Prisma, PrismaClient } from '@prisma/client';
import {
  displayedBlocks,
  TimedBlock,
} from '@wepublish/block-content/api/timing';
import { MediaAdapter } from '@wepublish/image/api';
import type { OutputFormat } from '@wepublish/media-transform-guard';
import { URLAdapter } from '@wepublish/nest-modules';
import {
  ArticleBlocksContent,
  ArticleSource,
  articleImageWidths,
  dailyIdsIn,
  imagesIn,
  NewsletterDocument,
  rubricIdsIn,
  resolveImages,
  resolveTeasers,
  richTextBody,
  theme,
} from '@wepublish/newsletter/email';
import { renderNewsletter } from '@wepublish/newsletter/email/render';

/**
 * Widths the media server allows (`validateImageDimension`), ascending. An image
 * is asked for at the first one at least twice as wide as it is drawn, so it
 * stays sharp on a high-density screen and Outlook scales down rather than up.
 */
const IMAGE_WIDTHS = [500, 1500];

const imageWidth = (renderedWidth: number) =>
  IMAGE_WIDTHS.find(width => width >= renderedWidth * 2) ??
  IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];

/**
 * Outlook on Windows renders through Word, which cannot decode the WebP the
 * media server serves by default: every image would be an empty frame. PNG and
 * GIF are kept so a transparent logo stays transparent and an animated advert
 * stays animated; everything else becomes JPEG.
 */
const imageFormat = (image: Image): OutputFormat =>
  image.format === 'png' || image.format === 'gif' ? image.format : 'jpeg';

/** A stored article block, as far as the rubric cards read one. */
type StoredBlock = TimedBlock & {
  type?: unknown;
  richText?: unknown;
  imageID?: unknown;
  caption?: unknown;
};

/**
 * The blocks a reader of the article sees right now: a disabled block, or
 * one outside its timing window, is left out of the card as it is out of the
 * page.
 */
function shownBlocks(blocks: Prisma.JsonValue, now: Date): StoredBlock[] {
  if (!Array.isArray(blocks)) {
    return [];
  }

  const stored = blocks.filter(
    (block): block is Prisma.JsonObject =>
      !!block && typeof block === 'object' && !Array.isArray(block)
  ) as StoredBlock[];

  return displayedBlocks(stored, now);
}

/** What the card needs from the blocks, before any image is looked up. */
interface PortraitBlocks {
  body: ArticleBlocksContent['body'];
  /**
   * Every image block's image and caption, in order. The card shows the first
   * that still exists, as the editor does: GraphQL answers a deleted image
   * with null and the canvas moves on to the next block.
   */
  images: { id: string; caption: string | null }[];
}

function portraitBlocks(blocks: Prisma.JsonValue, now: Date): PortraitBlocks {
  const shown = shownBlocks(blocks, now);

  return {
    body: richTextBody(
      shown
        .filter(block => block.type === 'richText')
        .map(block => block.richText)
    ),
    images: shown.flatMap(block =>
      (
        block.type === 'image' &&
        typeof block.imageID === 'string' &&
        block.imageID
      ) ?
        [
          {
            id: block.imageID,
            caption:
              typeof block.caption === 'string' ?
                block.caption.trim() || null
              : null,
          },
        ]
      : []
    ),
  };
}

@Injectable()
export class NewsletterRenderService {
  constructor(
    private prisma: PrismaClient,
    private media: MediaAdapter,
    private urls: URLAdapter
  ) {}

  private imageURL(image: Image, renderedWidth: number) {
    return this.media.getImageURL(image, {
      width: String(imageWidth(renderedWidth)),
      format: imageFormat(image),
    });
  }

  /**
   * The published revision for a teaser, as on the website: a teaser for a
   * draft would link readers to a page that does not exist yet.
   *
   * The rubric cards read the pending revision first. Their articles are
   * written in the newsletter editor the day before and scheduled for the
   * morning the issue goes out, so before then they are pending — and a
   * pending correction of one already live is what the issue should carry.
   * «Bajour-Artikel des Tages» reads them the same way: its list holds what
   * goes live before the issue, which is sent the evening before.
   */
  private async loadArticles(
    widths: Map<string, number>,
    rubricIds: string[],
    dailyIds: string[] = []
  ) {
    const found = new Map<string, ArticleSource>();
    const scheduled = [...new Set([...rubricIds, ...dailyIds])];

    if (!widths.size) {
      return found;
    }

    const now = new Date();
    const revisionInclude = {
      include: { articleRevision: { include: { image: true } } },
    } as const;
    const articles = await this.prisma.article.findMany({
      where: {
        id: { in: [...widths.keys()] },
        OR: [{ publishedAt: { lte: now } }, { id: { in: scheduled } }],
      },
      include: {
        ArticleRevisionPublished: revisionInclude,
        ArticleRevisionPending: revisionInclude,
      },
    });

    const revisionOf = (article: (typeof articles)[number]) =>
      scheduled.includes(article.id) ?
        (article.ArticleRevisionPending?.articleRevision ??
        article.ArticleRevisionPublished?.articleRevision)
      : article.ArticleRevisionPublished?.articleRevision;

    const portraits = new Map<string, PortraitBlocks>();

    for (const article of articles) {
      const revision = revisionOf(article);

      if (revision && rubricIds.includes(article.id)) {
        const blocks = portraitBlocks(revision.blocks, now);

        // The article's own image wins (`portraitFromArticle`), so the block's
        // is not even looked up then.
        portraits.set(
          article.id,
          revision.image ? { ...blocks, images: [] } : blocks
        );
      }
    }

    const blockImages = await this.loadBlockImages(portraits);

    for (const article of articles) {
      const revision = revisionOf(article);
      const title = revision?.title?.trim();

      if (!revision || !title) {
        continue;
      }

      const portrait = portraits.get(article.id);
      const shown = portrait?.images.find(({ id }) => blockImages.has(id));
      const blockImage = shown ? blockImages.get(shown.id) : undefined;

      found.set(article.id, {
        id: article.id,
        title,
        preTitle: revision.preTitle?.trim() || null,
        lead: revision.lead?.trim() || null,
        url: await this.urls.getArticleUrl(article),
        imageUrl:
          revision.image ?
            await this.imageURL(
              revision.image,
              widths.get(article.id) ?? theme.bigTeaser.imageWidth
            )
          : null,
        imageSource: revision.image?.source?.trim() || null,
        ...(portrait ?
          {
            blocks: {
              body: portrait.body,
              imageUrl:
                blockImage ?
                  await this.imageURL(blockImage, theme.contentWidth)
                : null,
              imageSource: blockImage?.source?.trim() || null,
              imageCaption: shown?.caption ?? null,
            },
          }
        : {}),
      });
    }

    return found;
  }

  /**
   * The photos of the cards' articles that have one only in an image block.
   * One query for all of them, and none when every card's article has its
   * own image or no card is in the issue.
   */
  private async loadBlockImages(portraits: Map<string, PortraitBlocks>) {
    const ids = [
      ...new Set(
        [...portraits.values()].flatMap(({ images }) =>
          images.map(({ id }) => id)
        )
      ),
    ];
    const byId = new Map<string, Image>();

    if (!ids.length) {
      return byId;
    }

    for (const image of await this.prisma.image.findMany({
      where: { id: { in: ids } },
    })) {
      byId.set(image.id, image);
    }

    return byId;
  }

  private async loadImages(document: NewsletterDocument) {
    const wanted = imagesIn(document);
    const urls = new Map<string, string>();

    if (!wanted.length) {
      return urls;
    }

    const images = await this.prisma.image.findMany({
      where: { id: { in: wanted.map(({ id }) => id) } },
    });

    for (const { id, renderedWidth } of wanted) {
      const image = images.find(candidate => candidate.id === id);

      if (image) {
        urls.set(id, await this.imageURL(image, renderedWidth));
      }
    }

    return urls;
  }

  /**
   * Fills every teaser and image from the database. One query for the articles
   * and one for the images, not one per block — a full issue has around forty
   * teasers. A «Basler*in des Tages» card whose article has its photo only in
   * an image block adds one more, for those photos.
   */
  async resolve(document: NewsletterDocument) {
    const [articles, images] = await Promise.all([
      this.loadArticles(
        articleImageWidths(document),
        rubricIdsIn(document),
        dailyIdsIn(document)
      ),
      this.loadImages(document),
    ]);
    const resolved = resolveTeasers(document, articles);

    return {
      document: resolveImages(resolved.document, images),
      missing: resolved.missing,
    };
  }

  async render(document: NewsletterDocument) {
    const resolved = await this.resolve(document);

    return {
      html: await renderNewsletter(resolved.document),
      document: resolved.document,
      missing: resolved.missing,
    };
  }
}
