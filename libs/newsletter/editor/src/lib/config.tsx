/**
 * The Puck configuration: which blocks the editor offers and how each is drawn.
 *
 * Every `render` goes through `renderBlock` — the *same* function that produces
 * the sent email, `@react-email/components` and all: the canvas is not an
 * approximation of the newsletter, it is the newsletter's own markup, styled by
 * the newsletter's own stylesheet. `blocks.tsx` therefore has to stay free of
 * anything that only works on the server — the components themselves are plain
 * React and render in the browser unchanged.
 *
 * Built by a function rather than exported as a constant because the article
 * picker's tag dropdown is populated from the articles themselves, which are not
 * known until they have been fetched — and because every label is translated.
 */
import type { ComponentConfig, Config, Field } from '@puckeditor/core';
import {
  DEFAULT_FOOTER_LEGAL,
  DEFAULT_GUTTER,
  EMAIL_CSS,
  NewsletterBlock,
  adShown,
  isMailchimpImage,
  portraitFromArticle,
  renderBlock,
  teaserFromArticle,
  theme,
} from '@wepublish/newsletter/email';
import type { TFunction } from 'i18next';
import type { ReactElement, ReactNode } from 'react';
import type { ArticleChoice } from './articles';
import {
  formatDate,
  leadExcerpt,
  lookupArticle,
  rememberedTag,
  rememberTag,
  searchArticles,
  tagOptions,
} from './articles';
import {
  CommunityCanvas,
  DailyArticlesCanvas,
  Placeholder,
  QuestionResultCanvas,
  RubricCanvas,
  ShortNewsCanvas,
} from './briefing-canvas';
import type { RubricKind } from './briefing-fields';
import {
  boxProps,
  communityActionsField,
  newsItemProps,
  questionActionsField,
  questionProps,
  questionResultActionsField,
  questionResultCondition,
  questionResultProps,
  RUBRIC_TAG,
  rubricActionsField,
  rubricArticleField,
  shortNewsActionsField,
  sourcesSummary,
} from './briefing-fields';
import {
  applySuggestions,
  ATTENTION_STATUSES as ATTENTION,
  defaultCommunityBoxes,
  knownCrestSize,
  loadCommunitySuggestions,
  loadCrests,
  measureCrest,
  SUGGESTIONS_AVAILABLE,
  withCrests,
} from './community';
import { conditionField, NO_CONDITION } from './condition-field';
import type { Props } from './convert';
import { adProps, toBlock } from './convert';
import { adActionsField } from './ad-fields';
import { lookupDaily } from './daily-articles';
import { dailyArticlesField, dailyProps } from './daily-articles-field';
import { authorProps, loadDuty } from './dienstplan';
import { lookupImage } from './images';
import {
  authorChange,
  authorField,
  greetingActionsField,
  weatherActionsField,
} from './masthead-fields';
import { mediaField } from './media-field';
import { proseField } from './prose-field';
import { issueDay } from './schedule';
import {
  isWeatherKind,
  WEATHER_KINDS,
  WEATHER_LOGOS,
  weatherAlt,
  weatherProps,
} from './weather';
import { loadWeather } from './weather-forecast';
import { loadQuestionResult, SokratesBlockedError } from './sokrates';
import {
  BLANK_EDITS,
  editsOf,
  loadQuestion,
  loadRubricArticles,
  loadShortNews,
  lookupRubric,
  pendingWithTag,
} from './rubric-articles';

/** A crest address complete enough to be worth loading while it is typed. */
const CREST_URL = /^https:\/\/[^\s/]+\.[^\s/]+\/\S+$/;

/**
 * The boxes with every crest size laid in that is already measured for its
 * address, or null when nothing changed. The size is stored with the address
 * it was read from (`crestSizedFor`), so the mail can give the crest a
 * height; one that is not known is drawn by its width alone.
 *
 * Synchronous on purpose: Puck holds every edit to the block until
 * `resolveData` returns and then replaces the block with what it returned,
 * so waiting here for an image would swallow the typing done meanwhile. An
 * unknown crest is measured in the background instead; the next change to
 * the block, or the save (`toBlock`), picks the size up.
 */
function sizedCrests(value: unknown): Props[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  let changed = false;
  const boxes = (value as Props[]).map(box => {
    const url = typeof box.crestUrl === 'string' ? box.crestUrl.trim() : '';

    if (!CREST_URL.test(url) || box.crestSizedFor === url) {
      return box;
    }

    const size = knownCrestSize(url);

    if (size === undefined) {
      // Failures are cached as well, so this loads every address once.
      void measureCrest(url);
    }

    if (!size) {
      return box;
    }

    changed = true;

    return {
      ...box,
      crestWidth: size.width,
      crestHeight: size.height,
      crestSizedFor: url,
    };
  });

  return changed ? boxes : null;
}

interface RootRenderProps {
  children: ReactNode;
}

/** Bajour's Basel Briefing blocks, offered together in their own category. */
const BRIEFING_BLOCKS = [
  'weatherLogo',
  'greeting',
  'portrait',
  'useful',
  'shortNews',
  'question',
  'questionResult',
  'community',
  'dailyArticles',
  'ad',
];

