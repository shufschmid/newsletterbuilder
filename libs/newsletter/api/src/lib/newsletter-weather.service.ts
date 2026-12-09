import { Injectable, Logger } from '@nestjs/common';

/**
 * The day's forecast for the masthead's weather logo: MeteoSwiss' local
 * forecast for Basel (PLZ 4001), from its Open Government Data.
 *
 * Licence CC BY 4.0, commercial use allowed, credit «Quelle: MeteoSchweiz»
 * (https://opendatadocs.meteoswiss.ch/general/terms-of-use). MeteoSwiss'
 * own pictograms are not open; only the pictogram's number is used here,
 * and the newsletter shows Bajour's own logo for it.
 *
 * There is no query by place: every parameter of every hourly run is one
 * national CSV (~1.3 MB for a daily one). So this runs on the server, reads
 * the four daily files of the newest complete run once, and keeps Basel's
 * lines for every day they cover until a newer run appears.
 */

const STAC_ITEMS =
  'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-local-forecasting/items?limit=10';

/** PLZ 4001 Basel (`ogd-local-forecasting_meta_point.csv`). */
export const BASEL_POINT_ID = '400100';

/**
 * Daily values over the local day: the daytime pictogram (1–42), min and
 * max temperature at 2 m in °C, and the precipitation total in mm.
 */
const PARAMETERS = ['jp2000d0', 'tre200pn', 'tre200px', 'rka150p0'] as const;

type Parameter = (typeof PARAMETERS)[number];

/** A run is asked for again at most this often (a new one comes every hour). */
const RUN_TTL = 15 * 60 * 1000;

const TIMEOUT = 20_000;

/** A generic name: the terms ask for none, and no personal data goes out. */
const USER_AGENT = 'wepublish-newsletter/1.0';

export interface DayForecast {
  /** `YYYY-MM-DD`, Basel's calendar day. */
  day: string;
  /** MeteoSwiss' daytime pictogram number, 1–42. */
  symbol: number;
  min: number | null;
  max: number | null;
  /** Precipitation total in mm. */
  precipitation: number | null;
  /** The run the values come from, `YYYYMMDDHHmm` UTC. */
  run: string;
}

interface StacItems {
  features?: { assets?: Record<string, { href?: string }> }[];
}

/** The newest run that has every parameter, and the files to read. */
export function newestRun(
  hrefs: string[]
): { run: string; files: Record<Parameter, string> } | undefined {
  const runs = [
    ...new Set(
      hrefs.flatMap(href => {
        const run = /vnut12\.lssw\.(\d{12})\./.exec(href)?.[1];

        return run ? [run] : [];
      })
    ),
  ].sort((a, b) => b.localeCompare(a));

  for (const run of runs) {
    const files = {} as Record<Parameter, string>;

    for (const parameter of PARAMETERS) {
      const href = hrefs.find(each =>
        each.endsWith(`.${run}.${parameter}.csv`)
      );

      if (!href) {
        break;
      }

      files[parameter] = href;
    }

    if (Object.keys(files).length === PARAMETERS.length) {
      return { run, files };
    }
  }

  return undefined;
}

/**
 * The point's values by local day, from one parameter's CSV:
 * `point_id;point_type_id;Date;value`, Date as `YYYYMMDD0000`.
 */
export function pointValues(csv: string, pointId: string): Map<string, number> {
  const values = new Map<string, number>();

  for (const line of csv.split(/\r?\n/)) {
    if (!line.startsWith(`${pointId};`)) {
      continue;
    }

    const [, , date, raw] = line.split(';');
    const value = Number.parseFloat(raw ?? '');

    if (/^\d{8}0000$/.test(date ?? '') && Number.isFinite(value)) {
      values.set(
        `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
        value
      );
    }
  }

  return values;
}

/** The message, and a failed fetch's network reason (`fetch failed` alone says nothing). */
function describe(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  return error.cause instanceof Error ?
      `${error.message} (${error.cause.message})`
    : error.message;
}

/** Basel's forecast for every day of one run. */
type RunForecast = { run: string; days: Map<string, DayForecast> };

@Injectable()
export class NewsletterWeatherService {
  private logger = new Logger(NewsletterWeatherService.name);
  private cached?: { at: number; forecast: RunForecast };
  private inflight?: Promise<RunForecast>;

  /** One retry: a dropped connection to data.geo.admin.ch is not rare. */
  private async get(url: string, retry = true): Promise<Response> {
    let response: Response;

    try {
      response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (error) {
      if (retry) {
        return this.get(url, false);
      }

      throw error;
    }

    if (!response.ok) {
      throw new Error(`MeteoSchweiz antwortet mit ${response.status}`);
    }

    return response;
  }

  private async load(): Promise<RunForecast> {
    const items = (await (await this.get(STAC_ITEMS)).json()) as StacItems;
    const hrefs = (items.features ?? []).flatMap(feature =>
      Object.values(feature.assets ?? {}).flatMap(({ href }) =>
        href ? [href] : []
      )
    );
    const newest = newestRun(hrefs);

    if (!newest) {
      throw new Error('MeteoSchweiz hat keinen vollständigen Prognoselauf');
    }

    // The same run as last time: nothing new to read.
    if (this.cached?.forecast.run === newest.run) {
      return this.cached.forecast;
    }

    const decoder = new TextDecoder('windows-1252');
    const values = Object.fromEntries(
      await Promise.all(
        PARAMETERS.map(async parameter => {
          const response = await this.get(newest.files[parameter]);

          return [
            parameter,
            pointValues(
              decoder.decode(await response.arrayBuffer()),
              BASEL_POINT_ID
            ),
          ] as const;
        })
      )
    ) as Record<Parameter, Map<string, number>>;

    const days = new Map<string, DayForecast>();

    for (const [day, symbol] of values.jp2000d0) {
      days.set(day, {
        day,
        symbol,
        min: values.tre200pn.get(day) ?? null,
        max: values.tre200px.get(day) ?? null,
        precipitation: values.rka150p0.get(day) ?? null,
        run: newest.run,
      });
    }

    return { run: newest.run, days };
  }

  private async current(): Promise<RunForecast> {
    if (this.cached && Date.now() - this.cached.at < RUN_TTL) {
      return this.cached.forecast;
    }

    this.inflight ??= this.load()
      .then(forecast => {
        this.cached = { at: Date.now(), forecast };

        return forecast;
      })
      .finally(() => {
        this.inflight = undefined;
      });

    return this.inflight;
  }

  /** Basel's forecast for `day` (`YYYY-MM-DD`), or null if the run has none. */
  async forecast(day: string): Promise<DayForecast | null> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      throw new Error('Datum muss JJJJ-MM-TT sein');
    }

    try {
      return (await this.current()).days.get(day) ?? null;
    } catch (cause) {
      this.logger.warn(`Prognose nicht geladen: ${describe(cause)}`);
      throw new Error(
        'Die Prognose von MeteoSchweiz ist gerade nicht erreichbar'
      );
    }
  }
}
