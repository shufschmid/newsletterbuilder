/**
 * The greeting box: who writes the issue, with their photo, and where it
 * comes from.
 *
 * Who is on duty will come from the Dienstplan API
 * (`docs/newsletter/dienstplan-api.md`). It is public, read-only and open
 * to every origin, like Sokrates, so the editor asks it straight from the
 * browser. Until its address is set, the author is picked from `AUTHORS`.
 */

/**
 * The Dienstplan's address, `https://<host>/api/newsletter/dienst`; the
 * issue's date is appended. Empty until the API exists.
 */
export const DIENSTPLAN_URL = '';

export const DIENSTPLAN_AVAILABLE = DIENSTPLAN_URL !== '';

export interface Author {
  name: string;
  /** The author page, linked from the photo. */
  url: string;
  /** The portrait in Mailchimp's file manager, shown at 120×167. */
  imageUrl: string;
}

const IMAGES = 'https://mcusercontent.com/c30add995be4a0a845d9e933a/images';

/**
 * The authors of the Basel Briefings sent since May 2025, each with the
 * photo the newsletter used last (archiv.apps.bajour.ch). The Dienstplan's
 * own list replaces it once the API is there.
 */
export const AUTHORS: Author[] = [
  {
    name: 'David Rutschmann',
    url: 'https://bajour.ch/author/david-rutschmann',
    imageUrl: `${IMAGES}/03ba0458-9b5f-0451-f8fc-cf4599e5d741.jpeg`,
  },
  {
    name: 'Franziska Zambach',
    url: 'https://bajour.ch/author/franziska-zambach',
    imageUrl: `${IMAGES}/4da6b563-e4e4-a57f-601b-ade63ef16f66.png`,
  },
  {
    name: 'Helena Krauser',
    url: 'https://bajour.ch/author/helena-krauser',
    imageUrl: `${IMAGES}/64d8bda9-d63d-38d5-826b-2bcd868aa3ec.jpeg`,
  },
  {
    name: 'Helena Quarck',
    url: 'https://bajour.ch/author/helena-quarck',
    imageUrl: `${IMAGES}/0c0433a0-2898-33db-c861-714c19799b8a.jpeg`,
  },
  {
    name: 'Ina Bullwinkel',
    url: 'https://bajour.ch/author/ina-bullwinkel',
    imageUrl: `${IMAGES}/40a8964e-00b5-3514-79ba-decb6544d213.jpeg`,
  },
  {
    name: 'Jan Soder',
    url: 'https://bajour.ch/author/jan-soder',
    imageUrl: `${IMAGES}/e16af670-8b23-7e72-f3e8-11cd452f6d9c.jpeg`,
  },
  {
    name: 'Lea Meister',
    url: 'https://bajour.ch/author/lea-meister',
    imageUrl: `${IMAGES}/2926f975-412e-aeb0-8163-1345cf88b422.jpeg`,
  },
  {
    name: 'Lina Schumacher',
    url: '',
    imageUrl: `${IMAGES}/cac7b3e9-cab1-a066-e635-ba3b1d84f247.png`,
  },
  {
    name: 'Lukas Nussbaumer',
    url: 'https://bajour.ch/author/lukas-nussbaumer',
    imageUrl: `${IMAGES}/164e3070-1042-03fe-7e0b-bca5a7f98d6d.jpeg`,
  },
  {
    name: 'Michelle Isler',
    url: 'https://bajour.ch/author/michelle-isler',
    imageUrl: `${IMAGES}/860e239f-e955-c6ae-b4b3-c57cbfb727ab.png`,
  },
  {
    name: 'Shahed Staub',
    url: 'https://bajour.ch/author/shahed-staub',
    imageUrl: `${IMAGES}/437146f9-1e14-01f6-39a0-cf87a5643492.jpeg`,
  },
  {
    name: 'Valerie Wendenburg',
    url: 'https://bajour.ch/author/valerie-wendenburg',
    imageUrl: `${IMAGES}/1b8eafad-ec6f-e01a-b74d-c8b1f114a409.png`,
  },
  {
    name: 'Valerie Zaslawski',
    url: 'https://bajour.ch/author/valerie-zaslawski',
    imageUrl: `${IMAGES}/79897193-d43e-c38f-a178-6eddb30a7109.png`,
  },
  {
    name: 'Vera Leuenberger',
    url: '',
    imageUrl: `${IMAGES}/175e5316-5581-4268-ab6a-2ce982c0695f.jpeg`,
  },
];

export function findAuthor(name: string): Author | undefined {
  const wanted = name.trim().toLowerCase();

  return AUTHORS.find(author => author.name.toLowerCase() === wanted);
}

/** The Dienstplan's answer for one issue (see the API document). */
interface DienstAnswer {
  datum_newsletter?: string;
  autorin?: {
    name?: string;
    slug?: string;
    profil_url?: string | null;
    bild_url?: string | null;
  } | null;
}

/**
 * Who writes the issue of `day` (`YYYY-MM-DD`), or null when nobody is on
 * duty or the API is not set up yet.
 */
export async function loadDuty(day: string): Promise<Author | null> {
  if (!DIENSTPLAN_AVAILABLE) {
    return null;
  }

  const response = await fetch(`${DIENSTPLAN_URL}/${day}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Der Dienstplan antwortet mit ${response.status}`);
  }

  const answer = (await response.json()) as DienstAnswer;
  const name = answer.autorin?.name?.trim();

  if (!name) {
    return null;
  }

  // The API's photo and page first; this list fills in what it leaves out.
  const known = findAuthor(name);

  return {
    name,
    url:
      answer.autorin?.profil_url ??
      (answer.autorin?.slug ?
        `https://bajour.ch/author/${encodeURIComponent(answer.autorin.slug)}`
      : (known?.url ?? '')),
    imageUrl: answer.autorin?.bild_url ?? known?.imageUrl ?? '',
  };
}

/** The block's props for an author. */
export function authorProps(author: Author | undefined) {
  return {
    author: author?.name ?? '',
    imageUrl: author?.imageUrl ?? '',
    authorUrl: author?.url ?? '',
  };
}
