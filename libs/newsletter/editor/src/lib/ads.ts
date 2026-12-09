/**
 * The day's ads, through the API: it asks the ad system and copies the
 * pictures into Mailchimp's file manager (`NewsletterAdsService`), so the
 * editor only ever sees bookings ready to send.
 */
import {
  getApiClientV2,
  ImportNewsletterAdImageDocument,
  ImportNewsletterAdImageMutation,
  ImportNewsletterAdImageMutationVariables,
  LoadNewsletterAdsDocument,
  LoadNewsletterAdsMutation,
  LoadNewsletterAdsMutationVariables,
  NewsletterAdsConfiguredDocument,
  NewsletterAdsConfiguredQuery,
} from '@wepublish/editor/api';
import type { AdContent } from '@wepublish/newsletter/email';

type LoadedAd = LoadNewsletterAdsMutation['loadNewsletterAds']['ads'][number];

const toAd = (ad: LoadedAd): AdContent => ({
  bookingId: ad.bookingId ?? undefined,
  version: ad.version ?? undefined,
  day: ad.day ?? undefined,
  label: ad.label,
  sponsor: ad.sponsor,
  background: ad.background ?? undefined,
  imageUrl: ad.imageUrl ?? undefined,
  imageWidth: ad.imageWidth ?? undefined,
  imageHeight: ad.imageHeight ?? undefined,
  alt: ad.alt,
  credit: ad.credit,
  href: ad.href ?? undefined,
  title: ad.title,
  text: ad.text,
  link: ad.link ?? undefined,
  notice: ad.notice ?? undefined,
});

/** The ads booked for `day`, in their order, and what could not be taken. */
export async function loadAds(
  day: string
): Promise<{ ads: AdContent[]; errors: string[] }> {
  const { data } = await getApiClientV2().mutate<
    LoadNewsletterAdsMutation,
    LoadNewsletterAdsMutationVariables
  >({ mutation: LoadNewsletterAdsDocument, variables: { day } });

  if (!data) {
    throw new Error('Keine Antwort beim Laden der Anzeigen.');
  }

  return {
    ads: data.loadNewsletterAds.ads.map(toAd),
    errors: data.loadNewsletterAds.errors,
  };
}

/** A picture copied into Mailchimp's file manager, for an ad filled in by hand. */
export async function importAdImage(
  url: string
): Promise<{ url: string; width?: number; height?: number }> {
  const { data } = await getApiClientV2().mutate<
    ImportNewsletterAdImageMutation,
    ImportNewsletterAdImageMutationVariables
  >({ mutation: ImportNewsletterAdImageDocument, variables: { url } });

  if (!data) {
    throw new Error('Keine Antwort beim Übernehmen des Bildes.');
  }

  const image = data.importNewsletterAdImage;

  return {
    url: image.url,
    width: image.width ?? undefined,
    height: image.height ?? undefined,
  };
}

let configured: Promise<boolean> | undefined;

/** Whether the API has an ad system to ask; asked once per page load. */
export function adsConfigured(): Promise<boolean> {
  configured ??= getApiClientV2()
    .query<NewsletterAdsConfiguredQuery>({
      query: NewsletterAdsConfiguredDocument,
      fetchPolicy: 'network-only',
    })
    .then(({ data }) => data?.newsletterAdsConfigured ?? false)
    .catch(() => {
      configured = undefined;

      return false;
    });

  return configured;
}
