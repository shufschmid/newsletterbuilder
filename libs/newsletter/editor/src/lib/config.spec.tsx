import { render, screen } from '@testing-library/react';
import type { ComponentConfig } from '@puckeditor/core';
import type { FullImageFragment } from '@wepublish/editor/api';
import type { TFunction } from 'i18next';
import {
  loadPortraits,
  loadRecentArticles,
  rememberArticles,
} from './articles';
import { createConfig } from './config';
import { rememberImages } from './images';

/**
 * The portrait cache as the mocks share it: `lookupPortrait` only answers
 * for what `loadPortraits` has loaded, a tick later, so a `resolveData` that
 * read the cache before awaiting the load would be caught.
 */
const portraitCache = vi.hoisted(() => ({
  loaded: new Set<string>(),
  available: new Set<string>(['older', 'newest']),
  content: {
    body: [{ runs: [{ text: 'er die Passage zur Kunstmeile macht.' }] }],
    imageUrl: 'https://media.example.com/lakis',
    imageSource: null,
  },
}));

vi.mock('./articles', async importOriginal => ({
  ...(await importOriginal<typeof import('./articles')>()),
  loadRecentArticles: vi.fn(async () => []),
  loadPortraits: vi.fn(async (ids: string[]) => {
    await Promise.resolve();

    for (const id of ids) {
      if (portraitCache.available.has(id)) {
        portraitCache.loaded.add(id);
      }
    }
  }),
  lookupPortrait: vi.fn((id?: string) =>
    id && portraitCache.loaded.has(id) ? portraitCache.content : undefined
  ),
}));

const t = ((key: string) => key) as unknown as TFunction;

const draw = (type: string, props: Record<string, unknown>) => {
  const component = createConfig([], t).components[type] as ComponentConfig;

  return render(
    <>{component.render({ id: 'block', puck: {}, ...props } as never)}</>
  );
};

describe('canvas', () => {
  beforeAll(() => {
    rememberImages([
      {
        id: 'logo',
        url: 'https://media.example.com/logo',
      } as FullImageFragment,
    ]);
    rememberArticles([
      {
        id: 'article-1',
        title: 'Solar im Winter',
        lead: 'Lead',
        url: 'https://example.com/a/solar',
        preTitle: null,
        imageUrl: null,
        publishedAt: '2026-10-01T00:00:00.000Z',
        tags: [],
      },
    ]);
  });

  it('asks for an image where none is picked yet', () => {
    draw('image', { imageId: '', alt: 'Logo' });

    expect(screen.getByText('newsletter.editor.pickImage')).toBeTruthy();
  });

  it('draws the picked image from the image cache', () => {
    const { container } = draw('image', { imageId: 'logo', alt: 'Logo' });

    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'https://media.example.com/logo'
    );
  });

  it('draws a teaser from the article cache', () => {
    draw('teaser', {
      variant: 'short',
      article: { id: 'article-1', title: 'Solar im Winter' },
    });

    expect(screen.getByText('Solar im Winter')).toBeTruthy();
  });

  it('names a teaser whose article is gone', () => {
    draw('teaser', {
      variant: 'short',
      article: { id: 'gone', title: 'gone' },
    });

    expect(
      screen.getByText(/Artikel konnte nicht geladen werden \(gone\)/)
    ).toBeTruthy();
  });
});

