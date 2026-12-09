import { renderToStaticMarkup } from 'react-dom/server';
import { likeUrl, portraitHeading, renderBlock } from './blocks';
import { newIssueDocument } from './new-issue';
import type { NewsletterDocument } from './document';
import { renderParagraphs } from './inline';
import { conditionTags, missingRequiredFooterTags } from './merge-tags';
import { renderNewsletter } from './render';
import { documentText, htmlBytes, newsletterReport } from './report';

const draw = (paragraphs: string[]) =>
  renderToStaticMarkup(<>{renderParagraphs(paragraphs, {})}</>);

describe('inline markup', () => {
  it('leaves two adjacent merge tags alone instead of reading a bold run between them', () => {
    const html = draw(['*|IFNOT:ARCHIVE_PAGE|**|LIST:ADDRESSLINE|**|END:IF|*']);

    expect(html).toContain(
      '*|IFNOT:ARCHIVE_PAGE|**|LIST:ADDRESSLINE|**|END:IF|*'
    );
    expect(html).not.toContain('<strong>');
  });

  it('draws bold and underlined links', () => {
    const html = draw(['**fett** und [Link](https://example.com)']);

    expect(html).toContain('<strong>fett</strong>');
    expect(html).toMatch(
      /<a href="https:\/\/example.com"[^>]*text-decoration:underline/
    );
  });

  it('folds consecutive bullet lines into one list', () => {
    const html = draw(['Intro', '- eins', '- zwei', 'Outro']);

    expect(html.match(/<ul/g)).toHaveLength(1);
    expect(html.match(/<li/g)).toHaveLength(2);
  });

  it('writes both margins of every paragraph', () => {
    const html = draw(['eins', 'zwei']);

    expect(html.match(/margin-bottom:0/g)).toHaveLength(2);
  });
});

describe('conditionTags', () => {
  it('wraps a merge field in IF', () => {
    expect(
      conditionTags({ field: 'FNAME', operator: 'not', value: 'Bob' })
    ).toEqual({ open: '*|IF:FNAME!=Bob|*', close: '*|END:IF|*' });
  });

  it('puts a negated group into the ELSE branch', () => {
    expect(
      conditionTags({
        kind: 'interest',
        field: 'Kundschaft',
        operator: 'not',
        value: 'Stammkundschaft',
      })
    ).toEqual({
      open: '*|INTERESTED:Kundschaft:Stammkundschaft|**|ELSE:|*',
      close: '*|END:INTERESTED|*',
    });
  });

  it('is no condition while the value is still empty', () => {
    expect(
      conditionTags({ field: 'FNAME', operator: 'is', value: '' })
    ).toBeUndefined();
  });

  it('wraps the whole block in the tags', () => {
    const html = renderToStaticMarkup(
      renderBlock(
        {
          type: 'divider',
          condition: { field: 'FNAME', operator: 'is', value: 'Bob' },
        },
        0
      )
    );

    expect(html.startsWith('*|IF:FNAME=Bob|*')).toBe(true);
    expect(html.endsWith('*|END:IF|*')).toBe(true);
  });
});

describe('image block', () => {
  it('draws nothing until an image is picked', () => {
    expect(
      renderToStaticMarkup(
        <>{renderBlock({ type: 'image', imageId: 'logo', alt: 'Logo' }, 0)}</>
      )
    ).toBe('');
  });

  it('sizes the image by attribute for Outlook', () => {
    const html = renderToStaticMarkup(
      renderBlock(
        {
          type: 'image',
          src: 'https://media.example.com/logo',
          alt: 'Logo',
          gutter: 'none',
        },
        0
      )
    );

    expect(html).toContain('width="660"');
  });
});

const EVERY_BLOCK: NewsletterDocument = {
  preheader: 'Vorschau',
  blocks: [
    { type: 'image', alt: 'Logo', href: 'https://example.com', gutter: 'none' },
    { type: 'meta', left: 'Newsletter', right: '13.8.2026' },
    { type: 'heading', text: 'Titel' },
    { type: 'text', gutter: 'intro', paragraphs: ['**Fett**', '- Liste'] },
    { type: 'button', label: 'Weiter', href: 'https://example.com' },
    { type: 'panel', title: 'Gewusst?', paragraphs: ['Text'] },
    { type: 'rubric', name: 'Solar' },
    { type: 'teaser', variant: 'big', articleId: 'article-1' },
    { type: 'divider' },
    { type: 'teaser', variant: 'short', articleId: 'article-2' },
    { type: 'footer', title: 'Fusszeile', lines: ['Redaktion'] },
  ],
};