/**
 * Draws a block exactly as the email will, from the props Puck is holding.
 *
 * Puck requires an element back, so an unconvertible block gets a visible
 * placeholder rather than `null` — an empty canvas slot looks like a rendering
 * bug, and a block that silently disappears is worse than one that complains.
 */
/**
 * Teasers are filled from the cached article list using the same function the
 * server uses, and images from the image cache, so the canvas and the sent mail
 * agree on what is shown.
 */
function resolve(block: NewsletterBlock): NewsletterBlock {
  switch (block.type) {
    case 'teaser': {
      const article = lookupArticle(block.articleId);

      return {
        ...block,
        teaser: article ? teaserFromArticle(article) : undefined,
      };
    }
    case 'portrait':
    case 'useful': {
      const article = lookupRubric(block.articleId);

      return {
        ...block,
        teaser: article ? portraitFromArticle(article) : undefined,
      };
    }
    case 'dailyArticles':
      return {
        ...block,
        articles: block.articles.map(entry => {
          const article =
            entry.hidden ? undefined : lookupDaily(entry.articleId);

          return {
            ...entry,
            teaser: article ? teaserFromArticle(article) : undefined,
          };
        }),
      };
    case 'image':
      return { ...block, src: lookupImage(block.imageId)?.url };
    case 'panel':
    case 'question':
      return { ...block, imageUrl: lookupImage(block.imageId)?.url };
    default:
      return block;
  }
}

const drawResolved = (block: NewsletterBlock) => renderBlock(resolve(block), 0);

function draw(t: TFunction, type: string, props: Props): ReactElement {
  // The rubric cards draw what is being typed until it is saved into the
  // article, and a placeholder while there is no article yet.
  if (type === 'portrait' || type === 'useful') {
    return (
      <RubricCanvas
        t={t}
        kind={type}
        props={props}
        draw={drawResolved}
      />
    );
  }

  const block = toBlock(type, props);

  // No «Frage des Tages» since the morning: left out of the save, said here.
  if (!block && type === 'question') {
    return <Placeholder>{t('newsletter.question.none')}</Placeholder>;
  }

  if (block?.type === 'shortNews') {
    return (
      <ShortNewsCanvas
        t={t}
        block={block}
        draw={drawResolved}
      />
    );
  }

  if (block?.type === 'dailyArticles') {
    return (
      <DailyArticlesCanvas
        t={t}
        block={block}
        draw={drawResolved}
      />
    );
  }

  if (type === 'questionResult') {
    return (
      <QuestionResultCanvas
        t={t}
        props={props}
        block={block?.type === 'questionResult' ? block : undefined}
      />
    );
  }

  // A free place goes out as nothing; here it says what to do with it, and
  // why it is empty when the server knows. A picture not in Mailchimp would
  // stop the publish, a picture that failed to copy is missing.
  if (block?.type === 'ad') {
    if (!adShown(block)) {
      return (
        <Placeholder>
          {block.notice ? `${block.notice} ` : ''}
          {t('newsletter.ad.empty')}
        </Placeholder>
      );
    }

    const warning =
      block.imageUrl && !isMailchimpImage(block.imageUrl) ?
        t('newsletter.ad.notInMailchimp')
      : !block.imageUrl && block.notice ? block.notice
      : '';

    if (warning) {
      return (
        <>
          <Placeholder>{warning}</Placeholder>
          {drawResolved(block)}
        </>
      );
    }
  }

  if (block?.type === 'community') {
    return (
      <CommunityCanvas
        t={t}
        id={typeof props.id === 'string' ? props.id : ''}
        block={block}
      />
    );
  }

  if (!block) {
    return (
      <div style={{ padding: 12, color: '#a11' }}>
        {t('newsletter.editor.unknownBlock', { type })}
      </div>
    );
  }

  const drawable = resolve(block);

  // Without an image the mail leaves the logo out; here it would be a block
  // nobody can click on.
  if (drawable.type === 'weatherLogo' && !drawable.imageUrl.trim()) {
    return <Placeholder>{t('newsletter.weather.noImage')}</Placeholder>;
  }

  // The mail leaves an image block without an image out entirely, which in
  // the canvas would be a block nobody can click on to pick one.
  if (drawable.type === 'image' && !drawable.src) {
    return (
      <Placeholder>
        {t('newsletter.editor.pickImage', { alt: drawable.alt })}
      </Placeholder>
    );
  }

  return <>{renderBlock(drawable, 0)}</>;
}

/**
 * One row of the article picker: date, source and title on the first line, the
 * lead underneath.
 *
 * The date is `nowrap` with tabular figures so the dates line up down the column
 * and never break across two lines, while the title — the part that varies most
 * in length — is free to wrap and take the space it needs.
 */
