/**
 * The panel controls of the Basel Briefing blocks that reach beyond the issue:
 * choosing, creating and saving the «Basler*in des Tages» and «Das Nützliche
 * zum Schluss» articles, loading and publishing Kurz-News, reloading the
 * «Frage des Tages» and the Gemeinde suggestions.
 *
 * Custom fields render in the editor's own document, inside Puck's provider,
 * so they can use hooks, call the API and change the selected block through
 * `useGetPuck`. A change written that way skips `resolveData`, so every patch
 * here sets everything the block needs itself.
 */
import {
  Alert,
  Button,
  Link,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { CustomField } from '@puckeditor/core';
import { createUsePuck, useGetPuck } from '@puckeditor/core';
import type {
  CommunityBox,
  CommunitySource,
  MergeCondition,
  NewsItem,
} from '@wepublish/newsletter/email';
import { theme } from '@wepublish/newsletter/email';
import { humanizeError } from '@wepublish/ui/editor';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommunitySuggestions } from './community';
import {
  applySuggestions,
  loadCommunitySuggestions,
  loadCrests,
  needsAttention,
  overwrittenBoxes,
  SUGGESTIONS_AVAILABLE,
  toZips,
  withCrests,
} from './community';
import type { Props } from './convert';
import { boxProps } from './convert';
import { fromLines, toLines } from './lines';
import type { RubricArticle, RubricEdits } from './rubric-articles';
import {
  createRubricArticle,
  createShortNewsArticle,
  editsOf,
  isBlank,
  loadQuestion,
  loadShortNews,
  lookupRubric,
  pendingWithTag,
  sameEdits,
  saveRubricArticle,
} from './rubric-articles';
import {
  formatDay,
  formatMoment,
  issueDay,
  nextAt,
  SCHEDULE,
} from './schedule';
import type { QuestionResultContent } from './sokrates';
import { loadQuestionResult, SokratesBlockedError } from './sokrates';

const usePuckSelector = createUsePuck();

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/** The two rubric cards, and what differs between them. */
export type RubricKind = 'portrait' | 'useful';

export const RUBRIC_TAG: Record<RubricKind, string> = {
  portrait: theme.portrait.tag,
  useful: theme.useful.tag,
};

/** The edit fields as the block's props hold them. */
export function editsFromProps(props: Props): RubricEdits {
  return {
    title: str(props.title),
    preTitle: str(props.preTitle),
    body: str(props.body),
    imageId: str(props.imageId),
    caption: str(props.caption),
  };
}

/**
 * Overwrites a block's props by id, wherever it is now. By id rather than the
 * selection: a save takes a moment, and the author may have clicked elsewhere.
 */
export function usePatchBlock() {
  const getPuck = useGetPuck();

  return (id: string, patch: (props: Props) => Props) => {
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
        props: { ...patch(item.props as Props), id } as typeof item.props,
      },
    });
  };
}

/** The selected block's props, kept current. */
export function useSelectedProps(): Props {
  return (usePuckSelector(state => state.selectedItem?.props) ?? {}) as Props;
}

function statusLine(
  article: RubricArticle,
  t: ReturnType<typeof useTranslation>['t']
): string {
  const at = article.scheduledAt ? formatMoment(article.scheduledAt) : '';

  switch (article.status) {
    case 'pending':
      return t('newsletter.rubric.statusPending', { at });
    case 'published':
      return t('newsletter.rubric.statusPublished', { at });
    default:
      return t('newsletter.rubric.statusDraft');
  }
}

/* ------------------------------------------------- choosing the article */

