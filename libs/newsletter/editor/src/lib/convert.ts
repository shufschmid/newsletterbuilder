/**
 * Translates between Puck's editor data and the stored newsletter document.
 *
 * The two shapes are close but not identical, and the difference is deliberate:
 * Puck's array fields hold objects rather than strings, which would make a
 * paragraph list awkward to type into. Prose is edited as one textarea and split
 * on newlines here, so `- ` bullet lines and `[Text](url)` links stay easy to
 * write. See `inline.tsx` in `@wepublish/newsletter/email` for what that markup
 * supports.
 *
 * The email renderer never sees Puck's shape — the document stored in the
 * database is the one `parseDocument` validates and `renderBlock` draws.
 */
import type { Data } from '@puckeditor/core';
import type {
  AdContent,
  CommunityBox,
  Gutter,
  MergeCondition,
  NewsletterBlock,
  NewsletterDocument,
} from '@wepublish/newsletter/email';
import {
  BLANK_FOOTER,
  crestRatio,
  DEFAULT_FOOTER_LEGAL,
  DEFAULT_GUTTER,
} from '@wepublish/newsletter/email';
import { lookupArticle } from './articles';
import { knownCrestSize, toZips } from './community';
import { NO_CONDITION } from './condition-field';
import { fromLines, toLines } from './lines';
import { editsOf, lookupRubric } from './rubric-articles';
import { kindForLogo } from './weather';

export type { NewsletterDocument };
export { toLines };

/** Blank optional fields come back from Puck as `''`; the document wants them gone. */
const clean = (value: unknown): string | undefined => {
  const text = typeof value === 'string' ? value.trim() : '';

  return text === '' ? undefined : text;
};

export type Props = Record<string, unknown>;

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/** Anything else becomes `undefined`, so `renderBlock` applies the block default. */
const toGutter = (value: unknown): Gutter | undefined =>
  value === 'article' || value === 'intro' || value === 'none' ?
    value
  : undefined;

/**
 * The dynamic-content row, as a stored condition.
 *
 * Half-filled means *no* condition rather than a broken one: the row is two
 * dropdowns and a value, so "field chosen, value not chosen yet" is a state an
 * editor passes through on the way to every condition they set. Dropping it here
 * keeps the document free of a condition that `conditionTags` would ignore
 * anyway — and it is what `parseDocument` does with one that arrives regardless.
 *
 * `kind` is narrowed rather than trusted: it decides which tag the condition is
 * written into, and anything but `interest` means the `IF` form.
 */
const toCondition = (value: unknown): MergeCondition | undefined => {
  const raw = value as Partial<MergeCondition> | undefined;
  const field = clean(raw?.field);
  const compared = clean(raw?.value);

  return field && compared ?
      {
        kind: raw?.kind === 'interest' ? 'interest' : 'field',
        field,
        operator: raw?.operator === 'not' ? 'not' : 'is',
        value: compared,
      }
    : undefined;
};

/**
 * Also used by the Puck config to draw a block from the props being edited.
 *
 * Every block carries the same `Einzug` and the same condition, so both are
 * attached here rather than in each branch of the switch below. The footer has
 * no condition field — see `config.tsx` — so `props.condition` is absent there
 * and this leaves it that way; `parseDocument` refuses one that arrives anyway.
 */
export function toBlock(
  type: string,
  props: Props
): NewsletterBlock | undefined {
  const block = toBlockBody(type, props);

  return (
    block && {
      ...block,
      gutter: toGutter(props.gutter),
      condition: toCondition(props.condition),
    }
  );
}

