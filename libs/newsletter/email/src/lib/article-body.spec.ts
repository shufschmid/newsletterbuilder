import { resolveBodyLinks, richTextBody } from './article-body';

const text = (value: string, marks: unknown[] = []) => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks } : {}),
});
const link = (href: string) => ({
  type: 'link',
  attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' },
});
const paragraph = (...content: unknown[]) => ({
  type: 'paragraph',
  attrs: { textAlign: 'left' },
  content,
});
const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('richTextBody', () => {
  it('keeps a link inside the sentence, as the portrait articles write it', () => {
    expect(
      richTextBody([
        doc(
          paragraph(
            text('er die Trump-Blasphemie «'),
            text('Saint or Sinner', [link('https://bajour.ch/a/trump')]),
            text('» ausstellt.')
          )
        ),
      ])
    ).toEqual([
      {
        runs: [
          { text: 'er die Trump-Blasphemie «' },
          { text: 'Saint or Sinner', href: 'https://bajour.ch/a/trump' },
          { text: '» ausstellt.' },
        ],
      },
    ]);
  });

  it('reads every document in order and skips blank paragraphs', () => {
    expect(
      richTextBody([
        doc(paragraph(text('Eins')), paragraph(), paragraph(text('   '))),
        doc(paragraph(text('Zwei'))),
      ])
    ).toEqual([{ runs: [{ text: 'Eins' }] }, { runs: [{ text: 'Zwei' }] }]);
  });

  it('carries bold and italic and joins neighbours with the same marks', () => {
    expect(
      richTextBody([
        doc(
          paragraph(
            text('ganz ', [{ type: 'bold' }]),
            text('fett', [{ type: 'bold' }]),
            text(' und '),
            text('schräg', [{ type: 'italic' }, { type: 'underline' }])
          )
        ),
      ])
    ).toEqual([
      {
        runs: [
          { text: 'ganz fett', bold: true },
          { text: ' und ' },
          { text: 'schräg', italic: true },
        ],
      },
    ]);
  });

  it('drops a link a click must not follow, and keeps its text', () => {
    expect(
      richTextBody([
        doc(
          paragraph(
            text('hier', [link('javascript:alert(1)')]),
            text(' oder ', [link('mailto:redaktion@bajour.ch')])
          )
        ),
      ])
    ).toEqual([
      {
        runs: [
          { text: 'hier' },
          { text: ' oder', href: 'mailto:redaktion@bajour.ch' },
        ],
      },
    ]);
  });

  it('never turns the text into the newsletter markup', () => {
    const [paragraph1] = richTextBody([
      doc(paragraph(text('**nicht fett** [kein](https://link.example)'))),
    ]);

    expect(paragraph1.runs).toEqual([
      { text: '**nicht fett** [kein](https://link.example)' },
    ]);
  });

  it('turns a line break into a space and trims the paragraph', () => {
    expect(
      richTextBody([
        doc(paragraph(text(' oben'), { type: 'hardBreak' }, text('unten '))),
      ])
    ).toEqual([{ runs: [{ text: 'oben unten' }] }]);
  });

  it('marks list items, a heading bold, and reads quotes as paragraphs', () => {
    expect(
      richTextBody([
        doc(
          { type: 'heading', attrs: { level: 2 }, content: [text('Titel')] },
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [paragraph(text('erstens')), paragraph(text('mehr'))],
              },
              { type: 'listItem', content: [paragraph(text('zweitens'))] },
            ],
          },
          {
            type: 'orderedList',
            attrs: { start: 3 },
            content: [
              { type: 'listItem', content: [paragraph(text('drei'))] },
              { type: 'listItem', content: [paragraph(text('vier'))] },
            ],
          },
          { type: 'blockquote', content: [paragraph(text('Zitat'))] }
        ),
      ])
    ).toEqual([
      { runs: [{ text: 'Titel', bold: true }] },
      { runs: [{ text: 'erstens' }], marker: '• ' },
      { runs: [{ text: 'mehr' }] },
      { runs: [{ text: 'zweitens' }], marker: '• ' },
      { runs: [{ text: 'drei' }], marker: '3. ' },
      { runs: [{ text: 'vier' }], marker: '4. ' },
      { runs: [{ text: 'Zitat' }] },
    ]);
  });

  it('keeps a code block and a table row as one paragraph each', () => {
    const cell = (value: string) => ({
      type: 'tableCell',
      content: [paragraph(text(value))],
    });

    expect(
      richTextBody([
        doc(
          { type: 'codeBlock', content: [text('zeile eins\nzeile zwei')] },
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [cell('Ort'), cell('Basel')] },
            ],
          }
        ),
      ])
    ).toEqual([
      { runs: [{ text: 'zeile eins zeile zwei' }] },
      { runs: [{ text: 'Ort' }, { text: ' – ' }, { text: 'Basel' }] },
    ]);
  });

  it('keeps a link to the site itself for later, not one leaving it', () => {
    expect(
      richTextBody([
        doc(
          paragraph(
            text('intern', [link('/a/andere-geschichte')]),
            text(' und ', []),
            text('fremd', [link('//evil.example/x')])
          )
        ),
      ])
    ).toEqual([
      {
        runs: [
          { text: 'intern', href: '/a/andere-geschichte' },
          { text: ' und fremd' },
        ],
      },
    ]);
  });

  it('trims a paragraph across runs that are only whitespace', () => {
    expect(
      richTextBody([doc(paragraph(text('  '), text(' Text '), text(' ')))])
    ).toEqual([{ runs: [{ text: 'Text' }] }]);
  });

  it('ignores whatever is not a document', () => {
    expect(richTextBody([null, 'text', 42, { content: 'nope' }])).toEqual([]);
  });
});

describe('resolveBodyLinks', () => {
  const body = [
    {
      runs: [
        { text: 'intern', href: '/a/x' },
        { text: 'extern', href: 'https://example.com/y' },
      ],
    },
  ];

  it('makes a site link absolute against the article address', () => {
    expect(resolveBodyLinks(body, 'https://bajour.ch/a/lakis')).toEqual([
      {
        runs: [
          { text: 'intern', href: 'https://bajour.ch/a/x' },
          { text: 'extern', href: 'https://example.com/y' },
        ],
      },
    ]);
  });

  it('turns it into plain text without an absolute address', () => {
    expect(resolveBodyLinks(body, '/a/lakis')[0].runs[0]).toEqual({
      text: 'intern',
    });
  });
});
