/**
 * How the Basel Briefing blocks draw in the canvas where that differs from the
 * mail: a rubric card being written shows the text as typed, a placeholder
 * says what is missing, hidden Kurz-News are counted, and the Gemeinde block
 * folds down to a labelled bar. Everything here that is not `renderBlock` is
 * canvas-only and never reaches a subscriber.
 */
import { registerOverlayPortal, useGetPuck } from '@puckeditor/core';
import type { NewsletterBlock, Teaser } from '@wepublish/newsletter/email';
import {
  CommunityBoxView,
  DEFAULT_GUTTER,
  markupBody,
  QuestionResultView,
  renderBlock,
  shownBoxes,
  shownDailyArticles,
  theme,
} from '@wepublish/newsletter/email';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import type { RubricKind } from './briefing-fields';
import { editsFromProps, RUBRIC_TAG, sourcesSummary } from './briefing-fields';
import { needsAttention } from './community';
import type { Props } from './convert';
import { toBlock } from './convert';
import { dailyDay, goesLiveLate, lookupDaily } from './daily-articles';
import { lookupImage } from './images';
import { toLines } from './lines';
import { editsOf, isBlank, lookupRubric, sameEdits } from './rubric-articles';
import {
  formatDay,
  formatMoment,
  issueDay,
  issueWindow,
  nextAt,
  SCHEDULE,
} from './schedule';

const NOTE_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** A canvas-only line above or below a block. */
export function CanvasNote({
  children,
  tone = 'info',
}: {
  children: ReactNode;
  tone?: 'info' | 'warning';
}) {
  return (
    <div
      style={{
        margin: `${theme.space.block} ${theme.space.gutter} 0`,
        padding: '6px 10px',
        borderRadius: 4,
        background: tone === 'warning' ? '#fff4e5' : '#eef4f8',
        color: tone === 'warning' ? '#663c00' : '#1d3d52',
        fontFamily: NOTE_FONT,
        fontSize: 13,
        lineHeight: 1.4,
      }}
    >
      {children}
    </div>
  );
}

/** The canvas's stand-in for a block that has nothing to show yet. */
export function Placeholder({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        margin: `${theme.space.block} ${theme.space.gutter}`,
        padding: theme.space.section,
        border: `1px dashed ${theme.color.rule}`,
        color: theme.color.brand,
        fontFamily: theme.font.body,
        textAlign: 'center',
      }}
    >
      {children}
    </div>
  );
}

/**
 * A rubric card: the article as the mail will show it when the fields match
 * it, otherwise the card as typed with a note that it is not saved yet — or,
 * with nothing typed and no article, a placeholder saying how to make one.
 */
export function RubricCanvas({
  t,
  kind,
  props,
  draw,
}: {
  t: TFunction;
  kind: RubricKind;
  props: Props;
  draw: (block: NewsletterBlock) => ReactNode;
}) {
  const article = props.article as { id?: string } | undefined;
  const current = lookupRubric(article?.id);
  const edits = editsFromProps(props);
  const tag = RUBRIC_TAG[kind];
  const block = toBlock(kind, props);

  if (current && block && sameEdits(edits, editsOf(current))) {
    return <>{draw(block)}</>;
  }

  // An article the API no longer returns: drawn as the mail will draw it,
  // with the «konnte nicht geladen werden» note.
  if (!current && block && isBlank(edits)) {
    return <>{draw(block)}</>;
  }

  if (!current && isBlank(edits)) {
    return (
      <Placeholder>
        {t('newsletter.rubric.empty', {
          tag,
          at: formatMoment(nextAt(SCHEDULE.rubric)),
        })}
      </Placeholder>
    );
  }

  const image = lookupImage(edits.imageId);
  const teaser: Teaser = {
    title: edits.title.trim() || '…',
    kicker: edits.preTitle.trim() || undefined,
    lead: '',
    url: current?.url ?? '#',
    imageUrl: image?.url ?? undefined,
    imageSource: image?.source?.trim() || undefined,
    imageCaption: edits.caption.trim() || undefined,
    body: markupBody(toLines(edits.body)),
  };
  const preview: NewsletterBlock =
    kind === 'useful' ?
      {
        type: 'useful',
        articleId: current?.id ?? '',
        cta: typeof props.cta === 'string' ? props.cta : '',
        teaser,
      }
    : { type: 'portrait', articleId: current?.id ?? '', teaser };

  return (
    <>
      <CanvasNote tone="warning">
        {current ?
          t('newsletter.rubric.unsavedCanvas')
        : t('newsletter.rubric.placeholderCanvas', {
            tag,
            at: formatMoment(nextAt(SCHEDULE.rubric)),
          })
        }
      </CanvasNote>
      {renderBlock(
        { ...preview, gutter: block?.gutter, condition: block?.condition },
        0
      )}
    </>
  );
}

