/**
 * Validates a block document arriving from the browser.
 *
 * Every field here ends up in an email that goes to the whole mailing list, so
 * nothing is taken on trust. Three things this is really guarding:
 *
 * - **Link schemes.** A block's `href` becomes an anchor in the sent mail.
 *   React escapes the *text* of a block, but `href="javascript:…"` is not text —
 *   it survives escaping untouched. Only http(s), mailto and Mailchimp's own
 *   `*|TAG|*` merge tags are allowed through.
 * - **Unknown block types.** `renderBlock` switches exhaustively; a type it has
 *   never heard of would render as nothing at all and the editor would show a
 *   silently empty issue. Better to reject the save.
 * - **Conditions.** A block's dynamic-content condition is not text in the mail
 *   but a merge *tag* around it, so a stray delimiter in what it names ends that
 *   tag early and leaves the rest as visible gibberish — see `asCondition`.
 */
import { BadRequestException } from '@nestjs/common';
import type {
  Gutter,
  MergeCondition,
  NewsletterBlock,
  NewsletterDocument,
} from '@wepublish/newsletter/email';
import {
  INLINE_LINK,
  INTEREST_NAME,
  MAX_ZIPS,
  MERGE_TAG_HREF,
  MERGE_TAG_NAME,
} from '@wepublish/newsletter/email';

export class DocumentError extends BadRequestException {}

function fail(path: string, expected: string): never {
  throw new DocumentError(`Ungültiges Dokument: ${path} ${expected}.`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'muss ein Objekt sein');
  }

  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string, { max = 5000 } = {}): string {
  if (typeof value !== 'string') {
    fail(path, 'muss Text sein');
  }

  if (value.length > max) {
    fail(path, `darf höchstens ${max} Zeichen lang sein`);
  }

  return value;
}

/** Absent, null and `''` all mean "not set" — the editor sends all three. */
const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || value === '';

function asOptionalString(value: unknown, path: string): string | undefined {
  return isBlank(value) ? undefined : asString(value, path);
}

function asStringArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    fail(path, 'muss eine Liste sein');
  }

  return value.map((entry, index) => asString(entry, `${path}[${index}]`));
}

/**
 * Paragraph text may carry `[Text](url)` links, and those URLs never pass
 * through `asUrl` on their own — they are just characters inside a string. Left
 * unchecked they would be the one way a `javascript:` href could still reach the
 * sent mail.
 */
function asProseArray(value: unknown, path: string): string[] {
  const paragraphs = asStringArray(value, path);

  paragraphs.forEach((text, index) => {
    for (const match of text.matchAll(INLINE_LINK)) {
      asUrl(match[2], `${path}[${index}] Link "${match[1]}"`);
    }
  });

  return paragraphs;
}

/**
 * `mailto:` is as inert as http(s) — it opens the reader's mail app and runs
 * nothing — and an editor linking "schreiben Sie uns an info@…" is routine.
 */
const LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

/**
 * Mailchimp merge tags are legitimate hrefs (`*|UNSUB|*`) and are not URLs, so
 * they are matched before parsing rather than after. `MERGE_TAG_HREF` says what
 * counts as one, and why letting it through is safe.
 */
function asUrl(value: unknown, path: string): string {
  const raw = asString(value, path, { max: 2000 }).trim();

  if (MERGE_TAG_HREF.test(raw)) {
    return raw;
  }

  let parsed: URL;

  try {
    parsed = new URL(raw);
  } catch {
    return fail(path, 'muss eine vollständige URL sein');
  }

  if (!LINK_SCHEMES.has(parsed.protocol)) {
    fail(path, 'muss mit http://, https:// oder mailto: beginnen');
  }

  // `new URL('mailto:')` parses: a mail link with no address opens an empty
  // message in the reader's mail app, which is never what the author meant.
  if (parsed.protocol === 'mailto:' && !parsed.pathname.includes('@')) {
    fail(path, 'muss eine E-Mail-Adresse enthalten');
  }

  return parsed.toString();
}

/** `#rrggbb`: an ad's tint ends up inside a style attribute. */
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** A picture's address: an absolute https URL, never a merge tag or mailto. */
function asImageUrl(value: unknown, path: string): string {
  const url = asUrl(value, path);

  return url.startsWith('https://') ? url : (
      fail(path, 'muss eine https-Adresse eines Bildes sein')
    );
}

