/**
 * Where an issue's ads go: one block per booking, in the order the ad system
 * gives. The same rule runs on the server when an issue is created or
 * duplicated, and in the editor when the author loads the ads again, so both
 * leave the document in the same shape.
 *
 * The ad blocks already in the issue are its places, in document order: the
 * author has moved them where they belong, so the n-th booking goes into the
 * n-th place. A booking the issue already holds in the same version keeps
 * that block's content — with the author's corrections — even if it moves to
 * another place because a booking was added, dropped or reordered. Bookings
 * beyond the places go after the last one (before the closing block when
 * there is none), places beyond the bookings are taken out: a free place is
 * not shown.
 */
import type { AdContent } from './blocks';

/** What `placeAds` did, for the editor to say. */
export interface AdPlacement<T> {
  items: T[];
  kept: number;
  replaced: number;
  added: number;
  removed: number;
}

/** How to read and write one entry of the list being placed into. */
export interface AdSlots<T> {
  /** The entry's ad, or undefined when it is no ad block. */
  adOf(item: T): AdContent | undefined;
  isFooter(item: T): boolean;
  /** A block for `ad`, in the place of `previous` when there is one. */
  make(ad: AdContent, previous?: T): T;
}

/** Same booking, same version: nothing to load. */
export const sameBooking = (held: AdContent, ad: AdContent): boolean =>
  Boolean(held.bookingId) &&
  held.bookingId === ad.bookingId &&
  (held.version ?? '') === (ad.version ?? '');

/**
 * A held block that can stay: the same booking, and not one whose picture
 * failed to copy last time while it has one now — that one is loaded again.
 */
const keeps = (held: AdContent, ad: AdContent): boolean =>
  sameBooking(held, ad) && !(ad.imageUrl && !held.imageUrl);

/** In Mailchimp's file manager, where every ad picture must come from. */
export const isMailchimpImage = (url: string): boolean =>
  /^https:\/\/mcusercontent\.com\//.test(url.trim());

/** An empty place: nothing to send, only what the editor should say. */
export const blankAd = (day: string, notice?: string): AdContent => ({
  day,
  label: '',
  sponsor: '',
  alt: '',
  credit: '',
  title: '',
  text: [],
  notice,
});

export function placeAds<T>(
  items: T[],
  ads: AdContent[],
  slots: AdSlots<T>
): AdPlacement<T> {
  const places = items.flatMap((item, index) =>
    slots.adOf(item) ? [index] : []
  );
  const held = places.map(index => slots.adOf(items[index]) as AdContent);
  const used = new Set<number>();
  const result: (T | undefined)[] = [...items];
  let kept = 0;
  let replaced = 0;

  /** The held place still free that can keep this booking. */
  const own = (ad: AdContent) =>
    held.findIndex((block, k) => !used.has(k) && keeps(block, ad));

  // Each place first keeps its own booking where the order is unchanged,
  // so a later booking cannot take a block away from the place holding it.
  places.forEach((index, n) => {
    const ad = ads[n];

    if (ad && keeps(held[n], ad)) {
      used.add(n);
      kept++;
    }
  });

  places.forEach((index, n) => {
    const ad = ads[n];

    if (!ad) {
      result[index] = undefined;

      return;
    }

    if (used.has(n) && keeps(held[n], ad)) {
      return;
    }

    const k = own(ad);

    if (k >= 0) {
      used.add(k);
      result[index] = slots.make(held[k], items[index]);
      kept++;
    } else {
      result[index] = slots.make(ad, items[index]);
      replaced++;
    }
  });

  const extra = ads.slice(places.length).map(ad => {
    const k = own(ad);

    if (k >= 0) {
      used.add(k);
      kept++;

      return slots.make(held[k]);
    }

    return slots.make(ad);
  });
  const footer = items.findIndex(item => slots.isFooter(item));
  // After the last place that is still filled; with none, where the
  // closing block is, or at the end.
  const filled = places.slice(0, ads.length);
  const at =
    filled.length ? filled[filled.length - 1] + 1
    : footer >= 0 ? footer
    : items.length;

  result.splice(at, 0, ...extra);

  return {
    items: result.filter((item): item is T => item !== undefined),
    kept,
    replaced,
    added: extra.length,
    removed: Math.max(0, places.length - ads.length),
  };
}

/**
 * The issue's places emptied, for when the ad system cannot be asked: a
 * copied issue must not send yesterday's ads, and an empty place stays where
 * it is, for the author to load or fill in by hand. With `insert`, an issue
 * without any place gets one empty block before the closing block, so the
 * editor shows that the ads are missing.
 */
export function emptyAdPlaces<T>(
  items: T[],
  slots: AdSlots<T>,
  day: string,
  { notice, insert = true }: { notice?: string; insert?: boolean } = {}
): T[] {
  const blank = blankAd(day, notice);
  const emptied = items.map(item =>
    slots.adOf(item) ? slots.make(blank, item) : item
  );

  if (!insert || emptied.some(item => slots.adOf(item))) {
    return emptied;
  }

  const footer = items.findIndex(item => slots.isFooter(item));
  const at = footer >= 0 ? footer : items.length;

  return [...emptied.slice(0, at), slots.make(blank), ...emptied.slice(at)];
}
