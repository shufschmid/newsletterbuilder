import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AdContent,
  AdSlots,
  NewsletterBlock,
  NewsletterDocument,
} from '@wepublish/newsletter/email';
import {
  blankAd,
  emptyAdPlaces,
  issueDay,
  placeAds,
} from '@wepublish/newsletter/email';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { StoredFile } from './mailchimp';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { HEX_COLOR, parseDocument } from './parse';

/**
 * The day's ads, from the ad system (`docs/newsletter/anzeigen-api.md`).
 *
 * The ad system decides what runs and in which order, and shows advertisers
 * their preview; the newsletter only copies the bookings in. Its address is
 * `NEWSLETTER_ADS_URL` (asked as `<url>/<JJJJ-MM-TT>`), with an optional
 * `NEWSLETTER_ADS_TOKEN` sent as a bearer token. Without the address the whole thing is off, which is what
 * every medium but Bajour gets.
 *
 * Pictures are copied into Mailchimp's file manager, so the mail never loads
 * anything from the ad system. An author can have any picture copied too
 * (`importImage`), so the server only fetches public https addresses. Everything the answer says is checked like an
 * author's input, and Mailchimp's `*|…|*` tags are refused outright: in an ad
 * they would be filled in with the reader's data.
 */

/** Not reachable, or not answering in the agreed shape. */
export class AdsUnavailableError extends Error {}

const TIMEOUT = 15_000;
const IMAGE_TIMEOUT = 20_000;
/** Mailchimp's file manager takes 10 MB; an ad picture never needs half. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** PNG, JPEG, GIF: what every mail client shows. WebP stays blank in Outlook. */
const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
};
const USER_AGENT = 'wepublish-newsletter/1.0';
const MAX_REDIRECTS = 3;

const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

/**
 * Loopback, private, link-local, CGNAT, multicast and reserved ranges, IPv4
 * also in its IPv6 spellings (`::ffff:7f00:1`, NAT64): nothing the server may
 * fetch for an author.
 */
// Two lists: Node checks an IPv4 address against IPv6 rules too, and
// `::/96` would then match every IPv4 address.
const PRIVATE_V4 = new BlockList();
const PRIVATE_V6 = new BlockList();

for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE_V4.addSubnet(net, prefix, 'ipv4');
}

for (const [net, prefix] of [
  ['::', 96],
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  PRIVATE_V6.addSubnet(net, prefix, 'ipv6');
}

export function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(ip);

  if (family === 4) {
    return PRIVATE_V4.check(ip, 'ipv4');
  }

  // Unparseable counts as private: refusing is the safe answer.
  return family === 6 ? PRIVATE_V6.check(ip, 'ipv6') : true;
}