describe('renderNewsletter', () => {
  it('never pretty-prints end tags', async () => {
    expect(await renderNewsletter(EVERY_BLOCK)).not.toMatch(/<\/\w+\n/);
  });

  it('gives a new issue the footer tags Mailchimp requires', async () => {
    expect(
      missingRequiredFooterTags(
        await renderNewsletter(newIssueDocument('Ausgabe 1'))
      )
    ).toEqual([]);
  });

  it('starts with the XHTML doctype email clients expect', async () => {
    expect(await renderNewsletter(EVERY_BLOCK)).toMatch(
      /^<!DOCTYPE html PUBLIC "-\/\/W3C\/\/DTD XHTML 1.0 Transitional\/\/EN"/
    );
  });

  it('carries nothing only a browser could use: image preloads, React stream markers', async () => {
    const html = await renderNewsletter({
      preheader: '',
      blocks: [
        {
          type: 'image',
          src: 'https://media.example.com/logo',
          alt: 'Logo',
          gutter: 'none',
        },
      ],
    });

    expect(html).toContain('<img');
    expect(html).not.toContain('rel="preload"');
    expect(html).not.toMatch(/<!--(\$|\/\$|html|head|body)-->/);
  });
});

describe('report', () => {
  it('counts bytes, not characters', () => {
    expect(htmlBytes('ä')).toBe(2);
  });

  it('names the missing footer tags and articles', () => {
    expect(newsletterReport('<p></p>', ['article-1'])).toEqual({
      bytes: 7,
      missingFooter: [
        'ein Abmeldelink (*|UNSUB|*)',
        'die Postadresse (*|HTML:LIST_ADDRESS_HTML|* oder *|LIST:ADDRESS|* oder *|LIST:ADDRESSLINE|*)',
      ],
      missingArticles: ['article-1'],
    });
  });

  it('collects every string of the document', () => {
    const document: NewsletterDocument = {
      preheader: 'Vorschau',
      blocks: [
        { type: 'footer', title: 'ee', lines: [], legal: ['*|UNSUB|*'] },
      ],
    };

    expect(documentText(document).split('\n')).toEqual(
      expect.arrayContaining(['Vorschau', 'ee', '*|UNSUB|*'])
    );
  });
});

