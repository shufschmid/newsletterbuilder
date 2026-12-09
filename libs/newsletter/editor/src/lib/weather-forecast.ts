/**
 * MeteoSwiss' forecast for Basel, through the API's `newsletterWeather`.
 * Apart from `weather.ts` so that the conversion code, which needs the logos,
 * does not pull in the API client.
 */
import {
  getApiClientV2,
  NewsletterWeatherDocument,
  NewsletterWeatherQuery,
  NewsletterWeatherQueryVariables,
} from '@wepublish/editor/api';
import type { Forecast } from './weather';

/** MeteoSwiss' forecast for Basel on `day`, or null if it has none yet. */
export async function loadWeather(day: string): Promise<Forecast | null> {
  const { data } = await getApiClientV2().query<
    NewsletterWeatherQuery,
    NewsletterWeatherQueryVariables
  >({
    query: NewsletterWeatherDocument,
    variables: { day },
    fetchPolicy: 'network-only',
  });

  return data?.newsletterWeather ?? null;
}
