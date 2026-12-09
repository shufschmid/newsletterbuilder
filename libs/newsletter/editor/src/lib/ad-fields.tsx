/**
 * The ad block's panel: loading the day's ads into the issue, and copying a
 * picture into Mailchimp for an ad filled in by hand.
 *
 * Loading works on the whole issue, not on the selected block: the ads go
 * into the issue's ad blocks in the ad system's order (`placeAds`, the same
 * rule the API applies when it creates the issue), more are added after the
 * last one, and places left over are taken out. A block that still holds the
 * same booking in the same version is kept with the author's corrections.
 */
import { Alert, Button, Stack, Typography } from '@mui/material';
import type { ComponentData, CustomField } from '@puckeditor/core';
import { useGetPuck } from '@puckeditor/core';
import type { AdContent, AdPlacement } from '@wepublish/newsletter/email';
import {
  adShown,
  DEFAULT_GUTTER,
  blankAd,
  emptyAdPlaces,
  isMailchimpImage,
  placeAds,
} from '@wepublish/newsletter/email';
import { humanizeError } from '@wepublish/ui/editor';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { adsConfigured, importAdImage, loadAds } from './ads';
import { resultDate, usePatchBlock, useSelectedProps } from './briefing-fields';
import { NO_CONDITION } from './condition-field';
import type { Props } from './convert';
import { adProps, toBlock } from './convert';
import { formatDay } from './schedule';

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const adOf = (item: ComponentData): AdContent | undefined =>
  item.type === 'ad' ?
    (toBlock('ad', item.props as Props) as AdContent | undefined)
  : undefined;

/** Filled in by hand: something to lose if a booking takes its place. */
const handmade = (ad: AdContent | undefined): boolean =>
  Boolean(ad && !ad.bookingId && adShown(ad));

const SLOTS = {
  adOf,
  isFooter: (item: ComponentData) => item.type === 'footer',
  make: (ad: AdContent, previous?: ComponentData): ComponentData => ({
    type: 'ad',
    props: {
      gutter: DEFAULT_GUTTER.ad,
      condition: NO_CONDITION,
      ...(previous?.props ?? {}),
      ...adProps(ad),
      id: str(previous?.props.id) || `ad-${crypto.randomUUID()}`,
    },
  }),
};

/**
 * The ads placed into the issue as it is now. With no booking at all one
 * empty place stays — `keep`, the selected one, or the first — so the
 * author can still fill in an ad by hand; an empty place is not sent.
 */
function placeInto(
  content: ComponentData[],
  ads: AdContent[],
  day: string,
  keep?: string
): AdPlacement<ComponentData> {
  const placement = placeAds(content, ads, SLOTS);

  if (ads.length) {
    return placement;
  }

  const places = content.filter(item => item.type === 'ad');
  const stay = places.find(item => str(item.props.id) === keep) ?? places[0];

  return {
    ...placement,
    removed: Math.max(0, places.length - 1),
    items:
      stay ?
        content.flatMap(item =>
          item.type !== 'ad' ? [item]
          : item === stay ? [SLOTS.make(blankAd(day), item)]
          : []
        )
      : emptyAdPlaces(placement.items, SLOTS, day),
  };
}

type Message = { severity: 'info' | 'warning' | 'error'; text: string };

/**
 * What the last load said, for the panel of the block selected after it:
 * Puck mounts a new panel when the selection moves to another block.
 */
let carried: Message[] = [];

