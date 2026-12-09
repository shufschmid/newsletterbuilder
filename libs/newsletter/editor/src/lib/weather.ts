/**
 * The masthead's weather logo: Bajour's logo with the day's weather over the
 * j, picked from MeteoSwiss' forecast for Basel on the issue's day.
 *
 * The forecast comes from the API (`weather-forecast.ts`, MeteoSwiss Open
 * Government Data, «Quelle: MeteoSchweiz»). MeteoSwiss' 42 pictograms are
 * folded into Bajour's six logos, which live in Mailchimp's file manager
 * as `bajour-b-Logo_Wetter_<Art>_Darkmode.png`.
 */
import type { NewsletterWeatherQuery } from '@wepublish/editor/api';

export type WeatherKind =
  'sonne' | 'sonneWolken' | 'wolken' | 'regen' | 'schnee' | 'gewitter';

const IMAGES = 'https://mcusercontent.com/c30add995be4a0a845d9e933a/images';

/**
 * The six logos, with what the alt text says is over the j. Taken from the
 * Basel Briefings sent since May 2025 (archiv.apps.bajour.ch), each in the
 * upload the newsletter used last.
 */
export const WEATHER_LOGOS: Record<
  WeatherKind,
  { label: string; url: string; symbol: string }
> = {
  sonne: {
    label: 'Sonne',
    url: `${IMAGES}/79a8285c-d69f-5dd8-5e1c-23086dab630e.png`,
    symbol: 'einer Sonne',
  },
  sonneWolken: {
    label: 'Sonne und Wolken',
    url: `${IMAGES}/7de2a786-1fda-4f0c-9914-625b14fe9106.png`,
    symbol: 'einer Sonne hinter einer Wolke',
  },
  wolken: {
    label: 'Wolken',
    url: `${IMAGES}/993bac56-ac51-9ccf-a6db-b8b179582f58.png`,
    symbol: 'zwei Wolken',
  },
  regen: {
    label: 'Regen',
    url: `${IMAGES}/a56de64c-7608-befc-43f1-2a3840da62d8.png`,
    symbol: 'einem Regenschirm',
  },
  schnee: {
    label: 'Schnee',
    url: `${IMAGES}/2d904143-95c9-085b-7a14-976c0d7f1fb5.png`,
    symbol: 'einer Wolke mit Schneeflocken',
  },
  gewitter: {
    label: 'Gewitter',
    url: `${IMAGES}/d6677a90-abca-2ae3-6479-a6ed208b013c.png`,
    symbol: 'einer Gewitterwolke mit Blitz',
  },
};

export const WEATHER_KINDS = Object.keys(WEATHER_LOGOS) as WeatherKind[];

/** The logo shown while there is no forecast: the template's. */
export const DEFAULT_WEATHER: WeatherKind = 'sonneWolken';

export function isWeatherKind(value: unknown): value is WeatherKind {
  return typeof value === 'string' && value in WEATHER_LOGOS;
}

/** MeteoSwiss' daytime pictograms, 1–42, by their German description. */
export const METEOSWISS_SYMBOLS: Record<number, string> = {
  1: 'sonnig',
  2: 'ziemlich sonnig',
  3: 'teilweise sonnig',
  4: 'wechselnd bewölkt',
  5: 'bedeckt',
  6: 'Aufhellungen, einzelne Regenschauer',
  7: 'Aufhellungen, einzelne Regen- oder Schneeschauer',
  8: 'Aufhellungen, einzelne Schneeschauer',
  9: 'bewölkt, einige Regenschauer',
  10: 'bewölkt, einige Regen- oder Schneeschauer',
  11: 'bewölkt, einige Schneeschauer',
  12: 'Aufhellungen, leicht gewitterhaft',
  13: 'Aufhellungen und gewitterhaft',
  14: 'stark bewölkt, schwacher Regen',
  15: 'stark bewölkt, schwacher Schnee oder Regen',
  16: 'stark bewölkt, schwacher Schnee',
  17: 'stark bewölkt, zeitweise Regen',
  18: 'stark bewölkt, zeitweise Schnee oder Regen',
  19: 'stark bewölkt, zeitweise Schnee',
  20: 'stark bewölkt, anhaltender Regen',
  21: 'stark bewölkt, anhaltender Regen oder Schnee',
  22: 'stark bewölkt, anhaltender Schnee',
  23: 'stark bewölkt, leicht gewitterhaft',
  24: 'stark bewölkt, gewitterhaft',
  25: 'stark bewölkt, stark gewitterhaft',
  26: 'hohe Bewölkung',
  27: 'Hochnebel',
  28: 'Nebel',
  29: 'leicht bewölkt, einzelne Regenschauer',
  30: 'leicht bewölkt, leichter Schneefall',
  31: 'teilweise sonnig, einige Schnee- oder Regenschauer',
  32: 'teilweise sonnig, einige Regenschauer',
  33: 'bewölkt, häufige Regenschauer',
  34: 'bewölkt, häufige Schneeschauer',
  35: 'bedeckt und trocken',
  36: 'teilweise sonnig, gewitterhaft',
  37: 'teilweise sonnig, Gewitter und Schneeschauer',
  38: 'bewölkt, Gewitter und häufige Regenschauer',
  39: 'bewölkt, Gewitter und häufige Schneeschauer',
  40: 'stark bewölkt, leicht gewitterhaft',
  41: 'bewölkt, leicht gewitterhaft',
  42: 'stark bewölkt, Gewitter und häufige Schneeschauer',
};