/** The Kurz-News as mailed, plus how many are hidden from it. */
export function ShortNewsCanvas({
  t,
  block,
  draw,
}: {
  t: TFunction;
  block: Extract<NewsletterBlock, { type: 'shortNews' }>;
  draw: (block: NewsletterBlock) => ReactNode;
}) {
  const hidden = block.items.filter(item => item.hidden).length;
  const shown = block.items.length - hidden;

  return (
    <>
      {shown ?
        draw(block)
      : <Placeholder>{t('newsletter.shortNews.empty')}</Placeholder>}
      {hidden ?
        <CanvasNote>
          {t('newsletter.shortNews.hidden', { count: hidden })}
        </CanvasNote>
      : null}
    </>
  );
}

/**
 * The Gemeinde block: a bar that names it and folds it, then — unfolded —
 * every box with the postcodes it goes to, and a warning where its crest is
 * missing. The bar's button is registered as
 * an overlay portal, the one way a click inside a Puck component reaches it.
 */
export function CommunityCanvas({
  t,
  id,
  block,
}: {
  t: TFunction;
  id: string;
  block: Extract<NewsletterBlock, { type: 'community' }>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const getPuck = useGetPuck();
  const boxes = shownBoxes(block);
  const field = block.field.trim() || theme.community.field;

  useEffect(
    () => registerOverlayPortal(button.current, { disableDrag: true }),
    []
  );

  const toggle = () => {
    const { getItemById, getSelectorForId, dispatch } = getPuck();
    const item = getItemById(id);
    const at = getSelectorForId(id);

    if (!item || !at) {
      return;
    }

    dispatch({
      type: 'replace',
      destinationIndex: at.index,
      destinationZone: at.zone,
      data: {
        ...item,
        props: { ...item.props, collapsed: !block.collapsed },
      },
    });
  };

  return (
    <div style={{ margin: `${theme.space.block} 0` }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          margin: `0 ${theme.space.gutter}`,
          padding: '10px 12px',
          borderRadius: 6,
          background: '#1d3d52',
          color: '#ffffff',
          fontFamily: NOTE_FONT,
          fontSize: 14,
        }}
      >
        <span style={{ fontSize: 18 }}>📍</span>
        <span style={{ flex: 1 }}>
          <strong>{t('newsletter.community.bar')}</strong>
          {' · '}
          {t('newsletter.community.barCount', {
            count: boxes.length,
            total: block.boxes.length,
            field,
          })}
          {block.collapsed ?
            ` · ${t('newsletter.community.collapsedNote')}`
          : ''}
        </span>
        <button
          ref={button}
          type="button"
          onClick={toggle}
          style={{
            border: '1px solid #ffffff',
            borderRadius: 4,
            background: 'transparent',
            color: '#ffffff',
            padding: '4px 10px',
            cursor: 'pointer',
            fontFamily: NOTE_FONT,
            fontSize: 13,
          }}
        >
          {block.collapsed ?
            t('newsletter.community.expand')
          : t('newsletter.community.collapse')}
        </button>
      </div>

      {block.collapsed ?
        null
      : boxes.length ?
        boxes.map((box, index) => (
          <div key={index}>
            <CanvasNote
              tone={box.sources?.some(needsAttention) ? 'warning' : 'info'}
            >
              {t('newsletter.community.boxFor', {
                label: box.label || box.title,
                zips: box.zips.join(', '),
                field,
              })}
              {box.sources?.length ?
                ` · ${t('newsletter.community.fromDorfkoenig', {
                  reports: sourcesSummary(box.sources, t),
                })}`
              : ''}
            </CanvasNote>
            {!box.crestUrl ?
              <CanvasNote tone="warning">
                {t('newsletter.community.noCrestHint')}
              </CanvasNote>
            : null}
            <CommunityBoxView
              block={block}
              box={box}
            />
          </div>
        ))
      : <Placeholder>{t('newsletter.community.empty')}</Placeholder>}
    </div>
  );
}