function AdActions() {
  const { t } = useTranslation();
  const props = useSelectedProps();
  const getPuck = useGetPuck();
  const patch = usePatchBlock();
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<Message[]>(() => {
    const taken = carried;

    carried = [];

    return taken;
  });
  // A load that would replace ads filled in by hand waits for a yes.
  const [pending, setPending] = useState<{
    ads: AdContent[];
    errors: string[];
  } | null>(null);
  const blockId = str(props.id);
  const day = resultDate(str(props.day));
  const imageUrl = str(props.imageUrl).trim();

  useEffect(() => {
    let live = true;

    void adsConfigured().then(value => {
      if (live) {
        setAvailable(value);
      }
    });

    return () => {
      live = false;
    };
  }, []);

  /**
   * Placed into the issue as it is at this moment — the author may have
   * typed on while a question was open. The selected block stays selected
   * where it survives, else the first ad is, so this panel and what it
   * says stay on screen.
   */
  const apply = (ads: AdContent[], errors: string[]) => {
    const { appState, dispatch } = getPuck();
    const placement = placeInto(appState.data.content, ads, day, blockId);
    const count = ads.filter(adShown).length;
    const target =
      placement.items.find(item => item.props.id === blockId) ??
      placement.items.find(item => item.type === 'ad');

    // Recorded, so the load is one step of undo of its own.
    dispatch({
      type: 'setData',
      recordHistory: true,
      data: previous => ({ ...previous, content: placement.items }),
    });

    const at = target ? getPuck().getSelectorForId(str(target.props.id)) : null;

    dispatch({ type: 'setUi', ui: { itemSelector: at ?? null } });
    setPending(null);

    const said: Message[] = [
      {
        severity: count ? 'info' : 'warning',
        text:
          count ?
            t('newsletter.ad.loaded', {
              count,
              day: formatDay(day),
              added: placement.added,
              replaced: placement.replaced,
              kept: placement.kept,
              removed: placement.removed,
            })
          : t('newsletter.ad.noneBooked', {
              day: formatDay(day),
              removed: placement.removed,
            }),
      },
      ...errors.map(text => ({ severity: 'warning' as const, text })),
    ];

    setMessages(said);
    // Picked up by the panel that mounts if another block is now selected.
    carried = str(target?.props.id) === blockId ? [] : said;
  };

  const load = async () => {
    setBusy(true);
    setMessages([]);
    setPending(null);

    try {
      const { ads, errors } = await loadAds(day);
      const content = getPuck().appState.data.content;
      const after = new Set(placeInto(content, ads, day, blockId).items);
      const lost = content.filter(
        item => handmade(adOf(item)) && !after.has(item)
      ).length;

      if (lost) {
        setPending({ ads, errors });
        setMessages([
          {
            severity: 'warning',
            text: t('newsletter.ad.replacesHandmade', { count: lost }),
          },
        ]);

        return;
      }

      apply(ads, errors);
    } catch (cause) {
      setMessages([
        {
          severity: 'error',
          text: t('newsletter.ad.failed', { reason: humanizeError(cause) }),
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const copyImage = async () => {
    setBusy(true);
    setMessages([]);

    try {
      const image = await importAdImage(imageUrl);

      patch(blockId, previous => ({
        ...previous,
        imageUrl: image.url,
        imageWidth: image.width,
        imageHeight: image.height,
        imageSizedFor: image.width && image.height ? image.url : '',
        notice: '',
      }));
      setMessages([{ severity: 'info', text: t('newsletter.ad.imageCopied') }]);
    } catch (cause) {
      setMessages([{ severity: 'error', text: humanizeError(cause) }]);
    } finally {
      setBusy(false);
    }
  };

  const bookingId = str(props.bookingId);

  return (
    <Stack spacing={1.5}>
      <Typography
        variant="body2"
        sx={{ color: 'text.secondary' }}
      >
        {bookingId ?
          t('newsletter.ad.booking', {
            day: formatDay(str(props.day) || day),
            booking: bookingId,
            version: str(props.version) || '–',
          })
        : t('newsletter.ad.byHand')}
      </Typography>
      {str(props.notice) ?
        <Alert severity="warning">{str(props.notice)}</Alert>
      : null}
      <Button
        variant="outlined"
        disabled={busy || available !== true}
        onClick={() => void load()}
      >
        {t('newsletter.ad.load', { day: formatDay(day) })}
      </Button>
      {available === false ?
        <Typography
          variant="body2"
          sx={{ color: 'text.secondary' }}
        >
          {t('newsletter.ad.notConfigured')}
        </Typography>
      : null}
      {imageUrl && !isMailchimpImage(imageUrl) ?
        <Button
          variant="outlined"
          disabled={busy || !blockId}
          onClick={() => void copyImage()}
        >
          {t('newsletter.ad.copyImage')}
        </Button>
      : null}
      {messages.map((message, index) => (
        <Alert
          key={index}
          severity={message.severity}
        >
          {message.text}
        </Alert>
      ))}
      {pending ?
        <Stack
          direction="row"
          spacing={1}
          sx={{ justifyContent: 'flex-end' }}
        >
          <Button
            variant="text"
            onClick={() => {
              setPending(null);
              setMessages([]);
            }}
          >
            {t('newsletter.ad.keep')}
          </Button>
          <Button
            variant="contained"
            onClick={() => apply(pending.ads, pending.errors)}
          >
            {t('newsletter.ad.replace')}
          </Button>
        </Stack>
      : null}
    </Stack>
  );
}

export function adActionsField(): CustomField<unknown> {
  return { type: 'custom', render: () => <AdActions /> };
}
