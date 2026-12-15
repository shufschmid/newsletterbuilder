/**
 * The newsletter's block vocabulary, rendered as email HTML.
 *
 * Everything is built from `@react-email/components` used as its documentation
 * shows: `Row`/`Column` for the tables and cells, `Text` for paragraphs,
 * `Heading`, `Img`, `Link` and `Button`. The library's markup is what mail
 * clients see, so the Outlook and Gmail workarounds baked into it are ours for
 * free — but each component also carries default colours, sizes and margins, so
 * every one of those is overridden from `theme.ts`. Two rules follow from that,
 * and both are load-bearing:
 *
 *   - a `Text` style must set `marginTop` *and* `marginBottom`; the component
 *     substitutes 16px for whichever one is missing;
 *   - a `Link` style must set the colour and the underline, since the component's
 *     defaults are a blue of its own and no underline at all.
 *
 * The layout reproduces campaign 6e2162b16f; see `theme.ts` for where each
 * measurement comes from.
 */
import {
  Button as EmailButton,
  Column,
  Heading as EmailHeading,
  Img,
  Link,
  Row,
  Text as EmailText,
} from '@react-email/components';
import { Fragment } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { BodyParagraph, BodyRun } from './article-body';
import { isMailHref } from './article-body';
import type { MergeCondition } from './merge-tags';
import { conditionTags } from './merge-tags';
import { linkStyle, renderLines, renderParagraphs } from './inline';
import { communityHref, communityTitle } from './community';
import { theme } from './theme';

/**
 * How far a block sits in from the column edge — the editor's "Einzug".
 *
 * Three named values rather than a number: the issue this renderer reproduces
 * uses exactly these insets, and a free pixel field would let an editor produce
 * a column of blocks each a few pixels off from their neighbours.
 */
export type Gutter = 'article' | 'intro' | 'none';

/**
 * One entry of the document the editor builds. This is also the shape stored in
 * the database, which is why every variant is plain data: a block holds article
 * and image *ids* and text, never rendered HTML, so nothing the browser posts can
 * reach the email as markup.
 *
 * The `Einzug` and the dynamic-content `condition` are factored out of the union
 * rather than repeated in all nine variants: every block carries both, so
 * `parseDocument` validates them once and `renderBlock` applies them once.
 */
export type NewsletterBlock = {
  gutter?: Gutter;
  condition?: MergeCondition;
} & (
  | { type: 'rubric'; name: string }
  | {
      type: 'teaser';
      variant: 'big' | 'short';
      /**
       * The wepublish article this teaser shows. It is the *only* thing stored:
       * headline, kicker, lead, link and image are read from the CMS every time
       * the issue is rendered, so a correction to an article reaches an issue
       * that was drafted before it and no copy of the text can go stale here.
       */
      articleId: string;
      /** Filled by `resolveTeasers` before rendering; never stored. */
      teaser?: Teaser;
    }
  /**
   * The «Basler*in des Tages» card. Stores an article id like a teaser and is
   * resolved the same way; the editor fills the id with the newest article
   * tagged `theme.portrait.tag` when the block is dragged in.
   */
  | {
      type: 'portrait';
      articleId: string;
      /** Filled by `resolveTeasers` before rendering; never stored. */
      teaser?: Teaser;
    }
  /**
   * «PS: Das Nützliche zum Schluss». Like the portrait card it stores only the
   * article and reads heading, photo, caption and text from it; the button's
   * label is the newsletter's own words, so it is stored here.
   */
  | {
      type: 'useful';
      articleId: string;
      cta: string;
      /** Filled by `resolveTeasers` before rendering; never stored. */
      teaser?: Teaser;
    }
  /**
   * «Die Kurz-News». Unlike the teasers this keeps its own *copy* of every
   * item: the newsletter shortens and rewords Kurz-News that stay as they are
   * on the website, so an edit here must never reach the article. Order is
   * the array's order; a hidden item stays in the list but not in the mail.
   */
  | { type: 'shortNews'; title: string; items: NewsItem[] }
  /**
   * The «Frage des Tages», copied from its article and poll so the wording can
   * be adapted for the mail without touching either. The answer ids are kept
   * for the one-click links (`voteUrl`).
   */
  | {
      type: 'question';
      articleId: string;
      pollId: string;
      /** The article the vote links open, where the website casts the vote. */
      url: string;
      /**
       * The article's own image, the question as a graphic. Shown linked to
       * the article in place of the question line, which is then its alt text.
       */
      imageId?: string;
      /** Filled by `resolveImages` before rendering; never stored. */
      imageUrl?: string;
      title: string;
      question: string;
      intro: string[];
      answers: QuestionAnswer[];
      cta: string;
    }
  /**
   * The Gemeinde boxes: each box goes only to subscribers whose postcode
   * merge field (`field`) holds one of its `zips`. `collapsed` is the editor's
   * view of the block and nothing else — a collapsed block is sent in full.
   */
  | {
      type: 'community';
      title: string;
      field: string;
      boxes: CommunityBox[];
      collapsed?: boolean;
    }
  /**
   * The result of yesterday's «Frage des Tages», as Sokrates writes it: the
   * chart above a paragraph. A copy, so the paragraph can be reworded for the
   * mail. Who gets it is the block's own `condition`, filled in as `FDT is
   * <slug of the question's article>` — Mailchimp records that slug for
   * everybody who voted. Without a condition it reaches nobody, never
   * everybody (`questionResultShown`).
   */
  | {
      type: 'questionResult';
      title: string;
      /** Sokrates' chart, an absolute PNG URL; absent if it has none. */
      imageUrl?: string;
      imageWidth?: number;
      imageHeight?: number;
      alt: string;
      /** The question's article; the chart links to it. */
      url?: string;
      /** Prose lines (`inline.tsx` markup). */
      text: string[];
      /** The issue the result was written for (`YYYY-MM-DD`), for the editor. */
      date?: string;
    }
  /**
   * The masthead logo with the weather of the issue's day above the «j». The
   * editor picks the picture from the forecast; the mail only shows it, so the
   * forecast is a copy, taken when the issue is put together.
   */
  | {
      type: 'weatherLogo';
      /** The logo for the day's weather, an absolute URL. */
      imageUrl: string;
      /** Says the weather too, for those who see no picture. */
      alt: string;
      /** Where the logo leads: the forecast for Basel. */
      href?: string;
      /** The weather the logo shows (`WeatherKind`), for the editor. */
      weather?: string;
      /** The issue the forecast was for (`YYYY-MM-DD`), for the editor. */
      day?: string;
    }
  /**
   * The greeting of the author on duty: «Guten Morgen *|FNAME|*», their photo
   * floated right and linked to their page, and the intro, which the author
   * writes for the issue. Name, photo and link are a copy, so the mail needs
   * no lookup.
   */
  | {
      type: 'greeting';
      /** The author's name; the photo's alt text. */
      author: string;
      imageUrl?: string;
      /** The author's page on the site; the photo links to it. */
      authorUrl?: string;
      /** Prose lines (`inline.tsx` markup), one paragraph each. */
      text: string[];
    }
  /**
   * «Bajour-Artikel des Tages»: what appeared since the last issue or goes
   * live before this one, as cards two a row. Like a teaser it stores only
   * the articles' ids, in the author's order, and reads their text from the
   * CMS. One the author took out stays in the list as hidden, so loading
   * the day's articles again does not bring it back.
   */
  | {
      type: 'dailyArticles';
      title: string;
      articles: DailyArticle[];
      /** The issue the list was put together for (`YYYY-MM-DD`), for the editor. */
      day?: string;
    }
  /**
   * An ad. The issue gets one per booking when it is created, in the order
   * the ad system gives (`ads.ts`), and the author moves them around; one can
   * also be added and filled in by hand when the ad system is down. A copy,
   * so a typo can be corrected for the mail: loading again keeps a block whose
   * booking and version are unchanged. The picture lives in Mailchimp's file
   * manager. A block with nothing in it is a free place and is not sent.
   */
  | ({ type: 'ad' } & AdContent)
  | { type: 'heading'; text: string }
  | { type: 'text'; paragraphs: string[] }
  | {
      type: 'image';
      /** An image of the media library. Absent until the editor picks one. */
      imageId?: string;
      /** Filled by `resolveImages` before rendering; never stored. */
      src?: string;
      alt: string;
      href?: string;
      caption?: string;
    }
  | { type: 'button'; label: string; href: string }
  | {
      type: 'panel';
      title: string;
      paragraphs: string[];
      link?: { label: string; href: string };
      /** Optional cover image on the left, as the "Gewusst?" box has. */
      imageId?: string;
      /** Filled by `resolveImages` before rendering; never stored. */
      imageUrl?: string;
    }
  /** The header row under the logo: a label on the left, the date on the right. */
  | { type: 'meta'; left: string; right: string }
  | { type: 'divider' }
  /**
   * The closing block. Pinned rather than optional — see `NewsletterFooter` for
   * why the editor cannot delete, move or duplicate it.
   */
  | ({ type: 'footer' } & FooterContent)
);

/**
 * What a block's `Einzug` falls back to when the document does not name one.
 *
 * The masthead region — the label row and the issue title — sits further in
 * than the article region, which is what the reproduced issue does; every other
 * block starts at the article gutter. Documents written before the field
 * existed therefore render exactly as they did.
 */