function ArticleRow({ article }: { article: ArticleChoice }) {
  return (
    <div style={{ display: 'grid', gap: 2, lineHeight: 1.35, minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0 8px',
          alignItems: 'baseline',
        }}
      >
        <span
          style={{
            color: '#5c6870',
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formatDate(article.publishedAt)}
        </span>
        {article.preTitle ?
          <span style={{ color: '#195a7d', fontWeight: 600 }}>
            {article.preTitle}
          </span>
        : null}
        <span style={{ fontWeight: 600 }}>{article.title}</span>
      </div>
      <div style={{ color: '#5c6870', fontSize: 13 }}>
        {leadExcerpt(article.lead, 180)}
      </div>
    </div>
  );
}

export interface ConfigOptions {
  /** The medium the editor runs for (`APP_NAME`), lower case. */
  medium?: string;
}

export function createConfig(
  articles: ArticleChoice[],
  t: TFunction,
  { medium = '' }: ConfigOptions = {}
): Config {
  const prose = proseField(t('newsletter.blocks.text.body'));

  /**
   * The Basel Briefing blocks are Bajour's, so only Bajour's editor offers
   * them. The components stay registered everywhere: an issue that has one
   * still draws, and a duplicated Bajour issue does not lose it.
   */
  const offersBriefing = medium === theme.portrait.medium;

  /** The footer's own two prose fields; both offer the merge-tag picker. */
  const footerProse = proseField(t('newsletter.blocks.footer.lines'));
  const legalProse = proseField(t('newsletter.blocks.footer.legal'));

  /**
   * The same `Einzug` on every block, so a column of blocks lines up by default
   * and an editor sets the inset the same way wherever they are.
   *
   * The labels name the pixels because that is what an editor comparing a draft
   * against a sent issue is actually looking for; the values are what the document
   * stores. `theme.space` is where the three measurements are defined.
   */
  const gutterField: Field = {
    type: 'radio',
    label: t('newsletter.blocks.gutter.label'),
    options: [
      {
        label: t('newsletter.blocks.gutter.none', {
          size: theme.space.noGutter,
        }),
        value: 'none',
      },
      {
        label: t('newsletter.blocks.gutter.article', {
          size: theme.space.gutter,
        }),
        value: 'article',
      },
      {
        label: t('newsletter.blocks.gutter.intro', {
          size: theme.space.introGutter,
        }),
        value: 'intro',
      },
    ],
  };

  /**
   * Mailchimp's dynamic content, offered on every block *except* the footer.
   *
   * One shared field like `gutterField`, and the last one in every block's list:
   * it decides who sees the block rather than what the block says, so it reads as
   * a setting on the finished block rather than as part of writing it.
   *
   * The footer is left out on purpose. It is not that the tags would fail there —
   * they would work — but that `missingRequiredFooterTags` checks the *rendered
   * HTML*, where `*|UNSUB|*` sits inside the condition and counts as present. An
   * issue whose closing block was conditional would publish cleanly and reach
   * part of the audience with no way to unsubscribe. `parseDocument` refuses one
   * that arrives from anywhere else.
   */
  const conditionSetting = conditionField(t('newsletter.blocks.condition'));

  /**
   * The article picker, shared by the teaser and the «Basler*in des Tages»
   * card. `initialTag` is read every time the picker opens (see the getter);
   * `remember` is off for the card, so picking one of its fixed-tag articles
   * does not change the tag the next teaser opens on.
   */
  const articleField = (
    label: string,
    initialTag: () => string,
    remember: boolean
  ): Field => ({
    type: 'external',
    label,
    placeholder: t('newsletter.blocks.teaser.pick'),
    showSearch: true,
    filterFields: {
      tag: {
        type: 'select',
        label: t('newsletter.blocks.teaser.tag'),
        options: tagOptions(articles, t('newsletter.blocks.teaser.allTags')),
      },
    },
    // A getter, not a value: the config is built once per session but
    // Puck reads `initialFilters` every time the picker mounts, so this
    // is what lets a tag chosen for one teaser greet the next one.
    get initialFilters() {
      return { tag: initialTag() };
    },
    // The list is already sorted newest-first by `loadArticles`, and
    // filtering preserves that order. Remembering the tag here rides on
    // Puck's own result cache, which skips this call when the same block
    // is filtered by a tag it has already shown — so switching back and
    // forth within one teaser can leave the memory a step behind. It only
    // seeds the next picker, so that costs a dropdown pick, nothing more.
    fetchList: async ({ query, filters }) => {
      const tag = (filters?.tag as string | undefined) ?? '';

      if (remember) {
        rememberTag(tag);
      }

      return searchArticles(articles, query ?? '', tag);
    },
    // Only the id is kept; the title rides along so the chip and the
    // canvas have something to show before the CMS is consulted.
    mapProp: (article: ArticleChoice) => ({
      id: article.id,
      title: article.title,
    }),
    // One column, not four: the row is a two-line card rather than a
    // table of fields, so a long title wraps into its own line instead
    // of squeezing the lead column down to a few words.
    mapRow: (article: ArticleChoice) => ({
      [t('newsletter.blocks.teaser.article')]: <ArticleRow article={article} />,
    }),
    getItemSummary: (article: { title?: string }) =>
      article?.title ?? t('newsletter.blocks.teaser.pick'),
    // The unfiltered list runs to several hundred rows, so say how many
    // the current tag and search actually match.
    renderFooter: ({ items }) => (
      <span>
        {t('newsletter.blocks.teaser.count', {
          count: items.length,
          total: articles.length,
        })}
      </span>
    ),
  });

  /**
   * «Basler*in des Tages» and «Das Nützliche zum Schluss»: an article the
   * newsletter writes itself. Dragged in, the block takes the tag's pending
   * article; with none it is a placeholder whose fields create one, pending
   * for the next morning. Once there is an article the same fields edit it,
   * and «Im Artikel speichern» writes the change into the article.
   */
  const rubricComponent = (
    kind: RubricKind,
    fields: ComponentConfig['fields'],
    defaults: Props
  ): ComponentConfig => ({
    label: t(`newsletter.blocks.${kind}.label`),
    permissions: { insert: offersBriefing },
    fields: {
      article: rubricArticleField(kind, t('newsletter.rubric.articleField')),
      ...fields,
      save: rubricActionsField(kind),
      gutter: gutterField,
      condition: conditionSetting,
    },
    defaultProps: {
      ...BLANK_EDITS,
      ...defaults,
      gutter: DEFAULT_GUTTER[kind],
      condition: NO_CONDITION,
    },
    resolveData: async (data, { trigger }) => {
      const props = data.props as Props;
      let article = props.article as
        { id?: string; title?: string } | undefined;

      if (trigger === 'insert' && !article?.id) {
        const pending = await pendingWithTag(RUBRIC_TAG[kind]).catch(() => []);

        article =
          pending[0] ?
            { id: pending[0].id, title: pending[0].title }
          : undefined;
      }

      if (article?.id) {
        await loadRubricArticles([article.id], {
          refresh: trigger === 'insert',
        }).catch(() => undefined);
      }

      const current = lookupRubric(article?.id);
      let next: Props = { ...props, article };

      // The fields take the article's text when one is chosen, and are
      // cleared when the author switches to writing a new one. Never on any
      // other change, or every keystroke would be undone.
      if (current && props.syncedFor !== current.id) {
        next = { ...next, ...editsOf(current), syncedFor: current.id };
      } else if (!article?.id && props.syncedFor) {
        next = { ...next, ...BLANK_EDITS, syncedFor: undefined };
      }

      const changed = Object.keys({ ...next, ...props }).some(
        key => next[key] !== props[key]
      );

      return changed ? { ...data, props: next } : data;
    },
    render: renderProps => draw(t, kind, renderProps as Props),
  });

  const rubricProse = proseField(t('newsletter.rubric.body'));
  const itemProse = proseField(t('newsletter.shortNews.text'));
  const boxProse = proseField(t('newsletter.community.text'));
  const introProse = proseField(t('newsletter.question.intro'));
  const resultProse = proseField(t('newsletter.questionResult.text'));
  const greetingProse = proseField(t('newsletter.greeting.text'));
  const adProse = proseField(t('newsletter.ad.text'));

  return {
    root: {
      // No fields: subject, sender and preview text are edited in the
      // «Einstellungen» tab, with the title, rather than in a panel that only
      // appears with nothing selected. Empty rather than absent — absent, Puck
      // shows a `title` field of its own.
      fields: {},
      defaultProps: {
        preheader: '',
        subject: '',
        fromName: '',
      },
      // No footer here any more: it is the `footer` block below, which
      // `toPuckData` guarantees every document has. Drawing it here as well is
      // what would give the canvas two closing blocks.
      render: ({ children }: RootRenderProps) => (
        <>
          <style dangerouslySetInnerHTML={{ __html: EMAIL_CSS }} />
          <div
            style={{
              width: theme.contentWidth,
              maxWidth: '100%',
              margin: '0 auto',
              background: theme.color.body,
              fontFamily: theme.font.body,
            }}
          >
            {children}
          </div>
        </>
      ),
    },

    categories: {
      Artikel: {
        title: t('newsletter.categories.articles'),
        components: ['teaser', 'rubric', 'divider'],
      },
      Briefing: {
        title: t('newsletter.categories.briefing'),
        components: offersBriefing ? BRIEFING_BLOCKS : [],
        visible: offersBriefing,
      },
      Inhalt: {
        title: t('newsletter.categories.content'),
        components: ['heading', 'text', 'image', 'panel', 'button'],
      },
      Kopfzeile: {
        title: t('newsletter.categories.header'),
        components: ['meta'],
      },
      // Hidden rather than listed: every issue already has exactly one footer
      // and there is nothing to drag in. `permissions.insert` below refuses the
      // drag as well, so a future category change cannot let a second one in.
      Fusszeile: {
        title: t('newsletter.categories.footer'),
        components: ['footer'],
        visible: false,
      },
      // Where the Briefing blocks go for every other medium. Left out of all
      // categories, Puck would list them under «Other» instead.
      Medium: {
        title: t('newsletter.categories.articles'),
        components: offersBriefing ? [] : BRIEFING_BLOCKS,
        visible: false,
      },
    },

    components: {
      teaser: {
        label: t('newsletter.blocks.teaser.label'),
        fields: {
          article: articleField(
            t('newsletter.blocks.teaser.article'),
            () => rememberedTag(articles),
            true
          ),
          variant: {
            type: 'radio',
            label: t('newsletter.blocks.teaser.variant'),
            options: [
              { label: t('newsletter.blocks.teaser.big'), value: 'big' },
              { label: t('newsletter.blocks.teaser.short'), value: 'short' },
            ],
          },
          // No text fields on purpose. Headline, kicker, lead, link and image
          // belong to the article; editing them here would create a second copy
          // that silently disagrees with the website. Corrections go in the CMS.
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          variant: 'short',
          gutter: DEFAULT_GUTTER.teaser,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'teaser', props as Props),
      },

      portrait: rubricComponent(
        'portrait',
        {
          title: { type: 'text', label: t('newsletter.blocks.portrait.name') },
          preTitle: {
            type: 'text',
            label: t('newsletter.blocks.portrait.preTitle'),
          },
          imageId: mediaField(t('newsletter.rubric.image')),
          body: rubricProse,
        },
        {}
      ),

      useful: rubricComponent(
        'useful',
        {
          title: { type: 'text', label: t('newsletter.blocks.useful.title') },
          imageId: mediaField(t('newsletter.rubric.image')),
          caption: {
            type: 'text',
            label: t('newsletter.blocks.useful.caption'),
          },
          body: rubricProse,
          cta: { type: 'text', label: t('newsletter.blocks.useful.cta') },
        },
        { cta: theme.useful.cta }
      ),

      /**
       * «Die Kurz-News»: everything tagged Kurz-News since the last issue,
       * copied into the block when it is dragged in. Each can be hidden,
       * moved and reworded here without touching the article; one written
       * here can be saved as a Kurz-News of its own, pending for 4 o'clock.
       */
      shortNews: {
        label: t('newsletter.blocks.shortNews.label'),
        permissions: { insert: offersBriefing },
        fields: {
          title: { type: 'text', label: t('newsletter.shortNews.heading') },
          items: {
            type: 'array',
            label: t('newsletter.shortNews.items'),
            arrayFields: {
              hidden: {
                type: 'radio',
                label: t('newsletter.shortNews.visibility'),
                options: [
                  { label: t('newsletter.shortNews.shown'), value: false },
                  {
                    label: t('newsletter.shortNews.hiddenOption'),
                    value: true,
                  },
                ],
              },
              emoji: { type: 'text', label: t('newsletter.shortNews.emoji') },
              title: { type: 'text', label: t('newsletter.shortNews.title') },
              text: itemProse,
            },
            defaultItemProps: {
              articleId: '',
              hidden: false,
              emoji: '',
              title: '',
              text: '',
            },
            getItemSummary: (item: Props) =>
              [
                item.hidden ?
                  `🚫 ${t('newsletter.shortNews.hiddenOption')} ·`
                : '',
                typeof item.emoji === 'string' ? item.emoji : '',
                (typeof item.title === 'string' && item.title.trim()) ||
                  t('newsletter.shortNews.untitled'),
                item.articleId ? '' : `· ${t('newsletter.shortNews.local')}`,
              ]
                .filter(Boolean)
                .join(' '),
          },
          actions: shortNewsActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          title: theme.shortNews.heading,
          items: [],
          gutter: DEFAULT_GUTTER.shortNews,
          condition: NO_CONDITION,
        },
        resolveData: async (data, { trigger }) => {
          if (trigger !== 'insert') {
            return data;
          }

          const items = await loadShortNews().catch(() => []);

          return {
            ...data,
            props: { ...data.props, items: items.map(newsItemProps) },
          };
        },
        render: props => draw(t, 'shortNews', props as Props),
      },

      /**
       * The «Frage des Tages», if one was made since the morning: question,
       * context and answers copied into the block, so they can be adapted for
       * the mail; the answers vote in one click.
       */
      question: {
        label: t('newsletter.blocks.question.label'),
        permissions: { insert: offersBriefing },
        fields: {
          title: { type: 'text', label: t('newsletter.question.heading') },
          imageId: mediaField(t('newsletter.question.image')),
          question: {
            type: 'textarea',
            label: t('newsletter.question.question'),
          },
          intro: introProse,
          answers: {
            type: 'array',
            label: t('newsletter.question.answers'),
            // The answers are the poll's: one added here would have no vote
            // behind its link. Removing one only leaves it out of the mail.
            max: 0,
            arrayFields: {
              label: { type: 'text', label: t('newsletter.question.answer') },
            },
            getItemSummary: (item: Props) =>
              typeof item.label === 'string' ? item.label : '',
          },
          cta: { type: 'text', label: t('newsletter.question.cta') },
          actions: questionActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          articleId: '',
          pollId: '',
          url: '',
          imageId: '',
          title: theme.question.heading,
          question: '',
          intro: '',
          answers: [],
          cta: theme.question.cta,
          gutter: DEFAULT_GUTTER.question,
          condition: NO_CONDITION,
        },
        resolveData: async (data, { trigger }) => {
          if (trigger !== 'insert') {
            return data;
          }

          const found = await loadQuestion().catch(() => null);

          return found ?
              { ...data, props: { ...data.props, ...questionProps(found) } }
            : data;
        },
        render: props => draw(t, 'question', props as Props),
      },

      /**
       * The Gemeinde boxes: one per Gemeinde, each sent only to the
       * postcodes it lists (Mailchimp dynamic content), with its crest and
       * colour. Folded or not in the canvas, the whole block is sent, and
       * it moves as one.
       */
      community: {
        label: t('newsletter.blocks.community.label'),
        permissions: { insert: offersBriefing },
        fields: {
          title: { type: 'text', label: t('newsletter.community.heading') },
          collapsed: {
            type: 'radio',
            label: t('newsletter.community.view'),
            options: [
              { label: t('newsletter.community.expanded'), value: false },
              { label: t('newsletter.community.collapsed'), value: true },
            ],
          },
          boxes: {
            type: 'array',
            label: t('newsletter.community.boxes'),
            arrayFields: {
              label: { type: 'text', label: t('newsletter.community.label') },
              zips: { type: 'text', label: t('newsletter.community.zips') },
              title: { type: 'text', label: t('newsletter.community.title') },
              crestUrl: {
                type: 'text',
                label: t('newsletter.community.crestUrl'),
              },
              color: { type: 'text', label: t('newsletter.community.color') },
              href: { type: 'text', label: t('newsletter.community.href') },
              text: boxProse,
            },
            defaultItemProps: {
              label: '',
              zips: '',
              title: '',
              color: theme.community.color,
              crestUrl: '',
              href: '',
              text: '',
            },
            getItemSummary: (item: Props) => {
              const label =
                (typeof item.label === 'string' && item.label.trim()) ||
                t('newsletter.community.unnamed');
              const zips = typeof item.zips === 'string' ? item.zips : '';
              const hasText =
                typeof item.text === 'string' && item.text.trim() !== '';
              const empty =
                hasText ? '' : ` · ${t('newsletter.community.emptyBox')}`;
              const noCrest =
                (
                  hasText &&
                  !(typeof item.crestUrl === 'string' && item.crestUrl.trim())
                ) ?
                  ` · ${t('newsletter.community.noCrest')}`
                : '';

              const reports = sourcesSummary(
                Array.isArray(item.sources) ?
                  (item.sources as Props[]).map(source => ({
                    id: String(source.id),
                    status:
                      typeof source.status === 'string' ? source.status : '',
                  }))
                : [],
                t
              );
              const flagged =
                (hasText && (!zips.trim() || noCrest !== '')) ||
                (Array.isArray(item.sources) &&
                  (item.sources as Props[]).some(
                    source =>
                      typeof source.status === 'string' &&
                      ATTENTION.has(source.status)
                  ));

              return `${flagged ? '⚠️ ' : ''}${label}${zips ? ` (${zips})` : ` · ${t('newsletter.community.noZips')}`}${noCrest}${empty}${reports ? ` · ${reports}` : ''}`;
            },
          },
          field: { type: 'text', label: t('newsletter.community.field') },
          actions: communityActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          title: theme.community.heading,
          field: theme.community.field,
          collapsed: false,
          boxes: defaultCommunityBoxes().map(boxProps),
          gutter: DEFAULT_GUTTER.community,
          condition: NO_CONDITION,
        },
        resolveData: (data, { trigger }) => {
          const sized = (props: Props) => {
            const boxes = sizedCrests(props.boxes);

            return boxes || props !== data.props ?
                { ...data, props: { ...props, ...(boxes ? { boxes } : {}) } }
              : data;
          };

          // Every other change returns at once: nothing here may wait, or
          // Puck would hold the block's typing back meanwhile.
          if (trigger !== 'insert' || !SUGGESTIONS_AVAILABLE) {
            return sized(data.props as Props);
          }

          // Freshly inserted, the boxes are still empty: nothing to overwrite.
          // Only texts meant for this issue go in unasked — the Dorfkönig
          // shows the day already sent until the afternoon, and the button
          // is where that is said.
          return loadCommunitySuggestions()
            .catch(() => null)
            .then(async loaded => {
              if (
                !loaded?.suggestions.length ||
                !loaded.productionDay ||
                loaded.issueDay !== issueDay()
              ) {
                return sized(data.props as Props);
              }

              const boxes = applySuggestions(
                defaultCommunityBoxes(),
                loaded.suggestions
              ).map(boxProps);

              // A Gemeinde new to the Dorfkönig comes without a crest: its
              // own from Mailchimp's file manager, found by its name.
              return sized({
                ...(data.props as Props),
                boxes: withCrests(boxes, await loadCrests(boxes)) ?? boxes,
              });
            });
        },
        render: props => draw(t, 'community', props as Props),
      },

      /**
       * The result of yesterday's «Frage des Tages», written by Sokrates for
       * this issue's date: the chart above a paragraph, copied in when the
       * block is dragged in and reworded here for the mail only. It goes
       * only to those who voted — Mailchimp's FDT field holds the question
       * article's slug for them, so the condition row starts as «FDT is
       * <slug>» and loading fills the slug in.
       */
      questionResult: {
        label: t('newsletter.blocks.questionResult.label'),
        permissions: { insert: offersBriefing },
        fields: {
          date: {
            type: 'text',
            label: t('newsletter.questionResult.date'),
          },
          title: {
            type: 'text',
            label: t('newsletter.questionResult.heading'),
          },
          text: resultProse,
          actions: questionResultActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          date: '',
          question: '',
          title: theme.questionResult.heading,
          text: '',
          url: '',
          imageUrl: '',
          alt: '',
          gutter: DEFAULT_GUTTER.questionResult,
          condition: questionResultCondition(''),
        },
        resolveData: async (data, { trigger }) => {
          if (trigger !== 'insert') {
            return data;
          }

          const date = issueDay();
          let found: Awaited<ReturnType<typeof loadQuestionResult>> = null;
          let loadError = '';

          try {
            found = await loadQuestionResult(date);
          } catch (cause) {
            // Said on the canvas, so nobody waits for a result that cannot
            // arrive.
            loadError =
              cause instanceof SokratesBlockedError ? 'blocked' : 'error';
          }

          return {
            ...data,
            props: {
              ...data.props,
              date,
              loadError,
              ...(found ? questionResultProps(found, data.props) : {}),
            },
          };
        },
        render: props => draw(t, 'questionResult', props as Props),
      },

      /**
       * An ad: the issue gets the day's bookings when it is created, the
       * author moves them and may correct a typo. «Anzeigen laden» puts the
       * bookings in again, and when the ad system is down an ad is dragged
       * in and filled by hand. Empty, it is a free place and not sent.
       */
      ad: {
        label: t('newsletter.blocks.ad.label'),
        permissions: { insert: offersBriefing },
        fields: {
          actions: adActionsField(),
          label: { type: 'text', label: t('newsletter.ad.label') },
          sponsor: { type: 'text', label: t('newsletter.ad.sponsor') },
          imageUrl: { type: 'text', label: t('newsletter.ad.imageUrl') },
          alt: { type: 'textarea', label: t('newsletter.ad.alt') },
          credit: { type: 'text', label: t('newsletter.ad.credit') },
          href: { type: 'text', label: t('newsletter.ad.href') },
          title: { type: 'text', label: t('newsletter.ad.title') },
          text: adProse,
          linkLabel: { type: 'text', label: t('newsletter.ad.linkLabel') },
          linkHref: { type: 'text', label: t('newsletter.ad.linkHref') },
          background: { type: 'text', label: t('newsletter.ad.background') },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          ...adProps({
            label: theme.ad.label,
            sponsor: '',
            alt: '',
            credit: 'Bild: zVg',
            title: '',
            text: [],
          }),
          gutter: DEFAULT_GUTTER.ad,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'ad', props as Props),
      },

      /**
       * Bajour's logo with the day's weather over the j, from MeteoSwiss'
       * forecast for Basel on the issue's day: loaded when the block is
       * dragged in, the logo changeable by hand, the alt text too.
       */
      weatherLogo: {
        label: t('newsletter.blocks.weatherLogo.label'),
        permissions: { insert: offersBriefing },
        fields: {
          kind: {
            type: 'select',
            label: t('newsletter.weather.kind'),
            options: WEATHER_KINDS.map(kind => ({
              value: kind,
              label: t(`newsletter.weather.kinds.${kind}`),
            })),
          },
          alt: { type: 'textarea', label: t('newsletter.weather.alt') },
          href: { type: 'text', label: t('newsletter.weather.href') },
          actions: weatherActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          ...weatherProps('', null),
          href: theme.weatherLogo.href,
          gutter: DEFAULT_GUTTER.weatherLogo,
          condition: NO_CONDITION,
        },
        resolveData: async (data, { changed, trigger }) => {
          const props = data.props as Props;

          if (trigger === 'insert') {
            const day = issueDay();
            const forecast = await loadWeather(day).catch(() => null);

            return {
              ...data,
              props: { ...props, ...weatherProps(day, forecast) },
            };
          }

          // Another logo picked: its image, and an alt text that says so.
          if (changed.kind && isWeatherKind(props.kind)) {
            const url = WEATHER_LOGOS[props.kind].url;

            if (url !== props.imageUrl) {
              return {
                ...data,
                props: {
                  ...props,
                  imageUrl: url,
                  alt: weatherAlt(
                    props.kind,
                    typeof props.day === 'string' ? props.day : undefined,
                    typeof props.weather === 'string' ?
                      props.weather
                    : undefined
                  ),
                },
              };
            }
          }

          return data;
        },
        render: props => draw(t, 'weatherLogo', props as Props),
      },

      /**
       * «Guten Morgen *|FNAME|*» with the author's photo beside it, then
       * the author's own lines. The author comes from the Dienstplan once
       * it is connected, and is picked from the list until then.
       */
      greeting: {
        label: t('newsletter.blocks.greeting.label'),
        permissions: { insert: offersBriefing },
        fields: {
          author: authorField(t('newsletter.greeting.author')),
          text: greetingProse,
          imageUrl: { type: 'text', label: t('newsletter.greeting.imageUrl') },
          authorUrl: {
            type: 'text',
            label: t('newsletter.greeting.authorUrl'),
          },
          actions: greetingActionsField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          ...authorProps(undefined),
          day: '',
          text: '',
          gutter: DEFAULT_GUTTER.greeting,
          condition: NO_CONDITION,
        },
        resolveData: async (data, { changed, trigger }) => {
          const props = data.props as Props;

          if (trigger === 'insert') {
            const day = issueDay();
            const duty = await loadDuty(day).catch(() => null);

            return {
              ...data,
              props: { ...props, day, ...(duty ? authorProps(duty) : {}) },
            };
          }

          if (changed.author && typeof props.author === 'string') {
            const known = authorChange(props.author);
            const differs = Object.entries(known).some(
              ([key, value]) => props[key] !== value
            );

            return differs ? { ...data, props: { ...props, ...known } } : data;
          }

          return data;
        },
        render: props => draw(t, 'greeting', props as Props),
      },

      /**
       * «Bajour-Artikel des Tages»: what appeared since the last issue went
       * out, and what goes live before this one does, as cards. Dragged in,
       * it lists that window's articles, the Briefing's own rubrics unticked;
       * the panel unticks, reorders, loads again and adds by hand.
       */
      dailyArticles: {
        label: t('newsletter.blocks.dailyArticles.label'),
        permissions: { insert: offersBriefing },
        fields: {
          title: { type: 'text', label: t('newsletter.daily.heading') },
          articles: dailyArticlesField(),
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          title: theme.dailyArticles.heading,
          articles: [],
          day: '',
          gutter: DEFAULT_GUTTER.dailyArticles,
          condition: NO_CONDITION,
        },
        resolveData: async (data, { trigger }) => {
          if (trigger !== 'insert') {
            return data;
          }

          const day = issueDay();
          // Failed: an empty list for this issue, whose canvas and panel
          // offer «Neu laden».
          const filled = await dailyProps(day).catch(() => ({ day }));

          return { ...data, props: { ...data.props, ...filled } };
        },
        render: props => draw(t, 'dailyArticles', props as Props),
      },

      rubric: {
        label: t('newsletter.blocks.rubric.label'),
        fields: {
          name: { type: 'text', label: t('newsletter.blocks.rubric.name') },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          name: 'Solar',
          gutter: DEFAULT_GUTTER.rubric,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'rubric', props as Props),
      },

      heading: {
        label: t('newsletter.blocks.heading.label'),
        fields: {
          text: { type: 'text', label: t('newsletter.blocks.heading.text') },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          text: 'Titel der Ausgabe',
          gutter: DEFAULT_GUTTER.heading,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'heading', props as Props),
      },

      text: {
        label: t('newsletter.blocks.text.label'),
        fields: {
          body: prose,
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          body: '',
          gutter: DEFAULT_GUTTER.text,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'text', props as Props),
      },

      image: {
        label: t('newsletter.blocks.image.label'),
        fields: {
          imageId: mediaField(t('newsletter.blocks.image.image')),
          alt: { type: 'text', label: t('newsletter.blocks.image.alt') },
          href: { type: 'text', label: t('newsletter.blocks.image.href') },
          caption: {
            type: 'text',
            label: t('newsletter.blocks.image.caption'),
          },
          // No width and no border: an image spans the column its Einzug leaves,
          // so it lines up with the text above and below it by construction.
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          imageId: '',
          alt: '',
          href: '',
          caption: '',
          gutter: DEFAULT_GUTTER.image,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'image', props as Props),
      },

      panel: {
        label: t('newsletter.blocks.panel.label'),
        fields: {
          title: { type: 'text', label: t('newsletter.blocks.panel.title') },
          body: prose,
          imageId: mediaField(t('newsletter.blocks.panel.image')),
          linkLabel: {
            type: 'text',
            label: t('newsletter.blocks.panel.linkLabel'),
          },
          linkHref: {
            type: 'text',
            label: t('newsletter.blocks.panel.linkHref'),
          },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          title: 'Gewusst?',
          body: '',
          imageId: '',
          linkLabel: '',
          linkHref: '',
          gutter: DEFAULT_GUTTER.panel,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'panel', props as Props),
      },

      button: {
        label: t('newsletter.blocks.button.label'),
        fields: {
          label: { type: 'text', label: t('newsletter.blocks.button.text') },
          href: { type: 'text', label: t('newsletter.blocks.button.href') },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          label: 'Jetzt unterstützen',
          href: 'https://www.ee-news.ch/',
          gutter: DEFAULT_GUTTER.button,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'button', props as Props),
      },

      meta: {
        label: t('newsletter.blocks.meta.label'),
        fields: {
          left: { type: 'text', label: t('newsletter.blocks.meta.left') },
          right: { type: 'text', label: t('newsletter.blocks.meta.right') },
          gutter: gutterField,
          condition: conditionSetting,
        },
        defaultProps: {
          left: 'Newsletter',
          right: '',
          gutter: DEFAULT_GUTTER.meta,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'meta', props as Props),
      },

      divider: {
        label: t('newsletter.blocks.divider.label'),
        fields: { gutter: gutterField, condition: conditionSetting },
        defaultProps: {
          gutter: DEFAULT_GUTTER.divider,
          condition: NO_CONDITION,
        },
        render: props => draw(t, 'divider', props as Props),
      },

      /**
       * The closing block, pinned.
       *
       * A block, so an editor can click it in the canvas and edit it like any
       * other — but not optional, so every permission that could lose it is
       * denied: no drag, no duplicate, no delete, no insert (the drawer entry is
       * hidden too), and `toPuckData` puts exactly one in every document.
       *
       * `Rechtliches` starts from `DEFAULT_FOOTER_LEGAL`, so an editor who never
       * touches it sends the same notice as last week, and one who does still has
       * the publish check refusing an issue that lost `*|UNSUB|*` or the address.
       */
      footer: {
        label: t('newsletter.blocks.footer.label'),
        permissions: {
          drag: false,
          duplicate: false,
          delete: false,
          insert: false,
        },
        fields: {
          title: { type: 'text', label: t('newsletter.blocks.footer.title') },
          lines: footerProse,
          legal: legalProse,
          gutter: gutterField,
        },
        defaultProps: {
          title: 'ee-news.ch',
          lines: '',
          legal: DEFAULT_FOOTER_LEGAL.join('\n'),
          gutter: DEFAULT_GUTTER.footer,
        },
        render: props => draw(t, 'footer', props as Props),
      },
    },
  };
}