const KIND_OF_SYMBOL: Record<WeatherKind, number[]> = {
  sonne: [1],
  sonneWolken: [2, 3, 26],
  wolken: [4, 5, 27, 28, 35],
  // Rain, and rain-or-snow: in Basel that is mostly rain.
  regen: [6, 7, 9, 10, 14, 15, 17, 18, 20, 21, 29, 31, 32, 33],
  schnee: [8, 11, 16, 19, 22, 30, 34],
  gewitter: [12, 13, 23, 24, 25, 36, 37, 38, 39, 40, 41, 42],
};

/** Bajour's logo for a MeteoSwiss pictogram. */
export function kindForSymbol(symbol: number): WeatherKind {
  return (
    WEATHER_KINDS.find(kind => KIND_OF_SYMBOL[kind].includes(symbol)) ??
    DEFAULT_WEATHER
  );
}

/** Which of the six logos an image is, or '' for one picked by hand. */
export function kindForLogo(url: string): WeatherKind | '' {
  return WEATHER_KINDS.find(kind => WEATHER_LOGOS[kind].url === url) ?? '';
}

export type Forecast = NonNullable<NewsletterWeatherQuery['newsletterWeather']>;

const WEEKDAYS = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
];

/** «Donnerstag» for `2026-12-10`. */
export function weekday(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);

  return Number.isNaN(date.getTime()) ? '' : WEEKDAYS[date.getUTCDay()];
}

/** «stark bewölkt, zeitweise Regen, 3 bis 9 Grad». */
export function weatherSummary(forecast: Forecast): string {
  const parts = [METEOSWISS_SYMBOLS[forecast.symbol]];

  if (forecast.min != null && forecast.max != null) {
    parts.push(
      `${Math.round(forecast.min)} bis ${Math.round(forecast.max)} Grad`
    );
  }

  return parts.filter(Boolean).join(', ');
}

/**
 * The logo's alt text: what it shows, then the weather it stands for, e.g.
 * «bajour-Logo mit einem Regenschirm über dem j. Wetter in Basel am
 * Donnerstag: stark bewölkt, zeitweise Regen, 3 bis 9 Grad».
 */
export function weatherAlt(
  kind: WeatherKind,
  day?: string,
  summary?: string
): string {
  const logo = `bajour-Logo mit ${WEATHER_LOGOS[kind].symbol} über dem j`;
  const on = day ? weekday(day) : '';

  if (!summary) {
    return logo;
  }

  return `${logo}. Wetter in Basel${on ? ` am ${on}` : ''}: ${summary}`;
}

/** The block's props for a forecast, or for none (the default logo). */
export function weatherProps(day: string, forecast: Forecast | null) {
  const kind = forecast ? kindForSymbol(forecast.symbol) : DEFAULT_WEATHER;
  const summary = forecast ? weatherSummary(forecast) : '';

  return {
    day,
    kind,
    weather: summary,
    imageUrl: WEATHER_LOGOS[kind].url,
    alt: weatherAlt(kind, day, summary),
  };
}