describe('the «Basler*in des Tages» card', () => {
  const teaser = {
    title: 'Rita Rossi',
    lead: 'sie mit 80 Jahren zeigt, dass man nie zu alt ist.',
    url: 'https://bajour.ch/a/rita-rossi',
    imageUrl: 'https://media.example.com/rita?format=jpeg',
    imageSource: 'Screenshot Instagram',
  };
  const html = renderToStaticMarkup(
    <>
      {renderBlock(
        { type: 'portrait', articleId: 'rita', teaser, gutter: 'article' },
        0
      )}
    </>
  );

  it('draws it in the Basel Briefing look', () => {
    expect(html).toContain('background-color:#FEDDD2');
    expect(html).toContain('border-radius:9%');
    expect(html).toContain('(Quelle: Screenshot Instagram)');
    expect(html).toContain('Basler*in des Tages ist Rita Rossi, weil …');
    expect(html).toContain(teaser.lead);
  });

  it('links the image and «gefällt mir» to the article', () => {
    expect(html).toContain('href="https://bajour.ch/a/rita-rossi"');
    expect(html).toContain(
      'href="https://bajour.ch/a/rita-rossi?userAction=like"'
    );
    // `<img` only: React also hoists a preload link, which `renderNewsletter`
    // strips from the real mail.
    expect(
      html.match(/<img[^>]*4e8a9c93-8e3a-74f5-f72f-a2ba670eeecf\.gif/g)
    ).toHaveLength(2);
  });

  it('keeps a title that already names the rubric', () => {
    expect(portraitHeading('Basler*in des Tages: Rita Rossi')).toBe(
      'Basler*in des Tages: Rita Rossi'
    );
    expect(likeUrl('https://bajour.ch/a/x?ref=nl')).toBe(
      'https://bajour.ch/a/x?ref=nl&userAction=like'
    );
  });

  it('leaves out the image row when the article has no image', () => {
    const imageless = renderToStaticMarkup(
      <>
        {renderBlock(
          {
            type: 'portrait',
            articleId: 'rita',
            teaser: { ...teaser, imageUrl: undefined },
          },
          0
        )}
      </>
    );

    expect(imageless).not.toContain('padding:18px 18px 0 18px');
    expect(imageless).toContain('padding-top:18px');
    expect(imageless).toContain('Basler*in des Tages ist Rita Rossi');
  });

  it('says so when the article could not be loaded', () => {
    expect(
      renderToStaticMarkup(
        <>{renderBlock({ type: 'portrait', articleId: 'gone' }, 0)}</>
      )
    ).toContain('Artikel konnte nicht geladen werden (gone)');
  });

  describe('from the article blocks', () => {
    const fromBlocks = renderToStaticMarkup(
      <>
        {renderBlock(
          {
            type: 'portrait',
            articleId: 'lakis',
            teaser: {
              kicker: 'Basler*in des Tages ist Lakis Sgouridis, weil...',
              title: 'Lakis Sgouridis',
              lead: 'Der Lead wird nicht gezeigt.',
              url: 'https://bajour.ch/a/lakis',
              imageUrl: 'https://media.example.com/lakis?format=jpeg',
              body: [
                {
                  runs: [
                    { text: 'er mit «' },
                    {
                      text: 'Saint or Sinner',
                      href: 'https://bajour.ch/a/trump',
                    },
                    { text: '» ', bold: true },
                    { text: 'auffällt.', italic: true },
                  ],
                },
                { runs: [{ text: 'Zweiter Absatz.' }] },
                { runs: [{ text: 'Punkt' }], marker: '• ' },
                { runs: [{ text: 'nicht aufgelöst', href: '/a/relativ' }] },
              ],
            },
          },
          0
        )}
      </>
    );

    it('heads the card with the kicker as written', () => {
      expect(fromBlocks).toContain(
        'Basler*in des Tages ist Lakis Sgouridis, weil...'
      );
      expect(fromBlocks).not.toContain('weil …');
    });

    it('draws the text instead of the lead, links in the card pink', () => {
      expect(fromBlocks).not.toContain('Der Lead wird nicht gezeigt.');
      expect(fromBlocks).toMatch(
        /<a href="https:\/\/bajour\.ch\/a\/trump"[^>]*color:#ff0d63[^>]*>Saint or Sinner<\/a>/
      );
      expect(fromBlocks).toContain('<strong>» </strong>');
      expect(fromBlocks).toContain('<em>auffällt.</em>');
      expect(fromBlocks).toContain('Zweiter Absatz.');
      expect(fromBlocks).toContain('• Punkt');
    });

    it('never links what is not an absolute, harmless address', () => {
      expect(fromBlocks).not.toContain('href="/a/relativ"');
      expect(fromBlocks).toContain('nicht aufgelöst');
    });

    it('spaces the paragraphs apart, the first one flush', () => {
      expect(fromBlocks).toMatch(/margin-top:0[^>]*>er mit «/);
      expect(fromBlocks).toMatch(/margin-top:9px[^>]*>Zweiter Absatz\./);
    });

    it('puts the photo above the headline', () => {
      expect(fromBlocks.indexOf('lakis?format=jpeg')).toBeGreaterThan(-1);
      expect(fromBlocks.indexOf('lakis?format=jpeg')).toBeLessThan(
        fromBlocks.indexOf('Basler*in des Tages ist Lakis')
      );
    });

    it('picks the heading from the kicker, then the title, then builds it', () => {
      expect(
        portraitHeading('Rita Rossi', 'Basler*in des Tages ist Rita, weil')
      ).toBe('Basler*in des Tages ist Rita, weil');
      expect(portraitHeading('Rita Rossi', 'Kultur')).toBe(
        'Basler*in des Tages ist Rita Rossi, weil …'
      );
    });

    it('passes over a kicker that is only the rubric name', () => {
      for (const kicker of ['Basler*in des Tages', 'basler*in des tages:']) {
        expect(portraitHeading('Rita Rossi', kicker)).toBe(
          'Basler*in des Tages ist Rita Rossi, weil …'
        );
      }
    });
  });
});