export const DEFAULT_GUTTER: Record<NewsletterBlock['type'], Gutter> = {
  rubric: 'article',
  teaser: 'article',
  portrait: 'article',
  useful: 'article',
  shortNews: 'article',
  question: 'article',
  community: 'article',
  questionResult: 'article',
  dailyArticles: 'article',
  ad: 'article',
  weatherLogo: 'none',
  greeting: 'article',
  heading: 'intro',
  text: 'article',
  image: 'article',
  button: 'article',
  panel: 'article',
  meta: 'intro',
  divider: 'article',
  footer: 'intro',
};

/** What an ad shows; the ad block is this plus its type. */
export interface AdContent {
  /** The booking in the ad system; absent for an ad filled in by hand. */
  bookingId?: string;
  /** The booking's version, so a reload can tell a changed ad from a kept one. */
  version?: string;
  /** The issue the ad was booked for (`YYYY-MM-DD`), for the editor. */
  day?: string;
  /** Bold in the top box: «Anzeige», or what the booking calls it. */
  label: string;
  /** «- präsentiert von <sponsor> -» under the label; left out when empty. */
  sponsor: string;
  /** The boxes' tint (`#rrggbb`); `theme.ad.background` without. */
  background?: string;
  /** In Mailchimp's file manager, an absolute https URL. */
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  alt: string;
  /** «Bild: zVg», shown as «(Bild: zVg)» under the picture. */
  credit: string;
  /** Where the picture leads. */
  href?: string;
  title: string;
  /** Prose lines (`inline.tsx` markup), one paragraph each. */
  text: string[];
  /** The call to action, «👉 Beteilige dich hier!». */
  link?: { label: string; href: string };
  /**
   * For the editor only, never sent: why the place is empty or the picture
   * missing (a booking the ad system sent in a shape that cannot run, a
   * picture that could not be copied, the ad system down).
   */
  notice?: string;
}

export interface Teaser {
  /** The source line above the headline, e.g. an institute or a company. */
  kicker?: string;
  /**
   * Empty is legitimate *before* resolution: a teaser that carries an
   * `articleId` stores blanks and takes its text from the CMS. After
   * `resolveTeasers` a blank title means the article could not be loaded.
   */
  title: string;
  lead: string;
  url: string;
  /** Big teasers only; a big teaser without one falls back to the short layout. */
  imageUrl?: string;
  /** The image's credit, e.g. «Screenshot Instagram». Only the portrait card shows it. */
  imageSource?: string;
  /** The article's own text, for the portrait card; it shows the lead without. */
  body?: BodyParagraph[];
  /** The photo's caption in the article, for «Das Nützliche zum Schluss». */
  imageCaption?: string;
}

/** One card of «Bajour-Artikel des Tages». */
export interface DailyArticle {
  articleId: string;
  /** Kept in the list, left out of the mail. */
  hidden?: boolean;
  /** Filled by `resolveTeasers` before rendering; never stored. */
  teaser?: Teaser;
}

/** One Kurz-News, as the newsletter tells it. */
export interface NewsItem {
  /** The article it was copied from; absent for one written in the issue. */
  articleId?: string;
  /** Kept in the list, left out of the mail. */
  hidden?: boolean;
  emoji: string;
  /** The bold lead-in, «Neues Basel Haus eröffnet». */
  title: string;
  /** Prose lines (`inline.tsx` markup). */
  text: string[];
}

export interface QuestionAnswer {
  /** The poll answer's id: what the vote link names. */
  id: string;
  label: string;
}

/** One Gemeinde's news, for the subscribers living there. */
export interface CommunityBox {
  /** The Gemeinde's name; only the editor shows it. */
  label: string;
  /** The postcodes it goes to, matched against the block's merge field. */
  zips: string[];
  /** The heading, «News aus <label>» when empty (`communityTitle`). */
  title: string;
  /** Prose lines (`inline.tsx` markup), one bullet each: one per report. */
  text: string[];
  /** The heading's and the overlines' colour, `#rrggbb`. */
  color?: string;
  /** The Gemeinde's crest, an https picture. */
  crestUrl?: string;
  /**
   * The crest's size as measured, for its aspect ratio only; tied to
   * `crestUrl`. Unknown, the crest is drawn by its width alone.
   */
  crestWidth?: number;
  crestHeight?: number;
  /** What the crest links to; empty, the Gemeinde's own page (`communityHref`). */
  href?: string;
  /**
   * The lead-in emoji of the layout before the crests. Still read so older
   * documents load, never drawn.
   */
  emoji?: string;
  /** The Gemeinde's Dorfkönig slug, so suggestions find their box. */
  gemeinde?: string;
  /** The Dorfkönig reports the text was made from; only the editor shows them. */
  sources?: CommunitySource[];
}

/** One Dorfkönig report behind a Gemeinde box, and how the desk judged it. */
export interface CommunitySource {
  id: string;
  /** `verifiziert`, `beanstandet`, `entfernt`, … — a hint, never a filter. */
  status: string;
}

/** The chosen gutter as `theme` records it — a CSS length. */
function gutterWidth(gutter: Gutter): string {
  if (gutter === 'intro') {
    return theme.space.introGutter;
  }

  return gutter === 'none' ? theme.space.noGutter : theme.space.gutter;
}

/**
 * `nl-pad` is what the mobile media query narrows to 16px, so a block set to the
 * 48px intro gutter still fits a phone.
 *
 * A block set to `keiner` must not carry it: a full-width image would keep its
 * edge-to-edge layout on the desktop but gain 16px of white on either side on a
 * phone, which reads as a broken image rather than as a masthead.
 */
function mobilePad(gutter: Gutter): string | undefined {
  return gutter === 'none' ? undefined : 'nl-pad';
}

/** Shared by every block: the side inset the editor picked. */
function blockPadding(gutter: Gutter): CSSProperties {
  const side = gutterWidth(gutter);

  return { paddingLeft: side, paddingRight: side };
}

/**
 * The width left over between the two gutters.
 *
 * Images fill it rather than carrying a width of their own: Word sizes an image
 * from its `width` attribute and ignores `max-width`, so an attribute wider than
 * the cell makes Outlook widen the whole column and break the layout.
 */
function columnWidth(gutter: Gutter): number {
  return theme.contentWidth - 2 * Number.parseInt(gutterWidth(gutter), 10);
}

/** Both margins, because `Text` fills in 16px for either one left undefined. */
const paragraphStyle: CSSProperties = {
  marginTop: 0,
  marginBottom: 0,
  fontFamily: theme.font.body,
  fontSize: theme.size.body,
  lineHeight: theme.lineHeight.body,
  color: theme.color.text,
};

const headingStyle: CSSProperties = {
  margin: 0,
  fontFamily: theme.font.body,
  fontSize: theme.size.heading,
  lineHeight: theme.lineHeight.heading,
  fontWeight: 700,
  color: theme.color.brand,
};

/** A link that carries the template's bold, underlined call-to-action look. */
const actionStyle: CSSProperties = {
  ...linkStyle(theme.color.link),
  fontWeight: 700,
};

/**
 * A full-width block container: one `Row` holding one padded `Column`.
 *
 * Every block is its own table rather than a row in one big table: Outlook
 * recovers from a broken table far better when the damage is contained to one
 * block, and it keeps background colours from bleeding between blocks.
 *
 * `Row`/`Column` rather than `Section`, whose single cell takes neither a class
 * nor a style — and the padding has to sit on the `<td>`, because Word drops
 * padding declared on a `<table>`.
 */
function Block({
  children,
  background,
  style,
  // Only for the mobile override: the side padding itself arrives through
  // `style`, because a block like the big teaser pads its inner columns instead.
  gutter = 'article',
}: {
  children: ReactNode;
  background?: string;
  style?: CSSProperties;
  gutter?: Gutter;
}) {
  return (
    <Row
      style={{
        borderCollapse: 'separate',
        backgroundColor: background ?? 'transparent',
      }}
    >
      <Column
        className={mobilePad(gutter)}
        style={{
          paddingTop: theme.space.block,
          paddingBottom: theme.space.block,
          ...style,
        }}
      >
        {children}
      </Column>
    </Row>
  );
}

/** A block whose content is inset by the editor's chosen `Einzug`. */
function PaddedBlock({
  children,
  gutter,
  background,
  style,
}: {
  children: ReactNode;
  gutter: Gutter;
  background?: string;
  style?: CSSProperties;
}) {
  return (
    <Block
      gutter={gutter}
      background={background}
      style={{ ...blockPadding(gutter), ...style }}
    >
      {children}
    </Block>
  );
}

/** `Text` at the newsletter's type scale, with both margins always written. */
function Paragraph({
  children,
  style,
}: {
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <EmailText style={{ ...paragraphStyle, ...style }}>{children}</EmailText>
  );
}

/** `Lesen >>`, bold and underlined — the template's own call to action. */
function ReadMore({ href }: { href: string }) {
  return (
    <Paragraph style={{ marginTop: theme.space.block }}>
      <Link
        href={href}
        style={actionStyle}
      >
        {'Lesen >>'}
      </Link>
    </Paragraph>
  );
}

function Kicker({ text }: { text: string }) {
  return (
    <Paragraph style={{ fontWeight: 700, color: theme.color.brand }}>
      {text}
    </Paragraph>
  );
}

function TeaserHeadline({ teaser }: { teaser: Teaser }) {
  return (
    <EmailHeading
      as="h4"
      style={{ ...headingStyle, margin: `${theme.space.tight} 0 0 0` }}
    >
      <Link
        href={teaser.url}
        style={linkStyle(theme.color.brand, false)}
      >
        {teaser.title}
      </Link>
    </EmailHeading>
  );
}