function toBlockBody(type: string, props: Props): NewsletterBlock | undefined {
  switch (type) {
    case 'rubric':
      return { type, name: str(props.name) };
    case 'heading':
      return { type, text: str(props.text) };
    case 'meta':
      return { type, left: str(props.left), right: str(props.right) };
    case 'divider':
      return { type };
    case 'button':
      return { type, label: str(props.label), href: str(props.href) };
    case 'text':
      return { type, paragraphs: toLines(props.body) };
    case 'footer':
      // `legal` is always written, never left absent: the field showed the
      // editor whatever it was going to render, so storing "use the default"
      // after they have looked at it would let a later change to
      // `DEFAULT_FOOTER_LEGAL` silently rewrite an issue that was already
      // approved.
      return {
        type,
        title: str(props.title),
        lines: toLines(props.lines),
        legal: toLines(props.legal),
      };
    case 'image':
      return {
        type,
        imageId: clean(props.imageId),
        alt: str(props.alt),
        href: clean(props.href),
        caption: clean(props.caption),
      };
    case 'panel': {
      const label = clean(props.linkLabel);
      const href = clean(props.linkHref);

      return {
        type,
        title: str(props.title),
        paragraphs: toLines(props.body),
        imageId: clean(props.imageId),
        // Both halves or neither — a label with no target renders as dead text.
        link: label && href ? { label, href } : undefined,
      };
    }
    case 'teaser': {
      // The picker hands back the whole article; only its id is kept. Headline,
      // kicker, lead, link and image come from the CMS at render time, so there
      // is nothing here for an editor to type over or for time to make stale.
      const article = props.article as { id?: unknown } | undefined;
      const articleId = clean(article?.id);

      // A teaser dropped in but never pointed at an article cannot be stored;
      // dropping the block keeps the save working and the empty slot visibly
      // disappears rather than failing the whole document.
      return articleId ?
          {
            type,
            variant: props.variant === 'short' ? 'short' : 'big',
            articleId,
          }
        : undefined;
    }
    case 'portrait':
    case 'useful': {
      // Only the id is stored: the text and photo are the article's, and an
      // edit made in the block is written into the article, not here. A card
      // whose article is not created yet is a placeholder, left out of the
      // save rather than failing it.
      const article = props.article as { id?: unknown } | undefined;
      const articleId = clean(article?.id);

      if (!articleId) {
        return undefined;
      }

      return type === 'useful' ?
          { type, articleId, cta: str(props.cta) }
        : { type, articleId };
    }
    case 'shortNews':
      return {
        type,
        title: str(props.title),
        items: asItems(props.items).map(item => ({
          articleId: clean(item.articleId),
          hidden: item.hidden === true ? true : undefined,
          emoji: str(item.emoji).trim(),
          title: str(item.title).trim(),
          text: toLines(item.text),
        })),
      };
    case 'weatherLogo': {
      const href = clean(props.href);
      const weather = clean(props.weather);
      const day = clean(props.day);

      return {
        type,
        imageUrl: str(props.imageUrl).trim(),
        alt: str(props.alt).trim(),
        ...(href ? { href } : {}),
        ...(weather ? { weather } : {}),
        ...(day ? { day } : {}),
      };
    }
    case 'greeting': {
      const imageUrl = clean(props.imageUrl);
      const authorUrl = clean(props.authorUrl);

      return {
        type,
        author: str(props.author).trim(),
        ...(imageUrl ? { imageUrl } : {}),
        ...(authorUrl ? { authorUrl } : {}),
        text: toLines(props.text),
      };
    }
    // Kept when empty: a list put together before the day's first article
    // must survive the save, and the renderer leaves an empty one out.
    case 'dailyArticles': {
      const day = clean(props.day);

      return {
        type,
        title: str(props.title),
        articles: asItems(props.articles).flatMap(entry => {
          const articleId = clean(entry.articleId);

          return articleId ?
              [
                {
                  articleId,
                  ...(entry.hidden === true ? { hidden: true } : {}),
                },
              ]
            : [];
        }),
        ...(day ? { day } : {}),
      };
    }
    case 'question': {
      const articleId = clean(props.articleId);
      const pollId = clean(props.pollId);
      const url = clean(props.url);

      // Nothing found since the morning: there is no question to send.
      if (!articleId || !pollId || !url) {
        return undefined;
      }

      return {
        type,
        articleId,
        pollId,
        url,
        imageId: clean(props.imageId),
        title: str(props.title),
        question: str(props.question).trim(),
        intro: toLines(props.intro),
        answers: asItems(props.answers).flatMap(answer => {
          const id = clean(answer.id);

          return id ? [{ id, label: str(answer.label).trim() }] : [];
        }),
        cta: str(props.cta),
      };
    }
    case 'community':
      return {
        type,
        title: str(props.title),
        field: str(props.field).trim(),
        collapsed: props.collapsed === true ? true : undefined,
        boxes: asItems(props.boxes).map(box => {
          const label = str(box.label).trim();
          const zips = toZips(box.zips);
          const crestUrl = clean(box.crestUrl);
          // As an ad's picture: the size belongs to the crest it was read
          // from. Not stored yet, it may have been measured since the block
          // last resolved — the measurement is taken then, never awaited.
          const size =
            crestUrl === undefined ? undefined
            : str(box.crestSizedFor) === crestUrl ?
              { width: toSize(box.crestWidth), height: toSize(box.crestHeight) }
            : (knownCrestSize(crestUrl) ?? undefined);

          // Heading and the crest's link stay as written, empty too: the
          // mail derives them from the name when it is drawn
          // (`CommunityBoxView`), so a renamed box follows its name.
          return {
            label,
            zips,
            title: str(box.title).trim(),
            text: toLines(box.text),
            color: toColor(box.color),
            crestUrl,
            ...crestRatio(size?.width, size?.height),
            href: clean(box.href),
            gemeinde: clean(box.gemeinde),
            sources: asSources(box.sources),
            emoji: clean(box.emoji),
          };
        }),
      };
    // Kept when empty: an empty ad is a free place, which `adShown` keeps
    // out of the mail but the canvas shows, for loading or filling in.
    case 'ad': {
      const label = str(props.linkLabel).trim();
      const href = clean(props.linkHref);
      const imageUrl = clean(props.imageUrl);
      // The size belongs to the picture it was read from: an address typed
      // over by hand would otherwise go out with the old picture's height.
      const sized =
        imageUrl !== undefined && str(props.imageSizedFor) === imageUrl;

      const bookingId = clean(props.bookingId);
      const filled = Boolean(
        str(props.title).trim() || imageUrl || toLines(props.text).length
      );

      return {
        type,
        bookingId,
        version: clean(props.version),
        day: clean(props.day),
        label: str(props.label).trim(),
        sponsor: str(props.sponsor).trim(),
        background: toColor(props.background),
        imageUrl,
        imageWidth: sized ? toSize(props.imageWidth) : undefined,
        imageHeight: sized ? toSize(props.imageHeight) : undefined,
        alt: str(props.alt).trim().slice(0, MAX_ALT),
        credit: str(props.credit).trim(),
        href: clean(props.href),
        title: str(props.title),
        text: toLines(props.text),
        link: href ? { label, href } : undefined,
        // Only while it still applies: an empty place, or a booking whose
        // picture is missing. Filled in by hand or given a picture, it goes.
        notice:
          !filled || (bookingId && !imageUrl) ? clean(props.notice) : undefined,
      };
    }
    // Kept with no text or condition yet, so a block placed before Sokrates
    // has written survives the save; `questionResultShown` keeps it out of
    // the mail until both are there, never sending it to the whole audience.
    case 'questionResult':
      return {
        type,
        title: str(props.title),
        imageUrl: clean(props.imageUrl),
        imageWidth: toSize(props.imageWidth),
        imageHeight: toSize(props.imageHeight),
        alt: str(props.alt).trim().slice(0, MAX_ALT),
        url: clean(props.url),
        text: toLines(props.text),
        date: clean(props.date),
      };
    default:
      // A component Puck knows about but this function does not would otherwise
      // vanish silently on the next save.
      return undefined;
  }
}