/** A list of at most `max` entries, each checked by the caller. */
function asList(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) {
    fail(path, 'muss eine Liste sein');
  }

  if (value.length > max) {
    fail(path, `darf höchstens ${max} Einträge enthalten`);
  }

  return value;
}

const MAX_ITEMS = 50;
const MAX_ANSWERS = 20;
const MAX_BOXES = 50;

/** A picture's size in pixels, or nothing; only used for its aspect ratio. */
function asDimension(value: unknown, path: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 20000
  ) {
    return fail(path, 'muss eine ganze Zahl zwischen 1 und 20000 sein');
  }

  return value;
}

/**
 * The emoji, bold lead-in and prose a Kurz-News and a Gemeinde box share. A
 * Gemeinde box no longer draws its emoji, but older ones still carry it.
 */
function asNewsLine(raw: Record<string, unknown>, path: string) {
  return {
    emoji: asString(raw.emoji ?? '', `${path}.emoji`, { max: 20 }),
    title: asString(raw.title ?? '', `${path}.title`, { max: 300 }),
    text: asProseArray(raw.text ?? [], `${path}.text`),
  };
}

/**
 * A Gemeinde box's look: its colour, crest and the crest's link. The crest is
 * an address rather than a media-library image because Bajour's crests sit in
 * Mailchimp's file manager. Every field is optional, so boxes written before
 * the crests still load.
 */
function asCrest(raw: Record<string, unknown>, path: string) {
  const color =
    isBlank(raw.color) ? undefined : (
      asString(raw.color, `${path}.color`, { max: 7 })
    );

  if (color !== undefined && !HEX_COLOR.test(color)) {
    fail(`${path}.color`, 'muss eine Farbe wie #FF0000 sein');
  }

  return {
    color,
    crestUrl:
      isBlank(raw.crestUrl) ? undefined : (
        asImageUrl(raw.crestUrl, `${path}.crestUrl`)
      ),
    crestWidth: asCrestSize(raw.crestWidth, `${path}.crestWidth`),
    crestHeight: asCrestSize(raw.crestHeight, `${path}.crestHeight`),
    href: isBlank(raw.href) ? undefined : asUrl(raw.href, `${path}.href`),
  };
}

/** A crest's measured size, only used for its aspect ratio. */
function asCrestSize(value: unknown, path: string): number | undefined {
  const size = asDimension(value, path);

  return size !== undefined && size > 4000 ?
      fail(path, 'muss eine ganze Zahl zwischen 1 und 4000 sein')
    : size;
}

/**
 * An image is the id of an image in the media library, never a URL: the URL is
 * made at render time, in a format every mail client can read. Absent means the
 * editor has not picked one yet.
 */
function asImageId(value: unknown, path: string): string | undefined {
  return isBlank(value) ? undefined : asString(value, path, { max: 100 });
}

/** Absent means "whatever this block's default is"; `renderBlock` resolves it. */
function asGutter(value: unknown, path: string): Gutter | undefined {
  const gutter = asOptionalString(value, path);

  if (gutter === 'article' || gutter === 'intro' || gutter === 'none') {
    return gutter;
  }

  if (gutter === undefined) {
    return undefined;
  }

  return fail(path, 'muss "article", "intro" oder "none" sein');
}

/**
 * A block's dynamic-content condition — the tag pair `renderBlock` wraps the
 * block in, either `*|IF:…|*` or `*|INTERESTED:…|*`.
 *
 * An *incomplete* one is dropped rather than refused: an editor who picked a
 * merge field and has not chosen a value yet has written a document that is
 * merely unfinished, and refusing the save would lose the rest of their work.
 * `conditionTags` makes the same call at render time, so a half-chosen condition
 * shows the block to everyone in the preview and in the mail alike.
 *
 * A *malformed* one is refused, because it would reach the audience as visible
 * gibberish rather than as a condition: a delimiter inside what the condition
 * names ends the tag early, leaving the rest of it as text in the mail — and
 * Mailchimp would then evaluate a condition nobody wrote.
 */
