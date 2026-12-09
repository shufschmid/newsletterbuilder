/**
 * The panel of «Bajour-Artikel des Tages»: the list with a tick per article,
 * its order, loading the day's articles again and adding one by hand.
 *
 * Changes go through `usePatchBlock`, which skips `resolveData`, so every
 * patch writes the whole list (and the issue it belongs to).
 */
import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { CustomField } from '@puckeditor/core';
import type { DailyArticle } from '@wepublish/newsletter/email';
import { humanizeError, IconButtonTooltip } from '@wepublish/ui/editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MdArrowDownward, MdArrowUpward, MdDelete } from 'react-icons/md';
import { loadArticles } from './articles';
import { usePatchBlock, useSelectedProps } from './briefing-fields';
import type { Props } from './convert';
import type { DailyChoice } from './daily-articles';
import {
  dailyDay,
  dailyEntries,
  goesLiveLate,
  loadDailyArticles,
  loadDailyWindow,
  loadScheduled,
  lookupDaily,
  ownRubric,
  withNewArticles,
} from './daily-articles';
import { formatDay, formatMoment, issueDay, issueWindow } from './schedule';

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/** The list as the block's props hold it. */
export function entriesOf(value: unknown): DailyArticle[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap(entry => {
    const props = (entry ?? {}) as Props;
    const articleId = str(props.articleId).trim();

    return articleId ?
        [{ articleId, ...(props.hidden === true ? { hidden: true } : {}) }]
      : [];
  });
}

/** The list for the issue of `day`: its window's articles, own rubrics unticked. */
export async function dailyProps(day: string): Promise<Props> {
  return { articles: dailyEntries(await loadDailyWindow(day)), day };
}

interface Addable {
  id: string;
  label: string;
}

function addableOf(
  published: {
    id: string;
    title: string;
    preTitle: string | null;
    publishedAt: string;
  }[],
  scheduled: DailyChoice[]
): Addable[] {
  const label = (at: string, title: string, preTitle: string | null) =>
    `${formatMoment(at)} · ${preTitle ? `${preTitle}: ` : ''}${title}`;
  const seen = new Set<string>();

  return [
    ...scheduled.map(article => ({
      id: article.id,
      label: label(article.scheduledAt, article.title, article.preTitle),
    })),
    ...published.map(article => ({
      id: article.id,
      label: label(article.publishedAt, article.title, article.preTitle),
    })),
  ].filter(({ id }) => !seen.has(id) && Boolean(seen.add(id)));
}

