import { loadPortraits, lookupPortrait } from './articles';

const query = vi.fn();

vi.mock('@wepublish/editor/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@wepublish/editor/api')>()),
  getApiClientV2: () => ({ query }),
}));

const richText = (value: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
});

const answer = (...nodes: unknown[]) => ({ data: { articles: { nodes } } });

// The caches are module state, so every test uses ids of its own.
const withText = (id: string, text: string) => ({
  id,
  published: {
    blocks: [{ __typename: 'RichTextBlock', richText: richText(text) }],
  },
});

describe('loadPortraits', () => {
  beforeEach(() => {
    query.mockReset();
  });

  it('reads the text and the first existing photo from the displayed blocks', async () => {
    query.mockResolvedValueOnce(
      answer(
        {
          id: 'lakis',
          published: {
            blocks: [
              { __typename: 'TitleBlock' },
              { __typename: 'ImageBlock', image: null },
              {
                __typename: 'ImageBlock',
                image: { id: 'p', source: ' Bajour ', url: 'https://m/p' },
              },
              {
                __typename: 'ImageBlock',
                image: { id: 'q', source: null, url: 'https://m/q' },
              },
              {
                __typename: 'RichTextBlock',
                richText: richText('er die Passage belebt.'),
              },
              { __typename: 'RichTextBlock', richText: richText('Und mehr.') },
            ],
          },
        },
        { id: 'draft', published: null }
      )
    );

    await loadPortraits(['lakis', 'draft', 'lakis']);

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { ids: ['lakis', 'draft'] } })
    );
    expect(lookupPortrait('lakis')).toEqual({
      body: [
        { runs: [{ text: 'er die Passage belebt.' }] },
        { runs: [{ text: 'Und mehr.' }] },
      ],
      imageUrl: 'https://m/p',
      imageSource: 'Bajour',
    });
    expect(lookupPortrait('draft')).toBeUndefined();
  });

  it('asks once for an article, and once for one without published blocks', async () => {
    query.mockResolvedValueOnce(
      answer(withText('once', 'Text'), { id: 'unpublished', published: null })
    );
    await loadPortraits(['once', 'unpublished', 'deleted', '']);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { ids: ['once', 'unpublished', 'deleted'] },
      })
    );

    await loadPortraits(['once', 'unpublished', 'deleted']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('asks again on a refresh and shows the corrected text', async () => {
    query.mockResolvedValueOnce(answer(withText('corrected', 'Alt.')));
    await loadPortraits(['corrected']);

    query.mockResolvedValueOnce(answer(withText('corrected', 'Korrigiert.')));
    await loadPortraits(['corrected'], { refresh: true });

    expect(query).toHaveBeenCalledTimes(2);
    expect(lookupPortrait('corrected')?.body).toEqual([
      { runs: [{ text: 'Korrigiert.' }] },
    ]);
  });

  it('forgets an article that was unpublished since', async () => {
    query.mockResolvedValueOnce(answer(withText('withdrawn', 'Text')));
    await loadPortraits(['withdrawn']);

    query.mockResolvedValueOnce(answer({ id: 'withdrawn', published: null }));
    await loadPortraits(['withdrawn'], { refresh: true });

    expect(lookupPortrait('withdrawn')).toBeUndefined();
  });

  it('keeps what it has when the request fails', async () => {
    query.mockResolvedValueOnce(answer(withText('offline', 'Text')));
    await loadPortraits(['offline']);

    query.mockRejectedValueOnce(new Error('offline'));
    await expect(loadPortraits(['offline'], { refresh: true })).rejects.toThrow(
      'offline'
    );

    expect(lookupPortrait('offline')?.body).toEqual([
      { runs: [{ text: 'Text' }] },
    ]);
  });
});