function asCondition(value: unknown, path: string): MergeCondition | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  const raw = asRecord(value, path);
  const field = asString(raw.field ?? '', `${path}.field`, { max: 100 }).trim();
  const compared = asString(raw.value ?? '', `${path}.value`, {
    max: 200,
  }).trim();

  if (field === '' || compared === '') {
    return undefined;
  }

  const kind = asString(raw.kind ?? 'field', `${path}.kind`, { max: 10 });

  if (kind !== 'field' && kind !== 'interest') {
    fail(`${path}.kind`, 'muss "field" oder "interest" sein');
  }

  // The two kinds are written into different tags, so they are malformed
  // differently: a merge field is an upper-case name compared inside an `IF`,
  // while a group is a category title and a group name inside an `INTERESTED`
  // tag that parses on `:` and `,`.
  if (kind === 'interest') {
    if (!INTEREST_NAME.test(field)) {
      fail(
        `${path}.field`,
        'darf als Gruppen-Kategorie keines der Zeichen : , * | & < > " oder \' enthalten'
      );
    }

    if (!INTEREST_NAME.test(compared)) {
      fail(
        `${path}.value`,
        'darf als Gruppenname keines der Zeichen : , * | & < > " oder \' enthalten'
      );
    }
  } else {
    if (!MERGE_TAG_NAME.test(field)) {
      fail(`${path}.field`, 'muss ein Merge-Feld wie FNAME sein');
    }

    // Same set as `INTEREST_NAME`'s additions: a condition value becomes a
    // merge tag via a React text node, so a character `renderToStaticMarkup`
    // escapes would reach Mailchimp in a form the editor never wrote.
    if (/[*|&<>"']/.test(compared)) {
      fail(
        `${path}.value`,
        'darf keines der Zeichen * | & < > " oder \' enthalten'
      );
    }
  }

  const operator = asString(raw.operator ?? 'is', `${path}.operator`, {
    max: 10,
  });

  if (operator !== 'is' && operator !== 'not') {
    fail(`${path}.operator`, 'muss "is" oder "not" sein');
  }

  return { kind, field, operator, value: compared };
}

/**
 * Every block carries the same `Einzug` and the same conditional setting, so both
 * are validated here rather than in each of the nine branches below.
 */
function parseBlock(value: unknown, path: string): NewsletterBlock {
  const raw = asRecord(value, path);
  const block = parseBlockBody(raw, path);
  const condition = asCondition(raw.condition, `${path}.condition`);

  // The closing block is the one block that may not be conditional, and the
  // reason is the publish check: the `*|UNSUB|*` and the address stay in the
  // uploaded HTML whatever the condition says, so `missingRequiredFooterTags`
  // would pass an issue that reaches part of the audience with no way to
  // unsubscribe. The editor offers no condition field on it; this is for a
  // hand-written payload.
  if (condition && block.type === 'footer') {
    fail(
      `${path}.condition`,
      'ist in der Fusszeile nicht möglich — Abmeldelink und Postadresse müssen in jede Ausgabe'
    );
  }

  return {
    ...block,
    gutter: asGutter(raw.gutter, `${path}.gutter`),
    condition,
  };
}