/** What `parseDocument` accepts for an image's alt text. */
const MAX_ALT = 500;

/** A picture's stored size: a positive whole number, or nothing. */
const toSize = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ?
    value
  : undefined;

/** The Dorfkönig reports behind a box, as far as they are well-formed. */
const asSources = (value: unknown) => {
  const sources = asItems(value).flatMap(source => {
    const id =
      typeof source.id === 'number' ? String(source.id) : clean(source.id);

    return id ? [{ id, status: str(source.status).trim() }] : [];
  });

  return sources.length ? sources : undefined;
};

/** An array field's items; anything that is not an object is skipped. */
const asItems = (value: unknown): Props[] =>
  Array.isArray(value) ?
    value.filter(
      (item): item is Props =>
        typeof item === 'object' && item !== null && !Array.isArray(item)
    )
  : [];

/**
 * The article's own text and photo as the block's edit fields. Read from the
 * cache the editor filled before converting; `syncedFor` tells the block's
 * `resolveData` they are already in, so opening an issue is not an edit.
 */
export function rubricEditProps(articleId: string | undefined): Props {
  const article = lookupRubric(articleId);

  return article ? { ...editsOf(article), syncedFor: article.id } : {};
}

/**
 * The radio needs a value to show, so a block with no stored `Einzug` gets the
 * one `renderBlock` would have used.
 *
 * The condition row is likewise always given an object, because its three
 * controls read from one: `NO_CONDITION` is the empty one, and a block that
 * stores none opens on "Immer anzeigen". The footer gets no such prop — it is
 * the one block with no condition field, and a prop with no field to render it
 * would ride along through every save.
 */