/** Refuses anything but https to a host that resolves to public addresses only. */
async function assertPublicHttps(url: URL): Promise<void> {
  if (url.protocol !== 'https:') {
    throw new Error('Das Bild braucht eine https-Adresse.');
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses =
    isIP(host) ? [{ address: host }] : await lookup(host, { all: true });

  if (
    !addresses.length ||
    addresses.some(({ address }) => isPrivateAddress(address))
  ) {
    throw new Error('Das Bild liegt nicht an einer öffentlichen Adresse.');
  }
}

/** The body, given up as soon as it passes `max` bytes. */
async function readLimited(response: Response, max: number): Promise<Buffer> {
  const reader = response.body?.getReader();

  if (!reader) {
    return Buffer.alloc(0);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    total += value.byteLength;

    if (total > max) {
      await reader.cancel();
      throw new Error('Das Bild ist grösser als 5 MB.');
    }

    chunks.push(value);
  }

  return Buffer.concat(chunks);
}

/** The newsletter's blocks as places for `placeAds`. */
export const BLOCK_SLOTS: AdSlots<NewsletterBlock> = {
  adOf: block => (block.type === 'ad' ? block : undefined),
  isFooter: block => block.type === 'footer',
  make: (ad, previous) => ({
    ...ad,
    type: 'ad',
    gutter: previous?.gutter,
    condition: previous?.condition,
  }),
};

/** An answer's ad, as far as it could be read. */
interface RawAd {
  id: string;
  order: number;
  content: AdContent;
  imageSource?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim()
  : typeof value === 'number' ? String(value)
  : '';

const MERGE_TAG = /\*\||\|\*/;

function describe(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  return error.cause instanceof Error ?
      `${error.message} (${error.cause.message})`
    : error.message;
}

/** `reihenfolge` when it is a number, else the place in the list. */
function orderOf(raw: unknown, index: number): number {
  const value = isRecord(raw) ? raw.reihenfolge : undefined;
  const order =
    typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() ? Number(value)
    : Number.NaN;

  return Number.isFinite(order) ? order : index + 1;
}

/**
 * One ad of the answer, or a reason why it cannot run. The text may carry
 * the editor's markup (`**fett**`, `[Text](https://…)`), one paragraph per
 * entry; a single string is split at blank lines.
 */
export function readAd(raw: unknown, index: number, day: string): RawAd {
  if (!isRecord(raw)) {
    throw new Error(`Anzeige ${index + 1}: kein Objekt`);
  }

  const id = text(raw.id);
  const name = id || `${index + 1}`;

  if (!id) {
    throw new Error(`Anzeige ${name}: ohne id`);
  }

  const image = isRecord(raw.bild) ? raw.bild : {};
  const button = isRecord(raw.button) ? raw.button : {};
  const paragraphs =
    Array.isArray(raw.text) ? raw.text.map(text)
    : typeof raw.text === 'string' ? raw.text.split(/\n\s*\n/).map(text)
    : [];
  const color = text(raw.farbe);
  const content: AdContent = {
    bookingId: id,
    version: text(raw.version) || undefined,
    day,
    label: text(raw.kennzeichnung),
    sponsor: text(raw.praesentiert_von),
    background: HEX_COLOR.test(color) ? color : undefined,
    alt: text(image.alt),
    credit: text(image.credit),
    href: text(raw.link) || undefined,
    title: text(raw.titel),
    text: paragraphs.filter(Boolean),
    link:
      text(button.link) ?
        { label: text(button.text), href: text(button.link) }
      : undefined,
  };

  // Without a version from the ad system, the content is the version: a
  // changed ad then replaces the block, an unchanged one keeps corrections.
  content.version ??= sha256(JSON.stringify([content, image.url])).slice(0, 16);

  const strings = JSON.stringify([content, image.url]);

  if (MERGE_TAG.test(strings)) {
    throw new Error(
      `Anzeige ${name}: enthält einen Mailchimp-Platzhalter (*|…|*)`
    );
  }

  // The same checks as an author's save: link schemes, lengths, markup links.
  try {
    parseDocument({ preheader: '', blocks: [{ ...content, type: 'ad' }] });
  } catch (cause) {
    throw new Error(`Anzeige ${name}: ${describe(cause)}`);
  }

  return {
    id,
    order: orderOf(raw, index),
    content,
    imageSource: text(image.url) || undefined,
  };
}

@Injectable()
export class NewsletterAdsService {
  private logger = new Logger(NewsletterAdsService.name);

  constructor(
    private config: ConfigService,
    private mailchimp: NewsletterMailchimpService
  ) {}

  private get url(): string {
    return (this.config.get<string>('NEWSLETTER_ADS_URL') ?? '').trim();
  }

  configured(): boolean {
    return this.url !== '';
  }

  /** The ad system's answer for `day`, unchecked. */
  private async fetchDay(day: string): Promise<unknown> {
    // `<NEWSLETTER_ADS_URL>/<JJJJ-MM-TT>`, like the Dienstplan's address.
    const url = new URL(`${this.url.replace(/\/+$/, '')}/${day}`);

    const token = (
      this.config.get<string>('NEWSLETTER_ADS_TOKEN') ?? ''
    ).trim();
    let response: Response;

    try {
      response = await fetch(url, {
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (cause) {
      throw new AdsUnavailableError(
        `Die Werbe-API ist nicht erreichbar: ${describe(cause)}`
      );
    }

    if (!response.ok) {
      throw new AdsUnavailableError(
        `Die Werbe-API antwortet mit ${response.status}.`
      );
    }

    try {
      return await response.json();
    } catch {
      throw new AdsUnavailableError('Die Werbe-API antwortet nicht mit JSON.');
    }
  }

  /**
   * The ads booked for `day`, in the order they run, their pictures in
   * Mailchimp. An ad that cannot run is left out and said in `errors`; one
   * whose picture could not be copied runs without it, also said. Throws
   * `AdsUnavailableError` when there is no usable answer at all.
   */
  async load(day: string): Promise<{ ads: AdContent[]; errors: string[] }> {
    if (!this.configured()) {
      throw new AdsUnavailableError('Keine Werbe-API eingerichtet.');
    }

    const answer = await this.fetchDay(day);

    if (!isRecord(answer) || !Array.isArray(answer.anzeigen)) {
      throw new AdsUnavailableError(
        'Die Antwort der Werbe-API hat keine Liste «anzeigen».'
      );
    }

    const answered = text(answer.datum);

    if (answered && answered !== day) {
      throw new AdsUnavailableError(
        `Die Werbe-API liefert die Anzeigen für ${answered}, nicht für ${day}.`
      );
    }

    const errors: string[] = [];
    // A booking that cannot run keeps its place, empty and with the reason,
    // so the author sees what is missing and fills it in by hand.
    const read: (
      RawAd | { order: number; content: AdContent; imageSource?: undefined }
    )[] = answer.anzeigen.map((raw, index) => {
      try {
        return readAd(raw, index, day);
      } catch (cause) {
        const reason = describe(cause).slice(0, 1000);
        const id = isRecord(raw) ? text(raw.id) : '';

        errors.push(reason);

        return {
          order: orderOf(raw, index),
          content: {
            ...blankAd(day, reason),
            // Kept only if it would pass the document check itself.
            bookingId: id && id.length <= 200 ? id : undefined,
          },
        };
      }
    });

    read.sort((a, b) => a.order - b.order);

    // One after the other: the first import may create the Mailchimp folder.
    const ads: AdContent[] = [];

    for (const { content, imageSource } of read) {
      if (!imageSource) {
        ads.push(content);
        continue;
      }

      try {
        const image = await this.importImage(imageSource);

        ads.push({
          ...content,
          imageUrl: image.url,
          imageWidth: image.width,
          imageHeight: image.height,
        });
      } catch (cause) {
        const reason =
          `Anzeige ${content.bookingId}: Bild nicht übernommen – ${describe(cause)}`.slice(
            0,
            1000
          );

        errors.push(reason);
        ads.push({ ...content, notice: reason });
      }
    }

    return { ads, errors };
  }

  /**
   * A copy of the picture at `source` in Mailchimp's file manager, named
   * after a hash of its bytes: the same picture is stored once, and a new
   * picture at the old address is stored anew. Only public https addresses
   * are fetched, redirects included, and at most 5 MB.
   */
  async importImage(source: string): Promise<StoredFile> {
    let url: URL;

    try {
      url = new URL(source.trim());
    } catch {
      throw new Error('Keine gültige Bild-Adresse.');
    }

    let response: Response | undefined;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicHttps(url);

      try {
        response = await fetch(url, {
          headers: { 'user-agent': USER_AGENT },
          redirect: 'manual',
          signal: AbortSignal.timeout(IMAGE_TIMEOUT),
        });
      } catch (cause) {
        throw new Error(`Bild nicht erreichbar: ${describe(cause)}`);
      }

      const location = response.headers.get('location');

      if (response.status < 300 || response.status >= 400 || !location) {
        break;
      }

      url = new URL(location, url);
      response = undefined;
    }

    if (!response) {
      throw new Error('Zu viele Weiterleitungen beim Bild.');
    }

    if (!response.ok) {
      throw new Error(`Bild nicht erreichbar (${response.status}).`);
    }

    const type = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const extension = IMAGE_TYPES[type];

    if (!extension) {
      await response.body?.cancel();
      throw new Error(
        `Bildformat ${type || 'unbekannt'}: nur PNG, JPEG oder GIF (WebP zeigt Outlook nicht).`
      );
    }

    const bytes = await readLimited(response, MAX_IMAGE_BYTES);

    if (!bytes.length) {
      throw new Error('Das Bild ist leer.');
    }

    return this.mailchimp.storeImage(
      `anzeige-${sha256(bytes).slice(0, 20)}.${extension}`,
      bytes
    );
  }

  /**
   * The day's ads put into an issue being created or copied (`placeAds`). If
   * the ad system cannot be reached, the places are emptied instead
   * (`emptyAdPlaces`): a copy must never send yesterday's ads, and the
   * author sees where they are missing.
   */
  async place(
    document: NewsletterDocument,
    day = issueDay()
  ): Promise<NewsletterDocument> {
    // Off: an issue without ad blocks stays as it is; a copy's ads are
    // yesterday's and are emptied, to be filled in by hand.
    if (!this.configured()) {
      return {
        ...document,
        blocks: emptyAdPlaces(document.blocks, BLOCK_SLOTS, day, {
          notice: 'Keine Werbe-API eingerichtet: Anzeige von Hand ausfüllen.',
          insert: false,
        }),
      };
    }

    try {
      const { ads, errors } = await this.load(day);

      for (const error of errors) {
        this.logger.warn(error);
      }

      return {
        ...document,
        blocks: placeAds(document.blocks, ads, BLOCK_SLOTS).items,
      };
    } catch (cause) {
      this.logger.warn(`Ads for ${day} not loaded: ${describe(cause)}`);

      return {
        ...document,
        blocks: emptyAdPlaces(document.blocks, BLOCK_SLOTS, day, {
          notice: `Anzeigen nicht geladen: ${describe(cause)}`,
        }),
      };
    }
  }
}