function parseBlockBody(
  raw: Record<string, unknown>,
  path: string
): NewsletterBlock {
  const type = asString(raw.type, `${path}.type`, { max: 50 });

  switch (type) {
    case 'rubric':
      return { type, name: asString(raw.name, `${path}.name`, { max: 100 }) };

    case 'teaser': {
      const variant = asString(raw.variant, `${path}.variant`, { max: 10 });

      if (variant !== 'big' && variant !== 'short') {
        fail(`${path}.variant`, 'muss "big" oder "short" sein');
      }

      return {
        type,
        variant,
        articleId:
          asString(raw.articleId ?? '', `${path}.articleId`, { max: 100 }) ||
          fail(
            `${path}.articleId`,
            'fehlt — bitte im Editor einen Artikel wählen'
          ),
      };
    }

    case 'portrait':
      return {
        type,
        articleId:
          asString(raw.articleId ?? '', `${path}.articleId`, { max: 100 }) ||
          fail(
            `${path}.articleId`,
            'fehlt — bitte im Editor einen Artikel wählen'
          ),
      };

    case 'useful':
      return {
        type,
        articleId:
          asString(raw.articleId ?? '', `${path}.articleId`, { max: 100 }) ||
          fail(
            `${path}.articleId`,
            'fehlt — bitte im Editor den Artikel erstellen oder wählen'
          ),
        cta: asString(raw.cta ?? '', `${path}.cta`, { max: 200 }),
      };

    // The logo is only a picture: an issue without one simply has none, so a
    // blank address is kept and the renderer leaves the block out.
    case 'weatherLogo':
      return {
        type,
        imageUrl:
          isBlank(raw.imageUrl) ? '' : (
            asImageUrl(raw.imageUrl, `${path}.imageUrl`)
          ),
        alt: asString(raw.alt ?? '', `${path}.alt`, { max: 300 }),
        ...(isBlank(raw.href) ? {} : { href: asUrl(raw.href, `${path}.href`) }),
        ...(isBlank(raw.weather) ?
          {}
        : { weather: asString(raw.weather, `${path}.weather`, { max: 30 }) }),
        ...(isBlank(raw.day) ?
          {}
        : { day: asString(raw.day, `${path}.day`, { max: 10 }) }),
      };

    case 'greeting':
      return {
        type,
        author: asString(raw.author ?? '', `${path}.author`, { max: 200 }),
        ...(isBlank(raw.imageUrl) ?
          {}
        : { imageUrl: asImageUrl(raw.imageUrl, `${path}.imageUrl`) }),
        ...(isBlank(raw.authorUrl) ?
          {}
        : { authorUrl: asUrl(raw.authorUrl, `${path}.authorUrl`) }),
        text: asProseArray(raw.text ?? [], `${path}.text`),
      };

    case 'dailyArticles':
      return {
        type,
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        articles: asList(raw.articles, `${path}.articles`, MAX_ITEMS).map(
          (entry, index) => {
            const at = `${path}.articles[${index}]`;
            const article = asRecord(entry, at);

            return {
              articleId:
                asString(article.articleId ?? '', `${at}.articleId`, {
                  max: 100,
                }).trim() || fail(`${at}.articleId`, 'fehlt'),
              ...(article.hidden === true ? { hidden: true } : {}),
            };
          }
        ),
        ...(isBlank(raw.day) ?
          {}
        : { day: asString(raw.day, `${path}.day`, { max: 10 }) }),
      };

    case 'shortNews':
      return {
        type,
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        items: asList(raw.items, `${path}.items`, MAX_ITEMS).map(
          (entry, index) => {
            const at = `${path}.items[${index}]`;
            const item = asRecord(entry, at);

            return {
              articleId:
                isBlank(item.articleId) ? undefined : (
                  asString(item.articleId, `${at}.articleId`, { max: 100 })
                ),
              hidden: item.hidden === true ? true : undefined,
              ...asNewsLine(item, at),
            };
          }
        ),
      };

    case 'question':
      return {
        type,
        articleId:
          asString(raw.articleId ?? '', `${path}.articleId`, { max: 100 }) ||
          fail(`${path}.articleId`, 'fehlt'),
        pollId:
          asString(raw.pollId ?? '', `${path}.pollId`, { max: 100 }) ||
          fail(`${path}.pollId`, 'fehlt'),
        url: asUrl(raw.url, `${path}.url`),
        imageId: asImageId(raw.imageId, `${path}.imageId`),
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        question: asString(raw.question ?? '', `${path}.question`, {
          max: 500,
        }),
        intro: asProseArray(raw.intro ?? [], `${path}.intro`),
        answers: asList(raw.answers, `${path}.answers`, MAX_ANSWERS).map(
          (entry, index) => {
            const at = `${path}.answers[${index}]`;
            const answer = asRecord(entry, at);

            return {
              id:
                asString(answer.id ?? '', `${at}.id`, { max: 100 }) ||
                fail(`${at}.id`, 'fehlt'),
              label: asString(answer.label ?? '', `${at}.label`, { max: 300 }),
            };
          }
        ),
        cta: asString(raw.cta ?? '', `${path}.cta`, { max: 200 }),
      };

    case 'community': {
      const field = asString(raw.field ?? '', `${path}.field`, {
        max: 100,
      }).trim();

      // The field and every postcode end up inside `*|IF:FIELD=zip|*`, so the
      // same rules as a block's own condition apply — see `asCondition`.
      if (field && !MERGE_TAG_NAME.test(field)) {
        fail(`${path}.field`, 'muss ein Merge-Feld wie PLZ sein');
      }

      return {
        type,
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        field,
        collapsed: raw.collapsed === true ? true : undefined,
        boxes: asList(raw.boxes, `${path}.boxes`, MAX_BOXES).map(
          (entry, index) => {
            const at = `${path}.boxes[${index}]`;
            const box = asRecord(entry, at);
            const line = asNewsLine(box, at);

            return {
              label: asString(box.label ?? '', `${at}.label`, { max: 100 }),
              zips: asList(box.zips ?? [], `${at}.zips`, MAX_ZIPS).map(
                (zip, which) => {
                  const value = asString(zip, `${at}.zips[${which}]`, {
                    max: 10,
                  }).trim();

                  if (!/^[A-Za-z0-9-]+$/.test(value)) {
                    fail(
                      `${at}.zips[${which}]`,
                      'muss eine Postleitzahl wie 4125 sein'
                    );
                  }

                  return value;
                }
              ),
              title: line.title,
              text: line.text,
              // Legacy: kept when there, never drawn, never written anew.
              emoji: line.emoji || undefined,
              ...asCrest(box, at),
              gemeinde:
                isBlank(box.gemeinde) ? undefined : (
                  asString(box.gemeinde, `${at}.gemeinde`, { max: 100 })
                ),
              sources:
                box.sources === undefined ?
                  undefined
                : asList(box.sources, `${at}.sources`, MAX_ITEMS).map(
                    (entry, which) => {
                      const source = asRecord(entry, `${at}.sources[${which}]`);

                      return {
                        id: asString(
                          String(source.id ?? ''),
                          `${at}.sources[${which}].id`,
                          { max: 100 }
                        ),
                        status: asString(
                          source.status ?? '',
                          `${at}.sources[${which}].status`,
                          { max: 50 }
                        ),
                      };
                    }
                  ),
            };
          }
        ),
      };
    }

    // Who gets it is the block's `condition`, checked like every other one;
    // without one the renderer leaves the box out (`questionResultShown`).
    case 'questionResult': {
      const imageWidth = asDimension(raw.imageWidth, `${path}.imageWidth`);
      const imageHeight = asDimension(raw.imageHeight, `${path}.imageHeight`);

      return {
        type,
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        imageUrl:
          isBlank(raw.imageUrl) ? undefined : (
            asUrl(raw.imageUrl, `${path}.imageUrl`)
          ),
        imageWidth,
        imageHeight,
        alt: asString(raw.alt ?? '', `${path}.alt`, { max: 500 }),
        url: isBlank(raw.url) ? undefined : asUrl(raw.url, `${path}.url`),
        text: asProseArray(raw.text ?? [], `${path}.text`),
        date:
          isBlank(raw.date) ? undefined : (
            asString(raw.date, `${path}.date`, { max: 10 })
          ),
      };
    }

    case 'heading':
      return { type, text: asString(raw.text, `${path}.text`, { max: 300 }) };

    case 'text':
      return {
        type,
        paragraphs: asProseArray(raw.paragraphs, `${path}.paragraphs`),
      };

    case 'image':
      return {
        type,
        imageId: asImageId(raw.imageId, `${path}.imageId`),
        alt: asString(raw.alt ?? '', `${path}.alt`, { max: 300 }),
        href: isBlank(raw.href) ? undefined : asUrl(raw.href, `${path}.href`),
        caption: asOptionalString(raw.caption, `${path}.caption`),
      };

    case 'meta':
      return {
        type,
        left: asString(raw.left ?? '', `${path}.left`, { max: 100 }),
        right: asString(raw.right ?? '', `${path}.right`, { max: 100 }),
      };

    case 'button':
      return {
        type,
        label: asString(raw.label, `${path}.label`, { max: 200 }),
        href: asUrl(raw.href, `${path}.href`),
      };

    case 'panel': {
      const link =
        isBlank(raw.link) ? undefined : asRecord(raw.link, `${path}.link`);

      return {
        type,
        title: asString(raw.title, `${path}.title`, { max: 300 }),
        paragraphs: asProseArray(raw.paragraphs, `${path}.paragraphs`),
        link: link && {
          label: asString(link.label, `${path}.link.label`, { max: 200 }),
          href: asUrl(link.href, `${path}.link.href`),
        },
        imageId: asImageId(raw.imageId, `${path}.imageId`),
      };
    }

    // An empty one is a free place and is kept: `adShown` leaves it out of
    // the mail. The tint becomes a CSS value, so only `#rrggbb` gets through.
    case 'ad': {
      const link =
        isBlank(raw.link) ? undefined : asRecord(raw.link, `${path}.link`);
      const background =
        isBlank(raw.background) ? undefined : (
          asString(raw.background, `${path}.background`, { max: 7 })
        );

      if (background !== undefined && !HEX_COLOR.test(background)) {
        fail(`${path}.background`, 'muss eine Farbe wie #A9EEA7 sein');
      }

      return {
        type,
        bookingId:
          isBlank(raw.bookingId) ? undefined : (
            asString(raw.bookingId, `${path}.bookingId`, { max: 200 })
          ),
        version:
          isBlank(raw.version) ? undefined : (
            asString(raw.version, `${path}.version`, { max: 200 })
          ),
        day:
          isBlank(raw.day) ? undefined : (
            asString(raw.day, `${path}.day`, { max: 10 })
          ),
        label: asString(raw.label ?? '', `${path}.label`, { max: 100 }),
        sponsor: asString(raw.sponsor ?? '', `${path}.sponsor`, { max: 200 }),
        background,
        imageUrl:
          isBlank(raw.imageUrl) ? undefined : (
            asImageUrl(raw.imageUrl, `${path}.imageUrl`)
          ),
        imageWidth: asDimension(raw.imageWidth, `${path}.imageWidth`),
        imageHeight: asDimension(raw.imageHeight, `${path}.imageHeight`),
        alt: asString(raw.alt ?? '', `${path}.alt`, { max: 500 }),
        credit: asString(raw.credit ?? '', `${path}.credit`, { max: 200 }),
        href: isBlank(raw.href) ? undefined : asUrl(raw.href, `${path}.href`),
        title: asString(raw.title ?? '', `${path}.title`, { max: 300 }),
        text: asProseArray(raw.text ?? [], `${path}.text`),
        link:
          link && !isBlank(link.href) ?
            {
              label: asString(link.label ?? '', `${path}.link.label`, {
                max: 200,
              }),
              href: asUrl(link.href, `${path}.link.href`),
            }
          : undefined,
        notice:
          isBlank(raw.notice) ? undefined : (
            asString(raw.notice, `${path}.notice`, { max: 1000 })
          ),
      };
    }

    case 'divider':
      return { type };

    // `legal` absent and `legal: []` are different documents: absent means the
    // built-in notice, empty means the editor deleted it. Both are stored as
    // written and `missingRequiredFooterTags` decides whether the second one is
    // publishable — silently restoring the default here would hide the mistake
    // until a subscriber had no way to unsubscribe.
    case 'footer':
      return {
        type,
        title: asString(raw.title ?? '', `${path}.title`, { max: 200 }),
        lines: asProseArray(raw.lines ?? [], `${path}.lines`),
        legal:
          raw.legal === undefined || raw.legal === null ?
            undefined
          : asProseArray(raw.legal, `${path}.legal`),
      };

    default:
      return fail(`${path}.type`, `ist unbekannt ("${type}")`);
  }
}