function DailyArticlesList() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [addable, setAddable] = useState<Addable[] | null>(null);
  const [message, setMessage] = useState<{
    severity: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const blockId = str(props.id);
  const entries = entriesOf(props.articles);
  const { day, stale } = dailyDay(props.day);
  const issue = issueDay();
  const { from, to } = issueWindow(stale ? issue : day);

  const write = (next: (entries: DailyArticle[]) => DailyArticle[]) =>
    patch(blockId, previous => ({
      ...previous,
      articles: next(entriesOf(previous.articles)),
    }));

  const reload = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const target = stale ? issue : day;
      const fresh = await loadDailyWindow(target);

      if (stale) {
        patch(blockId, previous => ({
          ...previous,
          articles: dailyEntries(fresh),
          day: target,
        }));
        setMessage({
          severity: 'info',
          text: t('newsletter.daily.rebuilt', {
            count: fresh.length,
            day: formatDay(target),
          }),
        });

        return;
      }

      let added = 0;

      patch(blockId, previous => {
        const merged = withNewArticles(entriesOf(previous.articles), fresh);

        added = merged.added;

        return { ...previous, articles: merged.entries, day: target };
      });
      setMessage({
        severity: 'info',
        text: t('newsletter.daily.loaded', { count: added }),
      });
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
    } finally {
      setBusy(false);
    }
  };

  const openAdd = async () => {
    if (addable) {
      return;
    }

    const [published, scheduled] = await Promise.all([
      loadArticles().catch(() => []),
      loadScheduled().catch(() => []),
    ]);

    setAddable(addableOf(published, scheduled));
  };

  const add = async (choice: Addable | null) => {
    if (!choice) {
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      await loadDailyArticles([choice.id], { refresh: true });

      if (!lookupDaily(choice.id)) {
        setMessage({
          severity: 'warning',
          text: t('newsletter.daily.notLive'),
        });

        return;
      }

      write(current =>
        current.some(({ articleId }) => articleId === choice.id) ?
          current.map(entry =>
            entry.articleId === choice.id ?
              { articleId: entry.articleId }
            : entry
          )
        : [...current, { articleId: choice.id }]
      );
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (index: number) =>
    write(current =>
      current.map((entry, at) =>
        at !== index ? entry
        : entry.hidden ? { articleId: entry.articleId }
        : { ...entry, hidden: true }
      )
    );

  const move = (index: number, by: -1 | 1) =>
    write(current => {
      const next = [...current];
      const [entry] = next.splice(index, 1);

      next.splice(index + by, 0, entry);

      return next;
    });

  const remove = (index: number) =>
    write(current => current.filter((_, at) => at !== index));

  const inWindow = (article: DailyChoice | undefined) => {
    const at = article ? new Date(article.scheduledAt) : undefined;

    return !!at && at >= from && at <= to;
  };

  const shown = entries.filter(({ hidden }) => !hidden).length;

  return (
    <Stack spacing={1.5}>
      {stale ?
        <Alert severity="warning">
          {t('newsletter.daily.stale', {
            day: formatDay(day),
            issue: formatDay(issue),
          })}
        </Alert>
      : null}

      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {t('newsletter.daily.window', {
          from: formatMoment(from),
          to: formatMoment(to),
        })}
      </Typography>

      {entries.length ?
        <List
          dense
          disablePadding
          aria-label={t('newsletter.daily.list', { count: shown })}
        >
          {entries.map((entry, index) => {
            const article = lookupDaily(entry.articleId);
            const rubric = article ? ownRubric(article) : undefined;
            const late = article ? goesLiveLate(article, day) : false;
            const title =
              article?.title ??
              t('newsletter.daily.notLoaded', { id: entry.articleId });
            const status =
              !article ? ''
              : article.status === 'pending' ?
                t('newsletter.daily.pending', {
                  at: formatMoment(article.scheduledAt),
                })
              : t('newsletter.daily.published', {
                  at: formatMoment(article.scheduledAt),
                });

            return (
              <ListItem
                key={entry.articleId}
                disableGutters
                secondaryAction={
                  <Stack direction="row">
                    <IconButtonTooltip caption={t('newsletter.daily.up')}>
                      <span>
                        <IconButton
                          size="small"
                          aria-label={t('newsletter.daily.up')}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          <MdArrowUpward />
                        </IconButton>
                      </span>
                    </IconButtonTooltip>
                    <IconButtonTooltip caption={t('newsletter.daily.down')}>
                      <span>
                        <IconButton
                          size="small"
                          aria-label={t('newsletter.daily.down')}
                          disabled={index === entries.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <MdArrowDownward />
                        </IconButton>
                      </span>
                    </IconButtonTooltip>
                    {/* The window's articles are unticked, not removed:
                        «Neu laden» would bring them back. */}
                    {!inWindow(article) ?
                      <IconButtonTooltip caption={t('newsletter.daily.remove')}>
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={t('newsletter.daily.remove')}
                          onClick={() => remove(index)}
                        >
                          <MdDelete />
                        </IconButton>
                      </IconButtonTooltip>
                    : null}
                  </Stack>
                }
                sx={{ pr: 13 }}
              >
                <ListItemIcon sx={{ minWidth: 36 }}>
                  <Checkbox
                    edge="start"
                    size="small"
                    checked={!entry.hidden}
                    onChange={() => toggle(index)}
                    slotProps={{
                      input: {
                        'aria-label': t('newsletter.daily.include', { title }),
                      },
                    }}
                  />
                </ListItemIcon>
                <ListItemText
                  primary={title}
                  secondary={
                    <>
                      {status}
                      {rubric ?
                        ` · ${t('newsletter.daily.ownRubric', { rubric })}`
                      : null}
                      {late ?
                        <Typography
                          component="span"
                          variant="caption"
                          sx={{ display: 'block', color: 'warning.main' }}
                        >
                          {t('newsletter.daily.late', {
                            issue: formatMoment(to),
                          })}
                        </Typography>
                      : null}
                    </>
                  }
                  sx={{
                    opacity: entry.hidden ? 0.6 : 1,
                    '& .MuiListItemText-primary': {
                      color: article ? undefined : 'error.main',
                    },
                  }}
                />
              </ListItem>
            );
          })}
        </List>
      : <Typography variant="body2">{t('newsletter.daily.none')}</Typography>}

      <Button
        variant="outlined"
        disabled={busy || !blockId}
        onClick={() => void reload()}
      >
        {stale ? t('newsletter.daily.rebuild') : t('newsletter.daily.reload')}
      </Button>

      <Autocomplete
        options={(addable ?? []).filter(
          ({ id }) =>
            !entries.some(entry => entry.articleId === id && !entry.hidden)
        )}
        loading={addable === null}
        loadingText={t('newsletter.daily.loading')}
        noOptionsText={t('newsletter.daily.noMatch')}
        value={null}
        blurOnSelect
        disabled={busy || !blockId}
        onOpen={() => void openAdd()}
        onChange={(_, choice) => void add(choice)}
        getOptionLabel={option => option.label}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        renderInput={params => (
          <TextField
            {...params}
            size="small"
            label={t('newsletter.daily.add')}
          />
        )}
      />

      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function dailyArticlesField(): CustomField<unknown> {
  return { type: 'custom', render: () => <DailyArticlesList /> };
}