function toProps(block: NewsletterBlock, index: number): Props {
  return {
    ...toFieldProps(block, index),
    gutter: block.gutter ?? DEFAULT_GUTTER[block.type],
    ...(block.type === 'footer' ?
      {}
    : { condition: block.condition ?? NO_CONDITION }),
  };
}

function toFieldProps(block: NewsletterBlock, index: number): Props {
  const id = `${block.type}-${index}`;

  switch (block.type) {
    case 'rubric':
      return { id, name: block.name };
    case 'heading':
      return { id, text: block.text };
    case 'meta':
      return { id, left: block.left, right: block.right };
    case 'divider':
      return { id };
    case 'button':
      return { id, label: block.label, href: block.href };
    case 'text':
      return { id, body: fromLines(block.paragraphs) };
    case 'footer':
      return {
        id,
        title: block.title,
        lines: fromLines(block.lines),
        // What `NewsletterFooter` would draw, so the field opens on the notice
        // the issue actually carries rather than on an empty box.
        legal: fromLines(block.legal ?? DEFAULT_FOOTER_LEGAL),
      };
    case 'image':
      return {
        id,
        imageId: block.imageId ?? '',
        alt: block.alt,
        href: block.href ?? '',
        caption: block.caption ?? '',
      };
    case 'panel':
      return {
        id,
        title: block.title,
        body: fromLines(block.paragraphs),
        imageId: block.imageId ?? '',
        linkLabel: block.link?.label ?? '',
        linkHref: block.link?.href ?? '',
      };
    case 'teaser':
      return {
        id,
        variant: block.variant,
        // The title is read from the cached article list, not from the block:
        // a stored teaser carries the id alone, so the picker's chip would name
        // a block `xk3f…` while the canvas beside it shows the headline.
        // `toPuckData` runs after `loadArticles`, so the cache is warm; an
        // article the CMS no longer returns keeps the id, which is what the
        // canvas's "konnte nicht geladen werden" note names too.
        article: {
          id: block.articleId,
          title: lookupArticle(block.articleId)?.title || block.articleId,
        },
      };
    case 'portrait':
    case 'useful':
      return {
        id,
        article: {
          id: block.articleId,
          title: lookupRubric(block.articleId)?.title || block.articleId,
        },
        ...rubricEditProps(block.articleId),
        ...(block.type === 'useful' ? { cta: block.cta } : {}),
      };
    case 'shortNews':
      return {
        id,
        title: block.title,
        items: block.items.map(item => ({
          articleId: item.articleId ?? '',
          hidden: item.hidden === true,
          emoji: item.emoji,
          title: item.title,
          text: fromLines(item.text),
        })),
      };
    case 'weatherLogo':
      return {
        id,
        kind: kindForLogo(block.imageUrl),
        imageUrl: block.imageUrl,
        alt: block.alt,
        href: block.href ?? '',
        weather: block.weather ?? '',
        day: block.day ?? '',
      };
    case 'greeting':
      return {
        id,
        author: block.author,
        imageUrl: block.imageUrl ?? '',
        authorUrl: block.authorUrl ?? '',
        text: fromLines(block.text),
      };
    case 'dailyArticles':
      return {
        id,
        title: block.title,
        articles: block.articles.map(({ articleId, hidden }) => ({
          articleId,
          hidden: hidden === true,
        })),
        day: block.day ?? '',
      };
    case 'question':
      return {
        id,
        articleId: block.articleId,
        pollId: block.pollId,
        url: block.url,
        imageId: block.imageId ?? '',
        title: block.title,
        question: block.question,
        intro: fromLines(block.intro),
        answers: block.answers.map(answer => ({ ...answer })),
        cta: block.cta,
      };
    case 'community':
      return {
        id,
        title: block.title,
        field: block.field,
        collapsed: block.collapsed === true,
        boxes: block.boxes.map(boxProps),
      };
    case 'questionResult':
      return {
        id,
        title: block.title,
        imageUrl: block.imageUrl ?? '',
        imageWidth: block.imageWidth,
        imageHeight: block.imageHeight,
        alt: block.alt,
        url: block.url ?? '',
        text: fromLines(block.text),
        date: block.date ?? '',
      };
    case 'ad':
      return { id, ...adProps(block) };
  }
}

