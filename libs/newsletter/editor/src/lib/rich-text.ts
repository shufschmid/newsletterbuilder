/**
 * Prose lines (the newsletter's `**fett**` / `[Text](url)` / `- ` markup) as
 * the TipTap document an article's rich-text block stores — what the CMS
 * editor itself would have written for the same text.
 */
import type { BodyRun } from '@wepublish/newsletter/email';
import type { RichtextJSONDocument } from '@wepublish/richtext';
import { markupBody } from '@wepublish/newsletter/email';

interface TextNode {
  type: 'text';
  text: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

interface Node {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Array<Node | TextNode>;
}

function textNode(run: BodyRun): TextNode {
  const marks: NonNullable<TextNode['marks']> = [];

  if (run.bold) {
    marks.push({ type: 'bold' });
  }

  if (run.href) {
    marks.push({
      type: 'link',
      attrs: {
        href: run.href,
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
        class: null,
      },
    });
  }

  return marks.length ?
      { type: 'text', text: run.text, marks }
    : { type: 'text', text: run.text };
}

const paragraph = (runs: BodyRun[]): Node => ({
  type: 'paragraph',
  attrs: { textAlign: 'left' },
  content: runs.filter(run => run.text).map(textNode),
});

export function richTextDocument(lines: string[]): RichtextJSONDocument {
  const content: Node[] = [];
  let list: Node | undefined;

  for (const each of markupBody(lines)) {
    if (each.marker) {
      const items: Node[] = list?.content ?? [];
      list ??= { type: 'bulletList', content: items };
      items.push({ type: 'listItem', content: [paragraph(each.runs)] });
      continue;
    }

    if (list) {
      content.push(list);
      list = undefined;
    }

    content.push(paragraph(each.runs));
  }

  if (list) {
    content.push(list);
  }

  // Built from the same node and mark names the CMS editor writes; the
  // scalar is checked as an object only, so the cast is the type's business.
  return {
    type: 'doc',
    content: content.length ? content : [paragraph([])],
  } as unknown as RichtextJSONDocument;
}