function TeaserBody({ teaser }: { teaser: Teaser }) {
  return (
    <>
      {teaser.kicker ?
        <Kicker text={teaser.kicker} />
      : null}
      <TeaserHeadline teaser={teaser} />
      <Paragraph style={{ marginTop: theme.space.block }}>
        {teaser.lead}
      </Paragraph>
      <ReadMore href={teaser.url} />
    </>
  );
}

/**
 * Image left, text right, on the template's 12-column grid split 4/8.
 *
 * The two cells carry `class="nl-col"`, which the stylesheet turns into
 * `display: block; width: 100%` below 480px — the same mechanism Mailchimp's own
 * `.mceColumn` rule uses. Outlook never sees the media query and keeps the
 * `width` attributes, which is exactly what we want there.
 */
function TwoColumn({
  image,
  gutter,
  children,
}: {
  image: ReactNode;
  gutter: Gutter;
  children: ReactNode;
}) {
  return (
    <Row>
      {/* The left inset stays at the template's 20px whatever the block's
          Einzug is: `theme.bigTeaser.imageWidth` is derived from it, so a
          wider one would make the framed image overflow its column. The
          Einzug moves the text column, which is the side an editor sees. */}
      <Column
        className="nl-col"
        width={theme.bigTeaser.imageColumnPercent}
        valign="top"
        style={{ paddingLeft: '20px' }}
      >
        {image}
      </Column>
      <Column
        className={mobilePad(gutter) ? 'nl-col nl-pad' : 'nl-col'}
        width={theme.bigTeaser.textColumnPercent}
        valign="top"
        style={blockPadding(gutter)}
      >
        {children}
      </Column>
    </Row>
  );
}

/** The image in a `TwoColumn` left cell. `framed` adds the teaser's tint border. */
function ColumnImage({ src, framed }: { src: string; framed?: boolean }) {
  return (
    <Img
      src={src}
      alt=""
      width={theme.bigTeaser.imageWidth}
      className="nl-image"
      style={{
        width: '100%',
        maxWidth: `${theme.bigTeaser.imageWidth}px`,
        height: 'auto',
        // The pale-blue frame is a border on the image itself rather than a
        // wrapper cell: Word drops padding on images but honours borders, so
        // this is the one that survives Outlook.
        ...(framed ?
          {
            border: `${theme.bigTeaser.frameWidth}px solid ${theme.color.tint}`,
          }
        : {}),
      }}
    />
  );
}

function BigTeaser({ teaser, gutter }: { teaser: Teaser; gutter: Gutter }) {
  // Without an image there is nothing left to distinguish the two variants, so
  // the short one *is* the fallback rather than a second copy of its markup.
  if (!teaser.imageUrl) {
    return (
      <ShortTeaser
        teaser={teaser}
        gutter={gutter}
      />
    );
  }

  return (
    // `none` so the outer cell adds no `nl-pad` on mobile: the text column of
    // `TwoColumn` carries it, and a second one would double the text's inset.
    <Block gutter="none">
      <TwoColumn
        gutter={gutter}
        image={
          <Link
            href={teaser.url}
            style={linkStyle(theme.color.brand, false)}
          >
            <ColumnImage
              src={teaser.imageUrl}
              framed
            />
          </Link>
        }
      >
        <TeaserBody teaser={teaser} />
      </TwoColumn>
    </Block>
  );
}

/** Text-only teaser: kicker, headline, lead, `Lesen >>`, then a rule. */
function ShortTeaser({ teaser, gutter }: { teaser: Teaser; gutter: Gutter }) {
  return (
    <PaddedBlock gutter={gutter}>
      <TeaserBody teaser={teaser} />
    </PaddedBlock>
  );
}

const namesRubric = (text: string) =>
  text.toLowerCase().startsWith(theme.portrait.tag.toLowerCase());

/** More than the bare rubric name: the start of the sentence at least. */
const continuesRubric = (text: string) =>
  namesRubric(text) &&
  text.slice(theme.portrait.tag.length).replace(/[\s:.–-]/g, '') !== '';

/**
 * The card's headline. The Basel Briefing writes «Basler*in des Tages ist Rita
 * Rossi, weil …» and the text continues the sentence. The portrait articles
 * carry exactly that sentence as their kicker, so it is used as written; then
 * a title that already names the rubric; and only then is the sentence built
 * from the title, which is the person's name. A kicker that is only the
 * rubric's name says nothing about the person and is passed over.
 */
export function portraitHeading(title: string, kicker?: string): string {
  const fromKicker = kicker?.trim() ?? '';
  const trimmed = title.trim();

  if (continuesRubric(fromKicker)) {
    return fromKicker;
  }

  return namesRubric(trimmed) ? trimmed : (
      `${theme.portrait.tag} ist ${trimmed}, weil …`
    );
}

/** One run of the article's text, with the marks the mail can carry. */
function BodyText({ run, link }: { run: BodyRun; link: CSSProperties }) {
  let node: ReactNode = run.text;

  if (run.italic) {
    node = <em>{node}</em>;
  }

  if (run.bold) {
    node = <strong>{node}</strong>;
  }

  // Checked again here: only an absolute, harmless link reaches the mail,
  // whoever built the paragraphs.
  return isMailHref(run.href) ?
      <Link
        href={run.href}
        style={link}
      >
        {node}
      </Link>
    : <>{node}</>;
}

/**
 * The article's paragraphs inside the card. List items are drawn with their
 * marker (`• `, `2. `) in front rather than as a `<ul>`/`<ol>`: a list would
 * bring the mail client's own indent and margins into a card whose inset is
 * fixed.
 */
function PortraitBody({
  paragraphs,
  style,
  link,
  gap = theme.portrait.gap,
  first = 0,
}: {
  paragraphs: BodyParagraph[];
  style: CSSProperties;
  link: CSSProperties;
  /** Between two paragraphs. */
  gap?: string;
  /** Above the first one. */
  first?: string | number;
}) {
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <EmailText
          key={index}
          style={{
            ...style,
            marginTop: index === 0 ? first : gap,
            marginBottom: 0,
          }}
        >
          {paragraph.marker ?? null}
          {paragraph.runs.map((run, at) => (
            <BodyText
              key={at}
              run={run}
              link={link}
            />
          ))}
        </EmailText>
      ))}
    </>
  );
}

/** `?userAction=like` is what the website counts as a like. */
export function likeUrl(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}userAction=like`;
}

function Heart() {
  const { heart } = theme.portrait;

  return (
    <Img
      src={heart.src}
      alt=""
      width={heart.width}
      height={heart.height}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        width: `${heart.width}px`,
        height: 'auto',
        border: 0,
      }}
    />
  );
}

/**
 * «Basler*in des Tages», as the regular Basel Briefing draws it: a salmon card
 * with the rounded portrait on top, the image credit, the headline, the
 * article's text (its lead when the blocks hold none) and a «gefällt mir» link
 * between two hearts.
 *
 * Two rows of one tinted table rather than one cell: the image row is padded on
 * three sides only, the text row on all four, and Word drops padding anywhere
 * but on a `<td>`.
 */
function PortraitCard({ teaser, gutter }: { teaser: Teaser; gutter: Gutter }) {
  const p = theme.portrait;
  const imageWidth = columnWidth(gutter) - 2 * p.inset;
  const text: CSSProperties = {
    marginTop: 0,
    marginBottom: 0,
    fontFamily: p.font,
    fontSize: p.size.body,
    lineHeight: p.lineHeight,
    color: p.text,
  };
  const link = linkStyle(p.link);

  return (
    <PaddedBlock gutter={gutter}>
      {/* No image, no row: an empty padded cell would be a salmon band above
          the headline, and Word gives an empty cell a line of height too. */}
      {teaser.imageUrl ?
        <Row
          style={{ borderCollapse: 'separate', backgroundColor: p.background }}
        >
          <Column
            style={{ padding: `${p.inset}px ${p.inset}px 0 ${p.inset}px` }}
          >
            <Link
              href={teaser.url}
              style={{ ...linkStyle(p.link, false), display: 'block' }}
            >
              <Img
                src={teaser.imageUrl}
                alt={teaser.title}
                width={imageWidth}
                className="nl-image"
                style={{
                  width: '100%',
                  maxWidth: `${imageWidth}px`,
                  height: 'auto',
                  borderRadius: p.imageRadius,
                }}
              />
            </Link>
          </Column>
        </Row>
      : null}
      <Row
        style={{ borderCollapse: 'separate', backgroundColor: p.background }}
      >
        <Column
          style={{
            padding: p.textPadding,
            // Without the image row above, the text row opens the card and
            // takes its top inset.
            ...(teaser.imageUrl ? {} : { paddingTop: `${p.inset}px` }),
          }}
        >
          {teaser.imageSource ?
            <EmailHeading
              as="h4"
              style={{
                margin: `0 0 ${p.gap} 0`,
                fontFamily: p.captionFont,
                fontSize: p.size.caption,
                fontStyle: 'italic',
                fontWeight: 400,
                lineHeight: p.lineHeight,
                textAlign: 'center',
                color: p.text,
              }}
            >
              {`(Quelle: ${teaser.imageSource})`}
            </EmailHeading>
          : null}
          <EmailHeading
            as="h3"
            style={{
              margin: `0 0 ${p.gap} 0`,
              fontFamily: p.font,
              fontSize: p.size.heading,
              fontWeight: 700,
              lineHeight: p.lineHeight,
              color: p.text,
            }}
          >
            <Link
              href={teaser.url}
              style={linkStyle(p.text, false)}
            >
              {portraitHeading(teaser.title, teaser.kicker)}
            </Link>
          </EmailHeading>
          {teaser.body?.length ?
            <PortraitBody
              paragraphs={teaser.body}
              style={text}
              link={link}
            />
          : teaser.lead ?
            <EmailText style={text}>{teaser.lead}</EmailText>
          : null}
          <EmailText style={{ ...text, marginTop: p.gap, textAlign: 'center' }}>
            <Heart />
            <Link
              href={likeUrl(teaser.url)}
              style={link}
            >
              gefällt mir
            </Link>
            <Heart />
          </EmailText>
        </Column>
      </Row>
    </PaddedBlock>
  );
}

/* ---------------------------------------------- the Basel Briefing sections */

const briefing = theme.briefing;

/** Georgia 20px/125% `#202020`, both margins written. */
const briefingText: CSSProperties = {
  marginTop: 0,
  marginBottom: 0,
  fontFamily: briefing.font,
  fontSize: briefing.size.body,
  lineHeight: briefing.lineHeight,
  color: briefing.text,
};