describe('«Basler*in des Tages»', () => {
  const choice = (id: string, publishedAt: string, tags: string[]) => ({
    id,
    title: id,
    lead: null,
    url: `https://bajour.ch/a/${id}`,
    preTitle: null,
    imageUrl: null,
    publishedAt,
    tags,
  });
  const articles = [
    choice('older', '2026-12-01T06:00:00.000Z', ['Basler*in des Tages']),
    choice('other', '2026-12-06T06:00:00.000Z', ['Politik']),
    choice('newest', '2026-12-05T06:00:00.000Z', ['basler*in des tages']),
  ];
  const resolveData = (props: Record<string, unknown>, trigger: string) => {
    const component = createConfig(articles, t).components
      .portrait as ComponentConfig;

    return component.resolveData?.(
      { props: { id: 'block', ...props } } as never,
      { trigger } as never
    );
  };

  it('picks the newest article with the tag when dragged in', async () => {
    expect(await resolveData({}, 'insert')).toMatchObject({
      props: { article: { id: 'newest', title: 'newest' } },
    });
  });

  it('prefers one published since the editor opened', async () => {
    vi.mocked(loadRecentArticles).mockResolvedValueOnce([
      choice('today', '2026-12-07T06:00:00.000Z', ['Basler*in des Tages']),
    ]);

    expect(await resolveData({}, 'insert')).toMatchObject({
      props: { article: { id: 'today' } },
    });
  });

  it('falls back to the session list when the fresh fetch fails', async () => {
    vi.mocked(loadRecentArticles).mockRejectedValueOnce(new Error('offline'));

    expect(await resolveData({}, 'insert')).toMatchObject({
      props: { article: { id: 'newest' } },
    });
  });

  it('keeps the article it has on any other occasion', async () => {
    vi.mocked(loadRecentArticles).mockClear();
    expect(await resolveData({}, 'load')).toEqual({ props: { id: 'block' } });
    expect(
      await resolveData({ article: { id: 'older', title: 'older' } }, 'insert')
    ).toMatchObject({ props: { article: { id: 'older' } } });
    // Nothing to pick, so nothing to ask the API for.
    expect(loadRecentArticles).not.toHaveBeenCalled();
  });

  it('is offered to Bajour only, but draws everywhere', () => {
    const drawer = (medium?: string) =>
      Object.values(createConfig(articles, t, { medium }).categories ?? {})
        .filter(category => category.visible !== false)
        .flatMap(category => category.components ?? []);

    expect(drawer('bajour')).toContain('portrait');
    expect(drawer('ee-news')).not.toContain('portrait');
    expect(drawer()).not.toContain('portrait');
    expect(createConfig(articles, t).components.portrait).toBeDefined();
  });

  it('says so when no article carries the tag', () => {
    draw('portrait', { article: undefined });

    expect(screen.getByText('newsletter.blocks.portrait.none')).toBeTruthy();
  });

  describe('text and photo from the article blocks', () => {
    const resolveWith = (
      props: Record<string, unknown>,
      trigger: string,
      lastData: unknown = null
    ) =>
      (
        createConfig(articles, t).components.portrait as ComponentConfig
      ).resolveData?.(
        { props: { id: 'block', ...props } } as never,
        { trigger, lastData } as never
      );

    beforeEach(() => {
      portraitCache.loaded.clear();
      vi.mocked(loadPortraits).mockClear();
    });

    it('loads them afresh for a newly picked article and redraws once they are there', async () => {
      expect(
        await resolveWith(
          { article: { id: 'older', title: 'older' } },
          'replace',
          { props: { id: 'block', article: { id: 'newest' } } }
        )
      ).toMatchObject({
        props: { article: { id: 'older' }, blocksFor: 'older' },
      });
      expect(loadPortraits).toHaveBeenCalledWith(['older'], { refresh: true });
    });

    it('loads them afresh for the article it picks when dragged in', async () => {
      expect(await resolveWith({}, 'insert')).toMatchObject({
        props: { article: { id: 'newest' }, blocksFor: 'newest' },
      });
      expect(loadPortraits).toHaveBeenCalledWith(['newest'], { refresh: true });
    });

    it('uses the cache on load and on edits that keep the article', async () => {
      await resolveWith({ article: { id: 'older', title: 'older' } }, 'load');
      await resolveWith(
        { article: { id: 'older', title: 'older' }, gutter: 'none' },
        'replace',
        { props: { id: 'block', article: { id: 'older' } } }
      );

      expect(vi.mocked(loadPortraits).mock.calls).toEqual([
        [['older'], { refresh: false }],
        [['older'], { refresh: false }],
      ]);
    });

    it('sets no marker for an article whose blocks are not there', async () => {
      const resolved = await resolveWith(
        { article: { id: 'unpublished', title: 'unpublished' } },
        'load'
      );

      expect(resolved).toEqual({
        props: {
          id: 'block',
          article: { id: 'unpublished', title: 'unpublished' },
        },
      });
    });

    it('hands Puck the same data back once they are drawn', async () => {
      portraitCache.loaded.add('older');

      const props = {
        article: { id: 'older', title: 'older' },
        blocksFor: 'older',
      };
      const data = { props: { id: 'block', ...props } };
      const component = createConfig(articles, t).components
        .portrait as ComponentConfig;

      expect(
        await component.resolveData?.(
          data as never,
          { trigger: 'move' } as never
        )
      ).toBe(data);
    });

    it('still draws the card when they cannot be loaded', async () => {
      vi.mocked(loadPortraits).mockRejectedValueOnce(new Error('offline'));

      expect(
        await resolveWith(
          { article: { id: 'older', title: 'older' } },
          'insert'
        )
      ).toEqual({
        props: { id: 'block', article: { id: 'older', title: 'older' } },
      });
    });

    it('draws the photo, the kicker as headline and the text in the canvas', () => {
      portraitCache.loaded.add('older');
      rememberArticles([
        {
          ...choice('older', '2026-12-01T06:00:00.000Z', [
            'Basler*in des Tages',
          ]),
          title: 'Lakis Sgouridis',
          preTitle: 'Basler*in des Tages ist Lakis Sgouridis, weil...',
        },
      ]);

      const { container } = draw('portrait', {
        article: { id: 'older', title: 'Lakis Sgouridis' },
      });

      expect(
        screen.getByText('Basler*in des Tages ist Lakis Sgouridis, weil...')
      ).toBeTruthy();
      expect(
        screen.getByText('er die Passage zur Kunstmeile macht.')
      ).toBeTruthy();
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        'https://media.example.com/lakis'
      );
    });
  });
});

describe('root', () => {
  it('has no page fields — neither the preview text nor Puck’s own title', () => {
    // Left undefined, Puck falls back to a `title` field of its own.
    expect(createConfig([], t).root?.fields).toEqual({});
  });
});