/** The editor is not allowed to save an issue larger than this many blocks. */
const MAX_BLOCKS = 500;

export function parseDocument(value: unknown): NewsletterDocument {
  const raw = asRecord(value, 'Dokument');
  const blocks = raw.blocks;

  if (!Array.isArray(blocks)) {
    fail('Dokument.blocks', 'muss eine Liste sein');
  }

  if (blocks.length > MAX_BLOCKS) {
    fail('Dokument.blocks', `darf höchstens ${MAX_BLOCKS} Blöcke enthalten`);
  }

  const parsed = blocks.map((block, index) =>
    parseBlock(block, `Block ${index + 1}`)
  );

  // The editor pins the footer block — no drag, duplicate, delete or insert —
  // so a second one cannot come from it. It can come from a hand-written
  // payload, and two closing blocks in a sent issue is worth a refused save.
  if (parsed.filter(block => block.type === 'footer').length > 1) {
    fail('Dokument.blocks', 'darf höchstens eine Fusszeile enthalten');
  }

  // Mailchimp's own limits for a campaign's subject line and sender name.
  // Kept as typed — «Briefing #12: » ends in the space the author writes on
  // from — and left out when blank.
  const subject = asString(raw.subject ?? '', 'Dokument.subject', {
    max: 150,
  });
  const fromName = asString(raw.fromName ?? '', 'Dokument.fromName', {
    max: 100,
  });

  return {
    preheader: asString(raw.preheader ?? '', 'Dokument.preheader', {
      max: 300,
    }),
    ...(subject.trim() ? { subject } : {}),
    ...(fromName.trim() ? { fromName } : {}),
    blocks: parsed,
  };
}