const briefingLink = linkStyle(briefing.link);

/** Twice the template's text-block gap: what separates two of its sections. */
const sectionGap = `${2 * Number.parseInt(briefing.gap, 10)}px`;

/**
 * The template's 2px grey rule above a section. A bordered cell, as `Divider`
 * draws its own: Outlook gives `<hr>` its own width and colour.
 */
function BriefingRule() {
  return (
    <Row>
      <Column
        style={{ borderTop: briefing.rule, fontSize: '1px', lineHeight: '1px' }}
      >
        &nbsp;
      </Column>
    </Row>
  );
}

function BriefingHeading({
  text,
  align,
}: {
  text: string;
  align: 'left' | 'center';
}) {
  return (
    <EmailHeading
      as="h3"
      style={{
        margin: `${sectionGap} 0 0 0`,
        fontFamily: briefing.font,
        fontSize: briefing.size.heading,
        fontWeight: 700,
        lineHeight: briefing.lineHeight,
        textAlign: align,
        color: briefing.text,
      }}
    >
      {text}
    </EmailHeading>
  );
}

/** The template's centred caption: Arial 14px, italic. */
function BriefingCaption({ text }: { text: string }) {
  return (
    <EmailHeading
      as="h4"
      style={{
        margin: `${briefing.gap} 0 0 0`,
        fontFamily: briefing.captionFont,
        fontSize: briefing.size.caption,
        fontStyle: 'italic',
        fontWeight: 400,
        lineHeight: briefing.lineHeight,
        textAlign: 'center',
        color: briefing.text,
      }}
    >
      {text}
    </EmailHeading>
  );
}

/**
 * Mailchimp's pink button (`mcnButtonBlock`), centred. The library's
 * `Button` for the same reason the newsletter's own `Button` uses it: its
 * mso padding hack is what pads a link in Outlook.
 */
function BriefingButton({
  label,
  href,
  top = sectionGap,
  padding = briefing.button.padding,
}: {
  label: string;
  href: string;
  /** Space above it: a section's gap, or a text gap inside a card. */
  top?: string;
  padding?: string;
}) {
  const b = briefing.button;

  return (
    <Row>
      <Column
        align="center"
        style={{ paddingTop: top, textAlign: 'center' }}
      >
        <EmailButton
          href={href}
          style={{
            backgroundColor: b.background,
            borderRadius: b.radius,
            padding,
            fontFamily: b.font,
            fontSize: b.size,
            fontWeight: 700,
            lineHeight: '100%',
            color: b.color,
          }}
        >
          {label}
        </EmailButton>
      </Column>
    </Row>
  );
}

/** «(caption) (Quelle: credit)», either half alone, or nothing. */
export function captionLine(caption?: string, source?: string): string {
  const parts = [
    caption?.trim(),
    source?.trim() ? `(Quelle: ${source.trim()})` : undefined,
  ].filter(Boolean);

  return parts.join(' ');
}

/**
 * «PS: Das Nützliche zum Schluss»: the rule, the heading, the photo linked to
 * the article, its caption and credit, the article's text and the pink button.
 * Laid out like the template, photo and text straight on the white page.
 */
function UsefulCard({
  teaser,
  cta,
  gutter,
}: {
  teaser: Teaser;
  cta: string;
  gutter: Gutter;
}) {
  const width = columnWidth(gutter);
  const caption = captionLine(teaser.imageCaption, teaser.imageSource);

  return (
    <PaddedBlock gutter={gutter}>
      <BriefingRule />
      <BriefingHeading
        text={theme.useful.heading}
        align="left"
      />
      {teaser.imageUrl ?
        <Row>
          <Column style={{ paddingTop: briefing.gap }}>
            <Link
              href={teaser.url}
              style={{ ...linkStyle(briefing.link, false), display: 'block' }}
            >
              <Img
                src={teaser.imageUrl}
                alt={teaser.title}
                width={width}
                className="nl-image"
                style={{
                  width: '100%',
                  maxWidth: `${width}px`,
                  height: 'auto',
                }}
              />
            </Link>
          </Column>
        </Row>
      : null}
      {caption ?
        <BriefingCaption text={caption} />
      : null}
      {teaser.body?.length ?
        <PortraitBody
          paragraphs={teaser.body}
          style={briefingText}
          link={briefingLink}
          gap={briefing.gap}
          first={briefing.gap}
        />
      : teaser.lead ?
        <EmailText style={{ ...briefingText, marginTop: briefing.gap }}>
          {teaser.lead}
        </EmailText>
      : null}
      {cta.trim() ?
        <BriefingButton
          label={cta}
          href={teaser.url}
        />
      : null}
    </PaddedBlock>
  );
}

/** «🏙️ **Titel:** Text», a Kurz-News line. */
function NewsLine({
  emoji,
  title,
  text,
}: {
  emoji: string;
  title: string;
  text: string[];
}) {
  const lead = title.trim();
  const colon = lead && !/[:.!?]$/.test(lead) ? ':' : '';

  return (
    <>
      {emoji.trim() ? `${emoji.trim()} ` : null}
      {lead ?
        <strong>{`${lead}${colon}\u00a0`}</strong>
      : null}
      {renderLines(text, { linkColor: briefing.link })}
    </>
  );
}

const hasNews = (item: { title: string; text: string[] }) =>
  item.title.trim() !== '' || item.text.some(line => line.trim() !== '');

/** The items that reach the mail, in their order. */
export function shownNews(items: NewsItem[]): NewsItem[] {
  return items.filter(item => !item.hidden && hasNews(item));
}

/**
 * «Die Kurz-News»: the rule, the centred heading, then one bullet per item.
 * One list rather than the template's list per item: the same look without a
 * table per bullet, and clients space consecutive `<li>` evenly.
 */
function ShortNews({
  title,
  items,
  gutter,
}: {
  title: string;
  items: NewsItem[];
  gutter: Gutter;
}) {
  return (
    <PaddedBlock gutter={gutter}>
      <BriefingRule />
      {title.trim() ?
        <BriefingHeading
          text={title}
          align="center"
        />
      : null}
      <ul
        style={{
          ...briefingText,
          margin: `${briefing.gap} 0 0 0`,
          paddingLeft: briefing.indent,
        }}
      >
        {items.map((item, index) => (
          <li
            key={index}
            style={{ marginTop: index === 0 ? 0 : sectionGap }}
          >
            <NewsLine
              emoji={item.emoji}
              title={item.title}
              text={item.text}
            />
          </li>
        ))}
      </ul>
    </PaddedBlock>
  );
}

/**
 * The one-click vote: the poll's article with `answerId`, which the website
 * reads on load and casts as the reader's vote (see `PollBlock`).
 */