/**
 * The result of yesterday's question: who it goes to above the box, and the
 * box itself. Drawn before the condition row is filled too, so the paragraph
 * can be read, with a warning that it is not sent until it is; and with a
 * warning when it was written for another issue than the one being built.
 */
export function QuestionResultCanvas({
  t,
  props,
  block,
}: {
  t: TFunction;
  props: Props;
  block: Extract<NewsletterBlock, { type: 'questionResult' }> | undefined;
}) {
  const today = issueDay();
  const date = (typeof props.date === 'string' && props.date.trim()) || today;
  if (!block?.text.length) {
    return props.loadError === 'blocked' || props.loadError === 'error' ?
        <Placeholder>
          {t(
            props.loadError === 'blocked' ?
              'newsletter.questionResult.blocked'
            : 'newsletter.questionResult.failed'
          )}
        </Placeholder>
      : <Placeholder>
          {t('newsletter.questionResult.empty', { day: formatDay(date) })}
        </Placeholder>;
  }

  return (
    <>
      {date < today ?
        <CanvasNote tone="warning">
          {t('newsletter.questionResult.otherDay', {
            day: formatDay(date),
            today: formatDay(today),
          })}
        </CanvasNote>
      : null}
      {block.condition?.kind === 'field' ?
        <CanvasNote>
          {t('newsletter.questionResult.onlyFor', {
            field: block.condition.field,
            slug: block.condition.value,
            day: formatDay(date),
          })}
        </CanvasNote>
      : <CanvasNote tone="warning">
          {t('newsletter.questionResult.noSlugCanvas', {
            field: theme.questionResult.field,
          })}
        </CanvasNote>
      }
      <QuestionResultView
        block={block}
        gutter={block.gutter ?? DEFAULT_GUTTER.questionResult}
      />
    </>
  );
}

/**
 * «Bajour-Artikel des Tages»: the cards as the mail shows them, with notes on
 * what the mail leaves out or would get wrong — a list from an earlier issue,
 * an article that goes live only after the issue, unticked ones.
 */
export function DailyArticlesCanvas({
  t,
  block,
  draw,
}: {
  t: TFunction;
  block: Extract<NewsletterBlock, { type: 'dailyArticles' }>;
  draw: (block: NewsletterBlock) => ReactNode;
}) {
  const issue = issueDay();
  const { day, stale } = dailyDay(block.day, issue);
  const shown = shownDailyArticles(block);
  const hidden = block.articles.length - shown.length;
  const late = shown.flatMap(({ articleId }) => {
    const article = lookupDaily(articleId);

    return article && goesLiveLate(article, day) ? [article.title] : [];
  });

  if (!shown.length) {
    return (
      <Placeholder>
        {block.articles.length ?
          t('newsletter.daily.allHidden')
        : t('newsletter.daily.empty', {
            from: formatMoment(issueWindow(day).from),
          })
        }
      </Placeholder>
    );
  }

  return (
    <>
      {stale ?
        <CanvasNote tone="warning">
          {t('newsletter.daily.stale', {
            day: formatDay(day),
            issue: formatDay(issue),
          })}
        </CanvasNote>
      : null}
      {late.length ?
        <CanvasNote tone="warning">
          {t('newsletter.daily.lateCanvas', {
            count: late.length,
            titles: late.join(', '),
          })}
        </CanvasNote>
      : null}
      {hidden ?
        <CanvasNote>
          {t('newsletter.daily.hiddenCanvas', { count: hidden })}
        </CanvasNote>
      : null}
      {draw(block)}
    </>
  );
}