function RubricArticlePicker({
  kind,
  value,
  onChange,
}: {
  kind: RubricKind;
  value: { id?: string; title?: string } | undefined;
  onChange: (next: { id: string; title: string } | undefined) => void;
}) {
  const { t } = useTranslation();
  const tag = RUBRIC_TAG[kind];
  const [pending, setPending] = useState<RubricArticle[]>([]);
  const [error, setError] = useState('');
  const current = lookupRubric(value?.id);

  useEffect(() => {
    let live = true;

    pendingWithTag(tag)
      .then(found => {
        if (live) {
          setPending(found);
        }
      })
      .catch(cause => {
        if (live) {
          setError(humanizeError(cause));
        }
      });

    return () => {
      live = false;
    };
  }, [tag, value?.id]);

  const options =
    current && !pending.some(({ id }) => id === current.id) ?
      [current, ...pending]
    : pending;

  return (
    <Stack spacing={1.5}>
      <TextField
        select
        size="small"
        label={t('newsletter.rubric.article', { tag })}
        value={value?.id ?? ''}
        onChange={event => {
          const id = event.target.value;
          const chosen = options.find(article => article.id === id);

          onChange(chosen ? { id: chosen.id, title: chosen.title } : undefined);
        }}
      >
        <MenuItem value="">{t('newsletter.rubric.new')}</MenuItem>
        {options.map(article => (
          <MenuItem
            key={article.id}
            value={article.id}
          >
            {`${article.title} · ${statusLine(article, t)}`}
          </MenuItem>
        ))}
      </TextField>

      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {current ?
          statusLine(current, t)
        : t('newsletter.rubric.statusPlaceholder', {
            tag,
            at: formatMoment(nextAt(SCHEDULE.rubric)),
          })
        }
        {current ?
          <>
            {' · '}
            <Link
              href={`/articles/edit/${current.id}`}
              target="_blank"
              rel="noopener"
            >
              {t('newsletter.rubric.openArticle')}
            </Link>
          </>
        : null}
      </Typography>

      {!current && !pending.length && !error ?
        <Typography
          variant="body2"
          sx={{ color: 'text.secondary' }}
        >
          {t('newsletter.rubric.noPending', { tag })}
        </Typography>
      : null}

      {error ?
        <Alert severity="warning">{error}</Alert>
      : null}
    </Stack>
  );
}

export function rubricArticleField(
  kind: RubricKind,
  label: string
): CustomField<{ id?: string; title?: string } | undefined> {
  return {
    type: 'custom',
    label,
    render: ({ value, onChange }) => (
      <RubricArticlePicker
        kind={kind}
        value={value}
        onChange={onChange}
      />
    ),
  };
}

/* ------------------------------------------------ creating and saving */

/**
 * The portrait's kicker is a sentence the text continues; written for the
 * author when they leave it empty.
 */
function withKicker(kind: RubricKind, edits: RubricEdits): RubricEdits {
  if (kind !== 'portrait' || edits.preTitle.trim()) {
    return edits;
  }

  return {
    ...edits,
    preTitle: `${theme.portrait.tag} ist ${edits.title.trim()}, weil...`,
  };
}

function RubricActions({ kind }: { kind: RubricKind }) {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    severity: 'success' | 'error';
    text: string;
  } | null>(null);

  const article = props.article as { id?: string } | undefined;
  const current = lookupRubric(article?.id);
  const edits = editsFromProps(props);
  const dirty = current ? !sameEdits(edits, editsOf(current)) : !isBlank(edits);
  const blockId = str(props.id);

  const run = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const saved =
        current ?
          await saveRubricArticle(current.id, edits)
        : await createRubricArticle(
            RUBRIC_TAG[kind],
            withKicker(kind, edits),
            nextAt(SCHEDULE.rubric)
          );

      patch(blockId, previous => ({
        ...previous,
        ...editsOf(saved),
        article: { id: saved.id, title: saved.title },
        syncedFor: saved.id,
        // Changes the props even when the saved text equals the typed one,
        // so the canvas redraws from the refreshed article.
        rev: Date.now(),
      }));
      setMessage({
        severity: 'success',
        text: t(
          current ? 'newsletter.rubric.saved' : 'newsletter.rubric.created',
          { at: saved.scheduledAt ? formatMoment(saved.scheduledAt) : '' }
        ),
      });
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      {current && dirty ?
        <Alert severity="info">{t('newsletter.rubric.unsaved')}</Alert>
      : null}
      <Button
        variant="contained"
        disabled={busy || (current ? !dirty : !edits.title.trim()) || !blockId}
        onClick={() => void run()}
      >
        {current ?
          t('newsletter.rubric.save')
        : t('newsletter.rubric.create', {
            at: formatMoment(nextAt(SCHEDULE.rubric)),
          })
        }
      </Button>
      {current && dirty ?
        <Button
          variant="text"
          disabled={busy}
          onClick={() =>
            patch(blockId, previous => ({
              ...previous,
              ...editsOf(current),
            }))
          }
        >
          {t('newsletter.rubric.discard')}
        </Button>
      : null}
      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function rubricActionsField(kind: RubricKind): CustomField<unknown> {
  return {
    type: 'custom',
    render: () => <RubricActions kind={kind} />,
  };
}

/* ---------------------------------------------------------- Kurz-News */