export function voteUrl(url: string, answerId: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}answerId=${encodeURIComponent(answerId)}`;
}

/**
 * The «Frage des Tages»: the question, its context, one outlined button per
 * answer that votes in one click, and the pink button into the discussion.
 * Border and padding sit on the cells: Word drops both on a link.
 *
 * With the article's image, the image stands for the question, linked to the
 * article as Bajour has always sent it, and the question becomes its alt text.
 */
function QuestionBlock({
  block,
  gutter,
}: {
  block: Extract<NewsletterBlock, { type: 'question' }>;
  gutter: Gutter;
}) {
  const answer = theme.question.answer;
  const width = columnWidth(gutter);

  return (
    <PaddedBlock gutter={gutter}>
      <BriefingRule />
      {block.title.trim() ?
        <BriefingHeading
          text={block.title}
          align="center"
        />
      : null}
      {block.imageUrl ?
        <Row>
          <Column style={{ paddingTop: briefing.gap }}>
            <Link
              href={block.url}
              style={{ ...linkStyle(briefing.link, false), display: 'block' }}
            >
              <Img
                src={block.imageUrl}
                alt={block.question.trim() || block.title.trim()}
                // The attribute as well as the CSS: Word sizes images from the
                // attribute and ignores `max-width`.
                width={width}
                className="nl-image"
                style={{
                  width: '100%',
                  maxWidth: `${width}px`,
                  height: 'auto',
                  margin: '0 auto',
                }}
              />
            </Link>
          </Column>
        </Row>
      : block.question.trim() ?
        <EmailText
          style={{
            ...briefingText,
            marginTop: briefing.gap,
            fontWeight: 700,
            textAlign: 'center',
          }}
        >
          {block.question}
        </EmailText>
      : null}
      {block.intro.length ?
        <Row>
          <Column style={{ paddingTop: briefing.gap }}>
            {renderParagraphs(block.intro, briefingText, {
              linkColor: briefing.link,
            })}
          </Column>
        </Row>
      : null}
      {block.answers.map(each => (
        <Row key={each.id}>
          <Column style={{ paddingTop: briefing.gap }}>
            <Row style={{ borderCollapse: 'separate' }}>
              <Column
                align="center"
                style={{
                  border: answer.border,
                  borderRadius: answer.radius,
                  padding: answer.padding,
                  textAlign: 'center',
                }}
              >
                <Link
                  href={voteUrl(block.url, each.id)}
                  style={{
                    ...linkStyle(answer.color, false),
                    display: 'block',
                    fontFamily: briefing.button.font,
                    fontSize: briefing.button.size,
                    fontWeight: 700,
                    lineHeight: briefing.lineHeight,
                  }}
                >
                  {each.label}
                </Link>
              </Column>
            </Row>
          </Column>
        </Row>
      ))}
      {block.cta.trim() ?
        <BriefingButton
          label={block.cta}
          href={block.url}
        />
      : null}
    </PaddedBlock>
  );
}

type CommunityBlock = Extract<NewsletterBlock, { type: 'community' }>;

/**
 * A box with something to say and somebody to say it to. On its text alone:
 * every box is headed with its Gemeinde's name, which is no news by itself.
 */
export function shownBoxes(block: CommunityBlock): CommunityBox[] {
  return block.boxes.filter(
    box => box.zips.length > 0 && box.text.some(line => line.trim() !== '')
  );
}

const community = theme.community;
const NBSP = ' ';

/**
 * A crest's size at `width`, the height from its measured aspect ratio.
 * The heading's crest is 100px wide unless that would make it taller than
 * `crest.maxHeight`; then it is that tall and narrower. Unmeasured, only the
 * width is known and the height is left to the picture.
 */
export function crestSize(
  box: Pick<CommunityBox, 'crestWidth' | 'crestHeight'>,
  width: number,
  maxHeight = Number.POSITIVE_INFINITY
): { width: number; height?: number } {
  if (!box.crestWidth || !box.crestHeight) {
    return { width };
  }

  const height = (width * box.crestHeight) / box.crestWidth;

  return height > maxHeight ?
      {
        width: Math.round((maxHeight * box.crestWidth) / box.crestHeight),
        height: maxHeight,
      }
    : { width, height: Math.round(height) };
}

/** The crest as an `<img>`; the attributes too, since Word sizes by them. */
function Crest({
  box,
  size,
  style,
  align,
}: {
  box: CommunityBox;
  size: { width: number; height?: number };
  style?: CSSProperties;
  align?: 'right';
}) {
  return (
    <Img
      src={box.crestUrl}
      alt={`Gemeindewappen von ${box.label.trim() || box.title.trim()}`}
      width={size.width}
      height={size.height}
      // Not in React's types for <img>, but what Word floats by.
      {...(align ? ({ align } as Record<string, string>) : {})}
      style={{
        display: 'inline',
        width: `${size.width}px`,
        height: size.height ? `${size.height}px` : 'auto',
        border: 0,
        ...style,
      }}
    />
  );
}

/**
 * One Gemeinde box as it reaches a subscriber, as Bajour has sent them: the
 * block's heading if it has one, «News aus …» in the Gemeinde's colour with
 * the crest floated right and linked to the Gemeinde's page, one bullet per report,
 * and the closing line «‾‾‾‾ 🛡🛡🛡 ‾‾‾‾». No rule above it: the closing line
 * already ends the box before. Every box repeats the block's heading because
 * each one is conditional on its own — anything outside them would reach
 * subscribers no box is for.
 */
export function CommunityBoxView({
  block,
  box,
}: {
  block: CommunityBlock;
  box: CommunityBox;
}) {
  const gutter = block.gutter ?? DEFAULT_GUTTER.community;
  const color = box.color ?? community.color;
  // Derived when drawn rather than when saved, so a renamed box follows.
  const heading = box.title.trim() || communityTitle(box.label);
  const href = box.href?.trim() || communityHref(box.label);
  const lines = box.text.filter(line => line.trim() !== '');
  const crest =
    box.crestUrl ?
      <Crest
        box={box}
        size={crestSize(
          box,
          community.crest.heading,
          community.crest.maxHeight
        )}
        align="right"
        style={{ float: 'right', margin: community.crest.margin }}
      />
    : null;
  const overline = (
    <strong style={{ color, fontSize: briefing.size.body }}>
      {community.overline}
    </strong>
  );
  const small = crestSize(box, community.crest.closing);

  return (
    <PaddedBlock gutter={gutter}>
      {block.title.trim() ?
        <BriefingHeading
          text={block.title}
          align="left"
        />
      : null}
      <EmailHeading
        as="h2"
        style={{
          // The space to the box before, which only this margin keeps.
          margin: `${community.spacing}px 0 0 0`,
          fontFamily: briefing.font,
          fontSize: community.headingSize,
          fontWeight: 700,
          lineHeight: briefing.lineHeight,
          textAlign: 'left',
          color: briefing.text,
        }}
      >
        {crest && href ?
          <Link
            href={href}
            style={linkStyle(briefing.link, false)}
          >
            {crest}
          </Link>
        : crest}
        {/* The underline on the coloured text, so it takes its colour. */}
        <span style={{ color, ...linkStyle(color) }}>{heading}</span>
      </EmailHeading>
      {lines.length ?
        // In the heading's cell, as in the template: a table around the
        // list would not flow beside the floated crest.
        <ul
          style={{
            ...briefingText,
            margin: `${briefing.gap} 0 0 0`,
            paddingLeft: briefing.indent,
          }}
        >
          {lines.map((line, index) => (
            <li
              key={index}
              style={{ marginTop: index === 0 ? 0 : sectionGap }}
            >
              {renderLines([line], { linkColor: briefing.link })}
            </li>
          ))}
        </ul>
      : null}
      <EmailText
        style={{
          ...briefingText,
          // Below the floated crest even when the bullets are shorter.
          clear: 'both',
          marginTop: briefing.gap,
          textAlign: 'center',
        }}
      >
        {overline}
        {NBSP}
        {box.crestUrl ?
          <>
            {[0, 1, 2].map(index => (
              <Crest
                key={index}
                box={box}
                size={small}
                style={{ margin: 0, verticalAlign: 'middle' }}
              />
            ))}
            {NBSP}
          </>
        : null}
        {overline}
      </EmailText>
    </PaddedBlock>
  );
}

/**
 * Every box, once per postcode, each copy inside `*|IF:PLZ=…|*`. Mailchimp's
 * conditions have no «one of», and a subscriber has one postcode, so at most
 * one copy of a box ever reaches anybody. The tags are text nodes beside the
 * box's table, never prose, for the reason `renderBlock` gives.
 */
function Community({ block }: { block: CommunityBlock }) {
  const field = block.field.trim() || theme.community.field;

  return (
    <>
      {shownBoxes(block).flatMap((box, index) =>
        box.zips.map(zip => {
          const tags = conditionTags({
            kind: 'field',
            field,
            operator: 'is',
            value: zip,
          });

          return (
            <Fragment key={`${index}-${zip}`}>
              {tags?.open}
              <CommunityBoxView
                block={block}
                box={box}
              />
              {tags?.close}
            </Fragment>
          );
        })
      )}
    </>
  );
}

type QuestionResultBlock = Extract<NewsletterBlock, { type: 'questionResult' }>;

/**
 * Whether the result can go out: something to say, and a condition that
 * picks who to say it to. Yesterday's result is only for those who voted, so
 * a block whose condition was cleared is left out rather than sent to all.
 */
export function questionResultShown(block: QuestionResultBlock): boolean {
  return (
    conditionTags(block.condition) !== undefined &&
    block.text.some(line => line.trim() !== '')
  );
}

/**
 * The result box as a voter sees it: the rule, an optional heading, the chart
 * linked to the question's article, then the paragraph. The chart's height is
 * written out because Outlook ignores `height: auto` and needs the attribute.
 */
export function QuestionResultView({
  block,
  gutter,
}: {
  block: QuestionResultBlock;
  gutter: Gutter;
}) {
  const width = Math.min(columnWidth(gutter), theme.questionResult.imageWidth);
  const height =
    block.imageWidth && block.imageHeight ?
      Math.round((width * block.imageHeight) / block.imageWidth)
    : undefined;
  const image =
    block.imageUrl ?
      <Img
        src={block.imageUrl}
        alt={block.alt}
        width={width}
        height={height}
        className="nl-image"
        style={{
          display: 'block',
          width: '100%',
          maxWidth: `${width}px`,
          height: 'auto',
          border: 0,
        }}
      />
    : null;

  return (
    <PaddedBlock gutter={gutter}>
      <BriefingRule />
      {block.title.trim() ?
        <BriefingHeading
          text={block.title}
          align="left"
        />
      : null}
      {image ?
        <Row>
          <Column style={{ paddingTop: briefing.gap }}>
            {block.url ?
              <Link
                href={block.url}
                style={{ ...linkStyle(briefing.link, false), display: 'block' }}
              >
                {image}
              </Link>
            : image}
          </Column>
        </Row>
      : null}
      <Row>
        <Column style={{ paddingTop: briefing.gap }}>
          {renderParagraphs(block.text, briefingText, {
            linkColor: briefing.link,
          })}
        </Column>
      </Row>
    </PaddedBlock>
  );
}

/**
 * Only for those who voted: `renderBlock` wraps it in the block's condition
 * (`*|IF:FDT=slug|*`) like any other block. Without one nothing is drawn — it
 * would otherwise show yesterday's result to the whole audience.
 */
function QuestionResult({
  block,
  gutter,
}: {
  block: QuestionResultBlock;
  gutter: Gutter;
}) {
  return questionResultShown(block) ?
      <QuestionResultView
        block={block}
        gutter={gutter}
      />
    : null;
}

export type AdBlock = Extract<NewsletterBlock, { type: 'ad' }>;

/**
 * Whether the ad goes out: a free place — no booking loaded, nothing filled
 * in by hand — is left out, with no gap where it stands.
 */
export function adShown(block: AdContent): boolean {
  return Boolean(
    block.title.trim() ||
    block.imageUrl ||
    block.text.some(line => line.trim() !== '')
  );
}

/** One tinted box of an ad, in Mailchimp's 9px/18px block padding. */
function AdBox({
  children,
  background,
  first = false,
  style,
}: {
  children: ReactNode;
  background: string;
  first?: boolean;
  style?: CSSProperties;
}) {
  const a = theme.ad;

  return (
    <Row>
      <Column style={{ paddingTop: first ? 0 : `${a.gap}px` }}>
        <Row
          style={{ borderCollapse: 'separate', backgroundColor: background }}
        >
          <Column style={{ padding: `${a.inset}px`, ...style }}>
            {children}
          </Column>
        </Row>
      </Column>
    </Row>
  );
}

/**
 * The ad as the Basel Briefing runs them: the label box («Anzeige», «-
 * präsentiert von … -»), the image card — picture linked to the advertiser,
 * «(Bild: zVg)», the title in bold, the text, «👉» and the call to action —
 * and the box asking for the next advertiser. All three in the booking's
 * tint. The picture's height is written out because Outlook ignores
 * `height: auto`.
 */
export function AdView({
  block,
  gutter,
}: {
  block: AdContent;
  gutter: Gutter;
}) {
  const a = theme.ad;
  const background = block.background || a.background;
  const width = columnWidth(gutter) - 2 * a.inset;
  const height =
    block.imageWidth && block.imageHeight ?
      Math.round((width * block.imageHeight) / block.imageWidth)
    : undefined;
  const text: CSSProperties = {
    marginTop: 0,
    marginBottom: 0,
    fontFamily: a.font,
    fontSize: a.size.body,
    lineHeight: a.lineHeight,
    color: a.text,
  };
  const link = linkStyle(a.link);
  const image =
    block.imageUrl ?
      <Img
        src={block.imageUrl}
        alt={block.alt}
        width={width}
        height={height}
        className="nl-image"
        style={{
          display: 'block',
          width: '100%',
          maxWidth: `${width}px`,
          height: 'auto',
          border: 0,
        }}
      />
    : null;
  const paragraphs = block.text.filter(line => line.trim() !== '');

  return (
    <PaddedBlock
      gutter={gutter}
      style={{ paddingTop: `${a.gap}px`, paddingBottom: `${a.gap}px` }}
    >
      <AdBox
        background={background}
        first
        style={{ textAlign: 'center' }}
      >
        <EmailText style={{ ...text, textAlign: 'center' }}>
          <strong>{block.label.trim() || a.label}</strong>
          {block.sponsor.trim() ?
            <>
              <br />
              {`- ${a.sponsorPrefix} ${block.sponsor.trim()} -`}
            </>
          : null}
        </EmailText>
      </AdBox>
      <AdBox background={background}>
        {image ?
          block.href ?
            <Link
              href={block.href}
              style={{ ...linkStyle(a.link, false), display: 'block' }}
            >
              {image}
            </Link>
          : image
        : null}
        {/* The credit belongs to the picture: without one it says nothing. */}
        {image && block.credit.trim() ?
          <EmailText
            style={{
              ...text,
              marginTop: `${a.gap}px`,
              fontSize: a.size.caption,
              fontStyle: 'italic',
              textAlign: 'center',
            }}
          >
            {`(${block.credit.trim()})`}
          </EmailText>
        : null}
        {block.title.trim() ?
          <EmailText
            style={{
              ...text,
              marginTop: image ? `${2 * a.gap}px` : 0,
              fontWeight: 700,
            }}
          >
            {block.title.trim()}
          </EmailText>
        : null}
        {paragraphs.length ?
          <Row>
            <Column style={{ paddingTop: `${a.gap}px` }}>
              {renderParagraphs(
                paragraphs,
                { ...text, marginBottom: `${a.gap}px` },
                { linkColor: a.link }
              )}
            </Column>
          </Row>
        : null}
        {block.link?.label.trim() && block.link.href ?
          <EmailText style={{ ...text, marginTop: `${a.gap}px` }}>
            {a.ctaPrefix}
            <Link
              href={block.link.href}
              style={link}
            >
              {block.link.label.trim()}
            </Link>
          </EmailText>
        : null}
      </AdBox>
      <AdBox
        background={background}
        style={{ textAlign: 'center' }}
      >
        <EmailText
          style={{ ...text, fontStyle: 'italic', textAlign: 'center' }}
        >
          {`${a.sales.text} `}
          <Link
            href={a.sales.href}
            style={link}
          >
            {a.sales.label}
          </Link>
          .
        </EmailText>
      </AdBox>
    </PaddedBlock>
  );
}

/** The masthead: the weather logo, centred and linked to the forecast. */
function WeatherLogo({
  block,
  gutter,
}: {
  block: Extract<NewsletterBlock, { type: 'weatherLogo' }>;
  gutter: Gutter;
}) {
  if (!block.imageUrl.trim()) {
    return null;
  }

  const width = Math.min(theme.weatherLogo.width, columnWidth(gutter));
  const image = (
    <Img
      src={block.imageUrl}
      alt={block.alt}
      width={width}
      style={{
        display: 'inline-block',
        width: `${width}px`,
        maxWidth: '100%',
        height: 'auto',
      }}
    />
  );

  return (
    <PaddedBlock
      gutter={gutter}
      style={{ textAlign: 'center' }}
    >
      {block.href?.trim() ?
        <Link
          href={block.href}
          style={linkStyle(briefing.link, false)}
        >
          {image}
        </Link>
      : image}
    </PaddedBlock>
  );
}

/**
 * The author's greeting as the template sets it: the photo floated right
 * inside the h1, so the heading and the first lines of the intro run beside
 * it. `align="right"` rather than CSS float: Outlook honours only that.
 */
function Greeting({
  block,
  gutter,
}: {
  block: Extract<NewsletterBlock, { type: 'greeting' }>;
  gutter: Gutter;
}) {
  const g = theme.greeting;
  const paragraphs = block.text.filter(line => line.trim() !== '');
  const photo =
    block.imageUrl ?
      <Img
        src={block.imageUrl}
        alt={block.author}
        width={g.photo.width}
        height={g.photo.height}
        // Not in React's types for <img>, but what Word floats by.
        {...({ align: 'right' } as Record<string, string>)}
        style={{
          float: 'right',
          width: `${g.photo.width}px`,
          height: `${g.photo.height}px`,
          margin: '0 0 10px 10px',
          border: 0,
        }}
      />
    : null;

  return (
    <PaddedBlock gutter={gutter}>
      <EmailHeading
        as="h1"
        style={{
          margin: 0,
          fontFamily: briefing.font,
          fontSize: g.heading,
          fontWeight: 700,
          lineHeight: briefing.lineHeight,
          textAlign: 'left',
          color: briefing.text,
        }}
      >
        {photo && block.authorUrl ?
          <Link
            href={block.authorUrl}
            style={linkStyle(briefing.link, false)}
          >
            {photo}
          </Link>
        : photo}
        {`${g.salutation} `}
        {g.nameTag}
      </EmailHeading>
      {/* In the heading's cell, 10px below it, as in the template: a table
          around them would not flow beside the floated photo. */}
      {renderParagraphs(paragraphs, briefingText, {
        linkColor: briefing.link,
        firstMarginTop: '10px',
      })}
    </PaddedBlock>
  );
}

type DailyArticlesBlock = Extract<NewsletterBlock, { type: 'dailyArticles' }>;

/** The cards the mail shows, in the author's order. */
export function shownDailyArticles(block: DailyArticlesBlock): DailyArticle[] {
  return block.articles.filter(
    article => !article.hidden && article.articleId.trim() !== ''
  );
}

const daily = theme.dailyArticles;

/**
 * One card, as the site's teaser looks in the template's screenshots: the
 * photo, the kicker in italics, the title, the lead and «Weiterlesen». Photo
 * and title link to the article.
 */
function DailyCard({
  article,
  imageWidth,
}: {
  article: DailyArticle;
  imageWidth: number;
}) {
  const { teaser } = article;

  // Did not load: the report refuses the transfer, the preview says why.
  if (!teaser?.title.trim()) {
    return (
      <EmailText
        style={{
          ...briefingText,
          fontSize: daily.size.lead,
          fontWeight: 700,
          color: '#a11',
        }}
      >
        {`Artikel konnte nicht geladen werden (${article.articleId}). Bitte im Editor entfernen oder neu wählen.`}
      </EmailText>
    );
  }

  return (
    <>
      {teaser.imageUrl ?
        <Link
          href={teaser.url}
          style={{ ...linkStyle(briefing.link, false), display: 'block' }}
        >
          <Img
            src={teaser.imageUrl}
            alt={teaser.title}
            width={imageWidth}
            className="nl-image"
            style={{
              width: '100%',
              maxWidth: `${imageWidth}px`,
              height: 'auto',
            }}
          />
        </Link>
      : null}
      {teaser.kicker ?
        <EmailText
          style={{
            ...briefingText,
            marginTop: teaser.imageUrl ? briefing.gap : 0,
            fontSize: daily.size.kicker,
            fontStyle: 'italic',
          }}
        >
          {teaser.kicker}
        </EmailText>
      : null}
      <EmailHeading
        as="h4"
        style={{
          margin: `${
            teaser.kicker ? theme.space.tight
            : teaser.imageUrl ? briefing.gap
            : '0'
          } 0 0 0`,
          fontFamily: briefing.font,
          fontSize: daily.size.title,
          fontWeight: 700,
          lineHeight: briefing.lineHeight,
          color: briefing.text,
        }}
      >
        <Link
          href={teaser.url}
          style={linkStyle(briefing.text, false)}
        >
          {teaser.title}
        </Link>
      </EmailHeading>
      {teaser.lead ?
        <EmailText
          style={{
            ...briefingText,
            marginTop: briefing.gap,
            fontSize: daily.size.lead,
          }}
        >
          {teaser.lead}
        </EmailText>
      : null}
      {daily.cta ?
        <BriefingButton
          label={daily.cta}
          href={teaser.url}
          top={briefing.gap}
          padding={daily.buttonPadding}
        />
      : null}
    </>
  );
}

/**
 * «Bajour-Artikel des Tages»: the rule, the centred heading and the cards two
 * a row. Each cell is `.nl-card`, so a phone shows one card a row; an odd
 * last card keeps its half and leaves the other one empty.
 */
function DailyArticles({
  block,
  gutter,
}: {
  block: DailyArticlesBlock;
  gutter: Gutter;
}) {
  const shown = shownDailyArticles(block);

  if (!shown.length) {
    return null;
  }

  const half = Math.floor((columnWidth(gutter) - daily.gap) / 2);
  const rows: DailyArticle[][] = [];

  for (let at = 0; at < shown.length; at += 2) {
    rows.push(shown.slice(at, at + 2));
  }

  const cell = (side: 0 | 1): CSSProperties => ({
    width: '50%',
    paddingTop: `${daily.gap}px`,
    paddingLeft: side === 1 ? `${daily.gap / 2}px` : 0,
    paddingRight: side === 0 ? `${daily.gap / 2}px` : 0,
  });

  return (
    <PaddedBlock gutter={gutter}>
      <BriefingRule />
      {block.title.trim() ?
        <BriefingHeading
          text={block.title}
          align="center"
        />
      : null}
      {rows.map((row, index) => (
        <Row key={index}>
          {row.map((article, side) => (
            <Column
              key={article.articleId}
              className="nl-card"
              width="50%"
              valign="top"
              style={cell(side === 0 ? 0 : 1)}
            >
              <DailyCard
                article={article}
                imageWidth={half}
              />
            </Column>
          ))}
          {row.length === 1 ?
            <Column
              className="nl-card"
              width="50%"
              style={cell(1)}
            />
          : null}
        </Row>
      ))}
    </PaddedBlock>
  );
}

function MissingTeaser({
  articleId,
  gutter,
}: {
  articleId?: string;
  gutter: Gutter;
}) {
  return (
    <PaddedBlock gutter={gutter}>
      <Paragraph style={{ color: '#a11', fontWeight: 700 }}>
        {articleId ?
          `Artikel konnte nicht geladen werden (${articleId}). Bitte im Editor neu wählen.`
        : 'Für diesen Teaser ist kein Artikel gewählt.'}
      </Paragraph>
    </PaddedBlock>
  );
}

/** The rubric bar: an h4 on the pale-blue tint, 6px above and 12px below. */
function RubricHeading({ name, gutter }: { name: string; gutter: Gutter }) {
  return (
    <PaddedBlock
      gutter={gutter}
      background={theme.color.tint}
      style={{ paddingTop: '6px' }}
    >
      <EmailHeading
        as="h4"
        style={{ ...headingStyle, color: theme.color.text }}
      >
        {name}
      </EmailHeading>
    </PaddedBlock>
  );
}

function Divider({ gutter }: { gutter: Gutter }) {
  return (
    <PaddedBlock
      gutter={gutter}
      style={{ paddingTop: 0, paddingBottom: 0 }}
    >
      {/* A bordered cell, not the library's `Hr` — Outlook renders `<hr>` at its
          own width and colour and ignores most styling on it. */}
      <Row>
        <Column
          style={{
            borderTop: `1px solid ${theme.color.rule}`,
            fontSize: '1px',
            lineHeight: '1px',
          }}
        >
          &nbsp;
        </Column>
      </Row>
    </PaddedBlock>
  );
}

function Button({
  label,
  href,
  gutter,
}: {
  label: string;
  href: string;
  gutter: Gutter;
}) {
  return (
    <PaddedBlock gutter={gutter}>
      {/* The library's `Button` is an `<a>` carrying the mso-font-width padding
          hack, which is the one construction that pads a link in Outlook without
          a wrapper table. Padding must be part of `style` for it to compute. */}
      <EmailButton
        href={href}
        style={{
          backgroundColor: theme.color.brand,
          borderRadius: '4px',
          padding: '16px 28px',
          fontFamily: theme.font.body,
          fontSize: '16px',
          fontWeight: 700,
          color: theme.color.body,
        }}
      >
        {label}
      </EmailButton>
    </PaddedBlock>
  );
}

/** The "Gewusst?" style panel — a tinted box holding its own heading and text. */
function Panel({
  title,
  paragraphs,
  link,
  imageUrl,
  gutter,
}: {
  title: string;
  paragraphs: string[];
  link?: { label: string; href: string };
  imageUrl?: string;
  gutter: Gutter;
}) {
  const body = (
    <>
      <EmailHeading
        as="h4"
        style={{ ...headingStyle, margin: `0 0 ${theme.space.block} 0` }}
      >
        {title}
      </EmailHeading>
      {renderParagraphs(paragraphs, paragraphStyle)}
      {link ?
        <Paragraph style={{ marginTop: theme.space.block }}>
          <Link
            href={link.href}
            style={actionStyle}
          >
            {link.label}
          </Link>
        </Paragraph>
      : null}
    </>
  );

  const vertical: CSSProperties = {
    paddingTop: theme.space.section,
    paddingBottom: theme.space.section,
  };

  // With an image the padding stays on the outer cell and the columns take the
  // Einzug themselves, so the frame sits flush with the panel's own inset.
  if (imageUrl) {
    return (
      // `none` so the outer cell adds no `nl-pad` on mobile: `TwoColumn`'s text
      // column carries it, and a second one would double the text's inset.
      <Block
        gutter="none"
        background={theme.color.highlight}
        style={vertical}
      >
        <TwoColumn
          gutter={gutter}
          image={<ColumnImage src={imageUrl} />}
        >
          {body}
        </TwoColumn>
      </Block>
    );
  }

  return (
    <PaddedBlock
      gutter={gutter}
      background={theme.color.highlight}
      style={vertical}
    >
      {body}
    </PaddedBlock>
  );
}

function TextBlock({
  paragraphs,
  gutter,
}: {
  paragraphs: string[];
  gutter: Gutter;
}) {
  return (
    <PaddedBlock gutter={gutter}>
      {renderParagraphs(paragraphs, paragraphStyle)}
    </PaddedBlock>
  );
}

/** Logo-row companion: a label left, the issue date right. */
function MetaRow({
  left,
  right,
  gutter,
}: {
  left: string;
  right: string;
  gutter: Gutter;
}) {
  const cell: CSSProperties = { fontSize: '13px', color: theme.color.brand };

  return (
    <PaddedBlock
      gutter={gutter}
      style={{ paddingTop: '5px', paddingBottom: '5px' }}
    >
      <Row>
        <Column
          valign="top"
          style={{ textAlign: 'left' }}
        >
          <Paragraph style={cell}>{left}</Paragraph>
        </Column>
        {/* Not `.nl-col`: this row is short enough to stay side by side on a
            phone, and stacking a date under a label reads as a mistake. */}
        <Column
          valign="top"
          style={{ textAlign: 'right' }}
        >
          <Paragraph style={{ ...cell, textAlign: 'right' }}>{right}</Paragraph>
        </Column>
      </Row>
    </PaddedBlock>
  );
}

function Heading({ text, gutter }: { text: string; gutter: Gutter }) {
  return (
    <PaddedBlock gutter={gutter}>
      <EmailHeading
        as="h2"
        style={{ ...headingStyle, fontSize: '36px' }}
      >
        {text}
      </EmailHeading>
    </PaddedBlock>
  );
}

function ImageBlock({
  src,
  alt,
  href,
  caption,
  gutter,
}: {
  src: string;
  alt: string;
  href?: string;
  caption?: string;
  gutter: Gutter;
}) {
  // An image spans the column its Einzug leaves, so the only size decision an
  // editor makes is the gutter — the same one every other block makes.
  const natural = columnWidth(gutter);
  const image = (
    <Img
      src={src}
      alt={alt}
      // The attribute as well as the CSS: Word sizes images from the attribute
      // and ignores `max-width`, so without it the logo renders at its intrinsic
      // pixel size in Outlook.
      width={natural}
      className="nl-image"
      style={{
        width: '100%',
        maxWidth: `${natural}px`,
        height: 'auto',
        margin: '0 auto',
      }}
    />
  );

  return (
    <PaddedBlock gutter={gutter}>
      {href ?
        <Link
          href={href}
          style={{ ...linkStyle(theme.color.brand, false), display: 'block' }}
        >
          {image}
        </Link>
      : image}
      {caption ?
        <Paragraph
          style={{
            marginTop: theme.space.tight,
            fontSize: '13px',
            color: theme.color.brand,
          }}
        >
          {caption}
        </Paragraph>
      : null}
    </PaddedBlock>
  );
}

export interface FooterContent {
  title: string;
  lines: string[];
  /**
   * The small centred notice under the masthead, as prose lines.
   *
   * Absent means `DEFAULT_FOOTER_LEGAL`, which is what a new footer block starts
   * from. Present and *empty* is a different thing and is honoured: the editor
   * cleared it, and `missingRequiredFooterTags` refuses the publish rather than
   * this quietly putting the line back.
   */
  legal?: string[];
}

/**
 * The legal notice an issue starts from, as the markup an editor edits.
 *
 * The merge tags are the ones the ee-news template itself uses:
 *   *|ARCHIVE|*        the campaign's browser version
 *   *|UPDATE_PROFILE|* the subscriber's preferences page
 *   *|UNSUB|*          the unsubscribe link Mailchimp requires
 * and `*|IFNOT:ARCHIVE_PAGE|*…*|END:IF|*` hides the postal address on the
 * archive page, where it would be shown to the public rather than to a
 * subscriber. `*|LIST:ADDRESSLINE|*` expands to the audience's own address, so
 * it follows a change made in Mailchimp without a deploy here.
 *
 * The second line is why `inlineMarkup` consumes merge tags before it looks for
 * bold: the three tags run together, and the `|**|` between the first two is
 * exactly the bold delimiter.
 */
export const DEFAULT_FOOTER_LEGAL: string[] = [
  '[Im Browser ansehen](*|ARCHIVE|*)',
  '*|IFNOT:ARCHIVE_PAGE|**|LIST:ADDRESSLINE|**|END:IF|*',
  '[Einstellungen ändern](*|UPDATE_PROFILE|*) oder [Vom Newsletter abmelden](*|UNSUB|*)',
];

/**
 * The closing block: masthead, then the legal notice.
 *
 * Lives here rather than in `document.tsx` so the Puck canvas draws it too.
 *
 * A block, but a pinned one: `config.tsx` denies it drag, duplicate, delete and
 * insert, so every issue has exactly one and cannot lose it. The footer is not
 * optional — Mailchimp refuses to *send* a campaign without an unsubscribe link
 * and a physical address, while preview and Inbox Preview work fine without them
 * — so what makes it safe to edit is the check in `merge-tags.ts`: publishing
 * refuses an issue whose rendered HTML has lost either tag, and the failure
 * surfaces here rather than at the send.
 */
export function NewsletterFooter({
  footer,
  gutter = 'intro',
}: {
  footer?: FooterContent;
  gutter?: Gutter;
}) {
  const text: CSSProperties = {
    ...paragraphStyle,
    fontSize: '14px',
    color: theme.color.page,
  };
  const legal: CSSProperties = {
    ...text,
    fontSize: '11px',
    textAlign: 'center',
  };

  return (
    <PaddedBlock
      gutter={gutter}
      background={theme.color.brand}
      style={{
        paddingTop: theme.space.section,
        paddingBottom: theme.space.section,
      }}
    >
      {footer ?
        <>
          <EmailHeading
            as="h2"
            style={{
              ...headingStyle,
              margin: `0 0 ${theme.space.block} 0`,
              fontSize: '32px',
              color: theme.color.page,
            }}
          >
            {footer.title}
          </EmailHeading>
          {renderParagraphs(footer.lines, text, {
            linkColor: theme.color.page,
          })}
        </>
      : null}

      <Paragraph style={{ ...legal, marginTop: theme.space.section }}>
        {renderLines(footer?.legal ?? DEFAULT_FOOTER_LEGAL, {
          linkColor: theme.color.page,
        })}
      </Paragraph>
    </PaddedBlock>
  );
}

/**
 * Dispatches one document entry to its renderer, wrapped in its condition.
 *
 * The tags are emitted as bare text either side of the block's own table, which
 * is where Mailchimp needs them and the only place they can go: they have to
 * enclose the whole block — background, padding and all — so a subscriber the
 * condition excludes is left with no trace of it rather than an empty tinted row.
 * Inside the container's `<td>` a text node is legal markup, so an issue whose
 * blocks are all unconditional renders exactly as it would without this.
 *
 * Never through `inline.tsx`: an `IF` tag carries a value an editor typed, and
 * `MERGE_TAG_SOURCE` does not match `*|IF:GROUPING=Cacti|*` — the `=` and the
 * lower-case letters are outside its character class. These tags are text nodes
 * rather than part of a paragraph for exactly that reason.
 */
export function renderBlock(block: NewsletterBlock, key: number) {
  const body = renderBlockBody(block, key);
  const condition = conditionTags(block.condition);

  if (!condition) {
    return body;
  }

  return (
    <Fragment key={key}>
      {condition.open}
      {body}
      {condition.close}
    </Fragment>
  );
}

function renderBlockBody(block: NewsletterBlock, key: number) {
  const gutter = block.gutter ?? DEFAULT_GUTTER[block.type];

  switch (block.type) {
    case 'rubric':
      return (
        <RubricHeading
          key={key}
          name={block.name}
          gutter={gutter}
        />
      );
    case 'teaser': {
      // Unresolved means the article did not load. Publishing refuses in that
      // case; this is what the *preview* shows, because an empty gap where a
      // teaser should be is the one outcome an editor would not notice.
      const { teaser } = block;

      if (!teaser?.title.trim()) {
        return (
          <MissingTeaser
            key={key}
            articleId={block.articleId}
            gutter={gutter}
          />
        );
      }

      return block.variant === 'big' ?
          <BigTeaser
            key={key}
            teaser={teaser}
            gutter={gutter}
          />
        : <ShortTeaser
            key={key}
            teaser={teaser}
            gutter={gutter}
          />;
    }
    case 'portrait':
      return block.teaser?.title.trim() ?
          <PortraitCard
            key={key}
            teaser={block.teaser}
            gutter={gutter}
          />
        : <MissingTeaser
            key={key}
            articleId={block.articleId}
            gutter={gutter}
          />;
    case 'useful':
      return block.teaser?.title.trim() ?
          <UsefulCard
            key={key}
            teaser={block.teaser}
            cta={block.cta}
            gutter={gutter}
          />
        : <MissingTeaser
            key={key}
            articleId={block.articleId}
            gutter={gutter}
          />;
    case 'shortNews': {
      const items = shownNews(block.items);

      return items.length ?
          <ShortNews
            key={key}
            title={block.title}
            items={items}
            gutter={gutter}
          />
        : null;
    }
    case 'question':
      return (
        <QuestionBlock
          key={key}
          block={block}
          gutter={gutter}
        />
      );
    case 'community':
      return (
        <Community
          key={key}
          block={block}
        />
      );
    case 'questionResult':
      return (
        <QuestionResult
          key={key}
          block={block}
          gutter={gutter}
        />
      );
    case 'weatherLogo':
      return (
        <WeatherLogo
          key={key}
          block={block}
          gutter={gutter}
        />
      );
    case 'greeting':
      return (
        <Greeting
          key={key}
          block={block}
          gutter={gutter}
        />
      );
    case 'dailyArticles':
      return (
        <DailyArticles
          key={key}
          block={block}
          gutter={gutter}
        />
      );
    case 'ad':
      return adShown(block) ?
          <AdView
            key={key}
            block={block}
            gutter={gutter}
          />
        : null;
    case 'heading':
      return (
        <Heading
          key={key}
          text={block.text}
          gutter={gutter}
        />
      );
    case 'text':
      return (
        <TextBlock
          key={key}
          paragraphs={block.paragraphs}
          gutter={gutter}
        />
      );
    // Nothing picked yet, or the image was deleted from the media library. The
    // canvas draws a placeholder of its own; the mail simply has no block here.
    case 'image':
      return block.src ?
          <ImageBlock
            key={key}
            src={block.src}
            alt={block.alt}
            href={block.href}
            caption={block.caption}
            gutter={gutter}
          />
        : null;
    case 'button':
      return (
        <Button
          key={key}
          label={block.label}
          href={block.href}
          gutter={gutter}
        />
      );
    case 'panel':
      return (
        <Panel
          key={key}
          title={block.title}
          paragraphs={block.paragraphs}
          link={block.link}
          imageUrl={block.imageUrl}
          gutter={gutter}
        />
      );
    case 'meta':
      return (
        <MetaRow
          key={key}
          left={block.left}
          right={block.right}
          gutter={gutter}
        />
      );
    case 'divider':
      return (
        <Divider
          key={key}
          gutter={gutter}
        />
      );
    case 'footer':
      return (
        <NewsletterFooter
          key={key}
          footer={block}
          gutter={gutter}
        />
      );
  }
}
