import type { NewsletterDocument } from './document';
import {
  articleIdsIn,
  articleImageWidths,
  imagesIn,
  portraitFromArticle,
  portraitIdsIn,
  resolveImages,
  resolveTeasers,
  teaserFromArticle,
} from './resolve';
import { theme } from './theme';

const article = {
  id: 'article-1',
  title: 'Solar im Winter',
  lead: 'Lead',
  url: 'https://example.com/a/solar',
  preTitle: 'SUPSI',
  imageUrl: 'https://media.example.com/image-1?format=jpeg',
};

const document: NewsletterDocument = {
  preheader: '',
  blocks: [
    { type: 'teaser', variant: 'big', articleId: 'article-1' },
    { type: 'teaser', variant: 'short', articleId: 'gone' },
    { type: 'image', imageId: 'logo', alt: 'Logo' },
    { type: 'image', alt: 'Nothing picked yet' },
    {
      type: 'panel',
      title: 'Gewusst?',
      paragraphs: [],
      imageId: 'logo',
    },
    { type: 'image', imageId: 'deleted', alt: '' },
  ],
};

describe('teaserFromArticle', () => {
  it('maps the kicker and keeps the image url as it is', () => {
    expect(teaserFromArticle(article)).toEqual({
      kicker: 'SUPSI',
      title: 'Solar im Winter',
      lead: 'Lead',
      url: 'https://example.com/a/solar',
      imageUrl: 'https://media.example.com/image-1?format=jpeg',
    });
  });
});

describe('resolveTeasers', () => {
  it('fills teasers and reports the articles it could not find', () => {
    const resolved = resolveTeasers(document, new Map([[article.id, article]]));

    expect(resolved.missing).toEqual(['gone']);
    expect(resolved.document.blocks[0]).toMatchObject({
      teaser: { title: 'Solar im Winter' },
    });
    expect(resolved.document.blocks[1]).toMatchObject({ teaser: undefined });
  });

  it('lists every article in document order', () => {
    expect(articleIdsIn(document)).toEqual(['article-1', 'gone']);
  });
});

describe('images', () => {
  it('lists every image once, at the widest size it is drawn', () => {
    expect(imagesIn(document)).toEqual([
      { id: 'logo', renderedWidth: theme.contentWidth },
      { id: 'deleted', renderedWidth: theme.contentWidth },
    ]);
  });

  it('points image and panel blocks at the url of their image', () => {
    const { blocks } = resolveImages(
      document,
      new Map([['logo', 'https://media.example.com/logo']])
    );

    expect(blocks[2]).toMatchObject({ src: 'https://media.example.com/logo' });
    expect(blocks[3]).not.toHaveProperty('src');
    expect(blocks[4]).toMatchObject({
      imageUrl: 'https://media.example.com/logo',
    });
    expect(blocks[5]).toMatchObject({ src: undefined });
  });
});

describe('the «Basler*in des Tages» card', () => {
  const withCard: NewsletterDocument = {
    preheader: '',
    blocks: [
      { type: 'teaser', variant: 'big', articleId: 'article-1' },
      { type: 'portrait', articleId: 'article-1' },
      { type: 'portrait', articleId: 'gone' },
      { type: 'teaser', variant: 'short', articleId: 'teaser-only' },
    ],
  };

  it('is resolved like a teaser, credit included', () => {
    const resolved = resolveTeasers(
      withCard,
      new Map([
        [article.id, { ...article, imageSource: ' Screenshot Instagram ' }],
      ])
    );

    expect(resolved.missing).toEqual(['gone', 'teaser-only']);
    expect(resolved.document.blocks[1]).toMatchObject({
      teaser: { title: 'Solar im Winter', imageSource: 'Screenshot Instagram' },
    });
  });

  const body = [{ runs: [{ text: 'er die Passage zur Kunstmeile macht.' }] }];
  const blocks = {
    body,
    imageUrl: 'https://media.example.com/block-photo?format=jpeg',
    imageSource: ' Bajour ',
  };

  it('takes the text and, without an article image, the photo from the blocks', () => {
    expect(
      portraitFromArticle({ ...article, imageUrl: null, blocks })
    ).toMatchObject({
      kicker: 'SUPSI',
      imageUrl: 'https://media.example.com/block-photo?format=jpeg',
      imageSource: 'Bajour',
      body,
    });
  });

  it('keeps the article image and its credit over the image block', () => {
    expect(
      portraitFromArticle({ ...article, imageSource: 'Archiv', blocks })
    ).toMatchObject({
      imageUrl: article.imageUrl,
      imageSource: 'Archiv',
      body,
    });
  });

  it('makes the links to the site absolute against the article address', () => {
    expect(
      portraitFromArticle({
        ...article,
        blocks: {
          ...blocks,
          body: [{ runs: [{ text: 'mehr', href: '/a/mehr' }] }],
        },
      }).body
    ).toEqual([
      { runs: [{ text: 'mehr', href: 'https://example.com/a/mehr' }] },
    ]);
  });

  it('is a plain teaser while the blocks are not loaded', () => {
    expect(portraitFromArticle(article)).toEqual(teaserFromArticle(article));
  });

  it('reads the blocks for the card only, not for a teaser of the same article', () => {
    const resolved = resolveTeasers(
      withCard,
      new Map([[article.id, { ...article, blocks }]])
    );

    expect(resolved.document.blocks[0]).toMatchObject({
      teaser: { title: 'Solar im Winter' },
    });
    expect(resolved.document.blocks[0]).not.toHaveProperty('teaser.body');
    expect(resolved.document.blocks[1]).toMatchObject({ teaser: { body } });
  });

  it('asks for its article and draws the image across the column', () => {
    expect(articleIdsIn(withCard)).toEqual([
      'article-1',
      'article-1',
      'gone',
      'teaser-only',
    ]);
    expect(portraitIdsIn(withCard)).toEqual(['article-1', 'gone']);
    expect(articleImageWidths(withCard)).toEqual(
      new Map([
        ['article-1', theme.contentWidth],
        ['gone', theme.contentWidth],
        ['teaser-only', theme.bigTeaser.imageWidth],
      ])
    );
  });
});
