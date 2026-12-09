/**
 * The panel controls of the Briefing's head: the weather logo's forecast
 * and the greeting's author.
 */
import {
  Alert,
  Autocomplete,
  Button,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { CustomField } from '@puckeditor/core';
import { humanizeError } from '@wepublish/ui/editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePatchBlock, useSelectedProps } from './briefing-fields';
import type { Props } from './convert';
import type { Author } from './dienstplan';
import {
  authorProps,
  AUTHORS,
  DIENSTPLAN_AVAILABLE,
  findAuthor,
  loadDuty,
} from './dienstplan';
import { formatDay, issueDay } from './schedule';
import { weatherProps } from './weather';
import { loadWeather } from './weather-forecast';

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

type Message = { severity: 'info' | 'warning' | 'error'; text: string };

/** The stored day while it is still to come, else the next issue's. */
function upcoming(stored: string): string {
  const today = issueDay();

  return /^\d{4}-\d{2}-\d{2}$/.test(stored) && stored >= today ? stored : today;
}

/* ------------------------------------------------------- weather logo */

function WeatherActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const blockId = str(props.id);
  const day = upcoming(str(props.day));

  const reload = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const forecast = await loadWeather(day);

      patch(blockId, previous => ({
        ...previous,
        ...weatherProps(day, forecast),
        loadError: '',
      }));
      setMessage(
        forecast ?
          {
            severity: 'info',
            text: t('newsletter.weather.loaded', { day: formatDay(day) }),
          }
        : {
            severity: 'warning',
            text: t('newsletter.weather.none', { day: formatDay(day) }),
          }
      );
    } catch (cause) {
      setMessage({ severity: 'error', text: humanizeError(cause) });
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
        {str(props.weather) ?
          t('newsletter.weather.forecast', {
            day: formatDay(str(props.day) || day),
            weather: str(props.weather),
          })
        : t('newsletter.weather.noForecast')}
      </Typography>
      <Button
        variant="outlined"
        disabled={busy || !blockId}
        onClick={() => void reload()}
      >
        {t('newsletter.weather.reload')}
      </Button>
      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
      <Typography
        variant="caption"
        sx={{ color: 'text.secondary' }}
      >
        {t('newsletter.weather.source')}
      </Typography>
    </Stack>
  );
}

export function weatherActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <WeatherActions /> };
}

/* ----------------------------------------------------------- greeting */

/**
 * The author, picked from the list or typed: a name the list does not know
 * keeps the photo and page fields as they are, to be filled in by hand.
 */
function AuthorPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (name: string) => void;
}) {
  return (
    <Autocomplete<Author | string, false, false, true>
      freeSolo
      size="small"
      options={AUTHORS}
      value={findAuthor(value) ?? value}
      getOptionLabel={option =>
        typeof option === 'string' ? option : option.name
      }
      onChange={(_, next) =>
        onChange(typeof next === 'string' ? next : (next?.name ?? ''))
      }
      onInputChange={(_, next, reason) => {
        if (reason === 'input') {
          onChange(next);
        }
      }}
      renderInput={params => (
        <TextField
          {...params}
          label={label}
        />
      )}
    />
  );
}

export function authorField(label: string): CustomField<string> {
  return {
    type: 'custom',
    label,
    render: ({ value, onChange }) => (
      <AuthorPicker
        label={label}
        value={str(value)}
        onChange={onChange}
      />
    ),
  };
}

/** The photo and page of a name the list knows; nothing for one it does not. */
export function authorChange(name: string): Props {
  const known = findAuthor(name);

  return known ? { imageUrl: known.imageUrl, authorUrl: known.url } : {};
}

function GreetingActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const blockId = str(props.id);
  const day = upcoming(str(props.day));

  const reload = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const author = await loadDuty(day);

      if (!author) {
        setMessage({
          severity: 'warning',
          text: t('newsletter.greeting.noDuty', { day: formatDay(day) }),
        });

        return;
      }

      patch(blockId, previous => ({
        ...previous,
        ...authorProps(author),
        day,
      }));
      setMessage({
        severity: 'info',
        text: t('newsletter.greeting.loaded', { name: author.name }),
      });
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
      <Button
        variant="outlined"
        disabled={busy || !blockId || !DIENSTPLAN_AVAILABLE}
        onClick={() => void reload()}
      >
        {t('newsletter.greeting.reload')}
      </Button>
      {!DIENSTPLAN_AVAILABLE ?
        <Typography
          variant="caption"
          sx={{ color: 'text.secondary' }}
        >
          {t('newsletter.greeting.notConnected')}
        </Typography>
      : null}
      {message ?
        <Alert severity={message.severity}>{message.text}</Alert>
      : null}
    </Stack>
  );
}

export function greetingActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <GreetingActions /> };
}