/** A Kurz-News as the array field holds it. */
export function newsItemProps(item: NewsItem): Props {
  return {
    articleId: item.articleId ?? '',
    hidden: item.hidden === true,
    emoji: item.emoji,
    title: item.title,
    text: fromLines(item.text),
  };
}

function ShortNewsActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    severity: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const blockId = str(props.id);
  const items = (Array.isArray(props.items) ? props.items : []) as Props[];

  const reload = async () => {
    setBusy('reload');
    setMessage(null);

    try {
      const fresh = await loadShortNews();
      let added = 0;

      patch(blockId, previous => {
        const known = new Set(
          ((previous.items ?? []) as Props[]).map(item => str(item.articleId))
        );
        const additions = fresh
          .filter(item => !known.has(item.articleId ?? ''))
          .map(newsItemProps);

        added = additions.length;

        return {
          ...previous,
          items: [...((previous.items ?? []) as Props[]), ...additions],
        };
      });
      setMessage({
        severity: 'info',
        text: t('newsletter.shortNews.loaded', { count: added }),
      });
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
    } finally {
      setBusy(null);
    }
  };

  const publish = async (index: number) => {
    const item = items[index];

    setBusy(`item-${index}`);
    setMessage(null);

    try {
      const created = await createShortNewsArticle({
        emoji: str(item.emoji),
        title: str(item.title),
        text: toLines(item.text),
      });

      patch(blockId, previous => ({
        ...previous,
        items: ((previous.items ?? []) as Props[]).map((each, at) =>
          at === index ? { ...each, articleId: created.id } : each
        ),
      }));
      setMessage({
        severity: 'success',
        text: t('newsletter.shortNews.created', {
          title: created.title,
          at: created.scheduledAt ? formatMoment(created.scheduledAt) : '',
        }),
      });
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
    } finally {
      setBusy(null);
    }
  };

  const unsaved = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !str(item.articleId) && str(item.title).trim());

  return (
    <Stack spacing={1.5}>
      <Button
        variant="outlined"
        disabled={busy !== null || !blockId}
        onClick={() => void reload()}
      >
        {t('newsletter.shortNews.reload')}
      </Button>

      {unsaved.length ?
        <Typography
          variant="body2"
          sx={{ color: 'text.secondary' }}
        >
          {t('newsletter.shortNews.unsaved', {
            at: formatMoment(nextAt(SCHEDULE.shortNews)),
          })}
        </Typography>
      : null}

      {unsaved.map(({ item, index }) => (
        <Button
          key={index}
          variant="contained"
          size="small"
          disabled={busy !== null}
          onClick={() => void publish(index)}
        >
          {t('newsletter.shortNews.publish', { title: str(item.title) })}
        </Button>
      ))}

      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function shortNewsActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <ShortNewsActions /> };
}

/* ------------------------------------------------------ Frage des Tages */

function QuestionActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const blockId = str(props.id);

  const reload = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const found = await loadQuestion();

      if (!found) {
        setMessage(t('newsletter.question.none'));

        return;
      }

      patch(blockId, previous => ({
        ...previous,
        ...questionProps(found),
      }));
    } catch (cause) {
      setMessage(humanizeError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {t('newsletter.question.local')}
      </Typography>
      <Button
        variant="outlined"
        disabled={busy || !blockId}
        onClick={() => void reload()}
      >
        {t('newsletter.question.reload')}
      </Button>
      {message ?
        <Alert severity="info">{message}</Alert>
      : null}
    </Stack>
  );
}

/** A loaded question as the block's props; the heading and button stay. */
export function questionProps(
  found: NonNullable<Awaited<ReturnType<typeof loadQuestion>>>
): Props {
  return {
    articleId: found.articleId,
    pollId: found.pollId,
    url: found.url,
    imageId: found.imageId,
    question: found.question,
    intro: fromLines(found.intro),
    answers: found.answers.map(answer => ({ ...answer })),
  };
}

export function questionActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <QuestionActions /> };
}

/* ------------------------------------------------------------ Gemeinden */

export { boxProps };

const sourcesOf = (value: unknown): CommunitySource[] =>
  Array.isArray(value) ?
    value.flatMap(each =>
      typeof each === 'object' && each !== null && 'id' in each ?
        [{ id: String(each.id), status: str((each as Props).status) }]
      : []
    )
  : [];

const size = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ?
    value
  : undefined;