/**
 * A box as Puck holds it. The crest's size goes with the address it was
 * measured from (`crestSizedFor`), as an ad's picture does: an address typed
 * over by hand must not go out with the old crest's proportions.
 */
export function boxProps(box: CommunityBox): Props {
  return {
    label: box.label,
    zips: box.zips.join(', '),
    title: box.title,
    color: box.color ?? '',
    crestUrl: box.crestUrl ?? '',
    crestWidth: box.crestWidth,
    crestHeight: box.crestHeight,
    crestSizedFor:
      box.crestWidth && box.crestHeight ? (box.crestUrl ?? '') : '',
    href: box.href ?? '',
    text: fromLines(box.text),
    gemeinde: box.gemeinde ?? '',
    sources: box.sources?.map(source => ({ ...source })) ?? [],
    // Not a field any more; carried so an older box keeps it until saved.
    emoji: box.emoji,
  };
}

/** An ad's fields as Puck holds them, also for a booking just loaded. */
export function adProps(ad: AdContent): Props {
  return {
    bookingId: ad.bookingId ?? '',
    version: ad.version ?? '',
    day: ad.day ?? '',
    label: ad.label,
    sponsor: ad.sponsor,
    background: ad.background ?? '',
    imageUrl: ad.imageUrl ?? '',
    imageWidth: ad.imageWidth,
    imageHeight: ad.imageHeight,
    imageSizedFor: ad.imageWidth && ad.imageHeight ? (ad.imageUrl ?? '') : '',
    alt: ad.alt,
    credit: ad.credit,
    href: ad.href ?? '',
    title: ad.title,
    text: fromLines(ad.text),
    linkLabel: ad.link?.label ?? '',
    linkHref: ad.link?.href ?? '',
    notice: ad.notice ?? '',
  };
}

/**
 * A tint as the server takes it (`#rrggbb`); a typed «a9eea7» gets its «#»,
 * anything else falls back to the default rather than refusing the save.
 */
function toColor(value: unknown): string | undefined {
  const color = str(value).trim();

  return /^#?[0-9a-fA-F]{6}$/.test(color) ?
      `#${color.replace(/^#/, '')}`
    : undefined;
}

/**
 * The document's blocks, with the closing block guaranteed to be among them.
 *
 * The editor pins that block — no drag, duplicate, delete or insert — so an
 * issue that arrived without one (assembled through the API) could never gain
 * one, and would publish with no unsubscribe link.
 */
function withFooterBlock(document: NewsletterDocument): NewsletterBlock[] {
  return document.blocks.some(block => block.type === 'footer') ?
      document.blocks
    : [...document.blocks, BLANK_FOOTER];
}

export function toPuckData(document: NewsletterDocument): Data {
  return {
    root: {
      props: {
        preheader: document.preheader,
        subject: document.subject ?? '',
        fromName: document.fromName ?? '',
      },
    },
    content: withFooterBlock(document).map((block, index) => ({
      type: block.type,
      props: toProps(block, index),
    })),
  } as Data;
}

export function fromPuckData(data: Data): NewsletterDocument {
  const root = (data.root?.props ?? {}) as Props;
  // Left out when blank, as the server stores them.
  const subject = str(root.subject);
  const fromName = str(root.fromName);

  return {
    preheader: str(root.preheader),
    ...(subject.trim() ? { subject } : {}),
    ...(fromName.trim() ? { fromName } : {}),
    blocks: data.content
      .map(item => toBlock(item.type as string, item.props as Props))
      .filter((block): block is NewsletterBlock => block !== undefined),
  };
}