const boxOf = (props: Props): CommunityBox => {
  const crestUrl = str(props.crestUrl).trim() || undefined;
  const sized = crestUrl !== undefined && str(props.crestSizedFor) === crestUrl;

  return {
    label: str(props.label),
    zips: toZips(props.zips),
    title: str(props.title),
    text: toLines(props.text),
    color: str(props.color).trim() || undefined,
    crestUrl,
    crestWidth: sized ? size(props.crestWidth) : undefined,
    crestHeight: sized ? size(props.crestHeight) : undefined,
    href: str(props.href).trim() || undefined,
    gemeinde: str(props.gemeinde) || undefined,
    sources: sourcesOf(props.sources),
    emoji: str(props.emoji) || undefined,
  };
};

/** «2 Meldungen, 1 beanstandet»: what the Dorfkönig says about a box. */
export function sourcesSummary(
  sources: CommunitySource[],
  t: ReturnType<typeof useTranslation>['t']
): string {
  if (!sources.length) {
    return '';
  }

  const flagged = sources.filter(needsAttention);
  const statuses = [...new Set(flagged.map(source => source.status))];

  return [
    t('newsletter.community.reports', { count: sources.length }),
    ...statuses.map(status =>
      t('newsletter.community.reportStatus', {
        count: flagged.filter(source => source.status === status).length,
        status,
      })
    ),
  ].join(', ');
}

function CommunityActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    severity: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [pending, setPending] = useState<{
    loaded: CommunitySuggestions;
    overwritten: string[];
  } | null>(null);
  const blockId = str(props.id);

  const apply = (loaded: CommunitySuggestions) => {
    let merged: Props[] = [];

    patch(blockId, previous => {
      merged = applySuggestions(
        ((previous.boxes ?? []) as Props[]).map(boxOf),
        loaded.suggestions
      ).map(boxProps);

      return { ...previous, boxes: merged };
    });

    // A Gemeinde new to the Dorfkönig comes without a crest: its own from
    // Mailchimp's file manager, found by its name, laid in when it arrives
    // into the boxes that still have none — whatever was typed meanwhile.
    void loadCrests(merged).then(crests => {
      if (!crests.size) {
        return;
      }

      patch(blockId, previous => {
        const boxes = withCrests((previous.boxes ?? []) as Props[], crests);

        return boxes ? { ...previous, boxes } : previous;
      });
    });

    const expected = issueDay();
    const day = loaded.productionDay ? formatDay(loaded.productionDay) : '–';
    const forIssue = loaded.issueDay ? formatDay(loaded.issueDay) : '–';

    if (!loaded.productionDay) {
      setMessage({
        severity: 'warning',
        text: t('newsletter.community.noTexts'),
      });
    } else if (loaded.issueDay && loaded.issueDay !== expected) {
      setMessage({
        severity: 'warning',
        text: t('newsletter.community.otherIssue', {
          count: loaded.suggestions.length,
          day,
          issue: forIssue,
          expected: formatDay(expected),
        }),
      });
    } else {
      setMessage({
        severity: 'info',
        text: t('newsletter.community.suggested', {
          count: loaded.suggestions.length,
          day,
          issue: forIssue,
        }),
      });
    }
  };

  const suggest = async () => {
    setBusy(true);
    setMessage(null);
    setPending(null);

    try {
      const loaded = await loadCommunitySuggestions();
      const overwritten = overwrittenBoxes(
        ((props.boxes ?? []) as Props[]).map(boxOf),
        loaded.suggestions
      );

      // A box written by hand is not replaced without asking.
      if (overwritten.length) {
        setPending({
          loaded,
          overwritten: overwritten.map(box => box.label || box.title),
        });

        return;
      }

      apply(loaded);
    } catch (cause) {
      setMessage({
        severity: 'error',
        text: cause instanceof Error ? cause.message : humanizeError(cause),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {t('newsletter.community.local')}
      </Typography>
      <Button
        variant="outlined"
        disabled={busy || !blockId || !SUGGESTIONS_AVAILABLE}
        onClick={() => void suggest()}
      >
        {t('newsletter.community.suggest')}
      </Button>
      {!SUGGESTIONS_AVAILABLE ?
        <Typography
          variant="body2"
          sx={{ color: 'text.secondary' }}
        >
          {t('newsletter.community.noApi')}
        </Typography>
      : null}
      {pending ?
        <Alert
          severity="warning"
          action={
            <Stack spacing={0.5}>
              <Button
                size="small"
                variant="contained"
                onClick={() => {
                  apply(pending.loaded);
                  setPending(null);
                }}
              >
                {t('newsletter.community.overwrite')}
              </Button>
              <Button
                size="small"
                variant="text"
                onClick={() => setPending(null)}
              >
                {t('newsletter.community.keep')}
              </Button>
            </Stack>
          }
        >
          {t('newsletter.community.overwriteQuestion', {
            count: pending.overwritten.length,
            boxes: pending.overwritten.join(', '),
          })}
        </Alert>
      : null}
      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function communityActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <CommunityActions /> };
}

/* ----------------------------------------- Rückführung Frage des Tages */

/**
 * The condition row of the block: «<field> is <slug>», so only those whose
 * Mailchimp field holds yesterday's question article get the box. The field
 * is the one already in the row when it names one (an author may have
 * changed it), FDT otherwise.
 */
export function questionResultCondition(
  slug: string,
  previous?: unknown
): MergeCondition {
  const kept =
    (
      previous &&
      typeof previous === 'object' &&
      (previous as MergeCondition).kind === 'field' &&
      typeof (previous as MergeCondition).field === 'string'
    ) ?
      (previous as MergeCondition).field.trim()
    : '';

  return {
    kind: 'field',
    field: kept || theme.questionResult.field,
    operator: 'is',
    value: slug,
  };
}

/**
 * A fetched result as the block's props, with the slug written into the
 * condition row. The heading stays.
 */
export function questionResultProps(
  found: QuestionResultContent,
  previous: Props = {}
): Props {
  return {
    date: found.date,
    question: found.question,
    condition: questionResultCondition(found.slug, previous.condition),
    url: found.url ?? '',
    imageUrl: found.imageUrl ?? '',
    imageWidth: found.imageWidth,
    imageHeight: found.imageHeight,
    alt: found.alt,
    text: fromLines(found.text),
    loadError: '',
  };
}

/**
 * A block with no result for its date: Sokrates says there is none, so the
 * block falls away (it is kept, empty, to load into later). The heading and
 * the condition's field stay, its slug goes; the date says what was asked for.
 */
export const BLANK_RESULT = (date: string, previous: Props = {}): Props => ({
  date,
  question: '',
  condition: questionResultCondition('', previous.condition),
  url: '',
  imageUrl: '',
  imageWidth: undefined,
  imageHeight: undefined,
  alt: '',
  text: '',
  loadError: '',
});

/**
 * Which issue's result to fetch: the date in the block, unless it lies
 * before the issue being built — a block copied from an older issue then
 * asks for today's issue instead of reloading last week's result. A later
 * date is kept: the author may be preparing ahead.
 */
export function resultDate(stored: string, today = issueDay()): string {
  const day = stored.trim();

  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today ? day : today;
}

function QuestionResultActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    severity: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const blockId = str(props.id);
  const date = resultDate(str(props.date));

  const reload = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const found = await loadQuestionResult(date);

      // None for this issue: whatever the block held belongs to another one.
      if (!found) {
        patch(blockId, previous => ({
          ...previous,
          ...BLANK_RESULT(date, previous),
        }));
        setMessage({
          severity: 'warning',
          text: t('newsletter.questionResult.none', { day: formatDay(date) }),
        });

        return;
      }

      patch(blockId, previous => ({
        ...previous,
        ...questionResultProps(found, previous),
      }));
      setMessage(
        found.slug ?
          {
            severity: 'info',
            text: t('newsletter.questionResult.loaded', {
              question: found.question,
            }),
          }
        : {
            severity: 'warning',
            text: t('newsletter.questionResult.noSlug'),
          }
      );
    } catch (cause) {
      setMessage({
        severity: 'error',
        text:
          cause instanceof SokratesBlockedError ?
            t('newsletter.questionResult.blocked')
          : cause instanceof Error ? cause.message
          : humanizeError(cause),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {t('newsletter.questionResult.local', { day: formatDay(date) })}
      </Typography>
      {str(props.question) ?
        <Typography variant="body2">
          {t('newsletter.questionResult.question', {
            question: str(props.question),
          })}
        </Typography>
      : null}
      <Button
        variant="outlined"
        disabled={busy || !blockId}
        onClick={() => void reload()}
      >
        {t('newsletter.questionResult.reload')}
      </Button>
      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function questionResultActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <QuestionResultActions /> };
}
