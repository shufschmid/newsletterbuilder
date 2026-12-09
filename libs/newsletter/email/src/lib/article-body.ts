/**
 * An article's own text, as the «Basler*in des Tages» card shows it.
 *
 * The portrait articles keep everything in their blocks: the sentence
 * «Basler*in des Tages ist …, weil …» is the kicker, the photo is an image
 * block and the reason is a rich-text block, with the lead left empty. So the
 * card reads the rich text itself.
 *
 * The text arrives as the article editor's rich-text document (ProseMirror
 * JSON) and leaves as plain data: paragraphs of runs, each run with its text
 * and the few marks a mail can carry. It is never turned into markup, not even
 * the newsletter's own `**bold**`/`[link](…)` syntax: an article that happens
 * to contain those characters would otherwise gain formatting, or a link, that
 * its author never set.
 */

export interface BodyRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /**
   * http(s) and mailto links, plus site-relative ones (`/a/…`) until
   * `resolveBodyLinks` makes them absolute; anything else stays plain text.
   */
  href?: string;
}

export interface BodyParagraph {
  runs: BodyRun[];
  /** `• ` or `3. ` in front of a list item's first paragraph. */
  marker?: string;
}

interface RichNode {
  type?: unknown;
  text?: unknown;
  marks?: unknown;
  content?: unknown;
  attrs?: unknown;
}

const asNode = (value: unknown): RichNode | undefined =>
  value && typeof value === 'object' ? (value as RichNode) : undefined;

const childrenOf = (node: RichNode): RichNode[] =>
  Array.isArray(node.content) ?
    node.content.flatMap(child => asNode(child) ?? [])
  : [];

/** A link the mail may carry as it is: a reader's click must not run anything. */
export function isMailHref(href: string | undefined): href is string {
  return !!href && /^(https?:\/\/|mailto:)/i.test(href);
}

/**
 * `/a/slug`: the article editor's link field accepts these for links to the
 * site's own pages. Not `//host`, which would leave the site.
 */
const isSiteRelative = (href: string) => /^\/(?!\/)/.test(href);

function linkHref(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const href = value.trim();

  return isMailHref(href) || isSiteRelative(href) ? href : undefined;
}

/**
 * Makes the site-relative links absolute against the article's own address,
 * so a link to another article still works from a mail. Without an absolute
 * address to resolve against, such a link becomes plain text.
 */
export function resolveBodyLinks(
  paragraphs: BodyParagraph[],
  articleUrl: string
): BodyParagraph[] {
  let origin: string | undefined;

  try {
    const url = new URL(articleUrl);

    origin = /^https?:$/.test(url.protocol) ? url.origin : undefined;
  } catch {
    origin = undefined;
  }

  return paragraphs.map(paragraph => ({
    ...paragraph,
    runs: paragraph.runs.map(run => {
      if (!run.href || !isSiteRelative(run.href)) {
        return run;
      }

      const { href, ...rest } = run;

      return origin ? { ...rest, href: new URL(href, origin).href } : rest;
    }),
  }));
}

function runOf(node: RichNode): BodyRun | undefined {
  if (typeof node.text !== 'string' || !node.text) {
    return undefined;
  }

  const run: BodyRun = { text: node.text };
  const marks = Array.isArray(node.marks) ? node.marks : [];

  for (const mark of marks.flatMap(each => asNode(each) ?? [])) {
    if (mark.type === 'bold') {
      run.bold = true;
    } else if (mark.type === 'italic') {
      run.italic = true;
    } else if (mark.type === 'link') {
      const attrs =
        mark.attrs && typeof mark.attrs === 'object' ?
          (mark.attrs as { href?: unknown })
        : undefined;
      const href = linkHref(attrs?.href);

      if (href) {
        run.href = href;
      }
    }
  }

  return run;
}

const sameMarks = (a: BodyRun, b: BodyRun) =>
  !!a.bold === !!b.bold && !!a.italic === !!b.italic && a.href === b.href;

/**
 * The runs of one paragraph, neighbours with the same marks joined: the
 * editor splits a run wherever a mark was once toggled, and each piece would
 * otherwise become its own `<a>` or `<strong>` in the mail.
 */
function inlineRuns(node: RichNode): BodyRun[] {
  const runs: BodyRun[] = [];

  const push = (run: BodyRun) => {
    const last = runs[runs.length - 1];

    if (last && sameMarks(last, run)) {
      last.text += run.text;
    } else {
      runs.push({ ...run });
    }
  };

  for (const child of childrenOf(node)) {
    if (child.type === 'hardBreak') {
      // A soft line break inside a paragraph reads as a space in a card this
      // narrow; a `<br>` would leave a ragged half line.
      push({ text: ' ' });
      continue;
    }

    const run = runOf(child);

    if (run) {
      push(run);
    } else {
      // Inline nodes the mail does not know (mentions, emoji) still hold text.
      inlineRuns(child).forEach(push);
    }
  }

  return runs;
}

const hasText = (runs: BodyRun[]) => runs.some(run => run.text.trim());

/**
 * Trims the paragraph's outer edges, not the spaces between its runs. Runs
 * that were only whitespace at an edge go entirely, so the next one's
 * leading space is trimmed too.
 */
function trimEdges(runs: BodyRun[]): BodyRun[] {
  const trimmed = runs.map(run => ({ ...run }));

  while (trimmed.length && !trimmed[0].text.trimStart()) {
    trimmed.shift();
  }

  while (trimmed.length && !trimmed[trimmed.length - 1].text.trimEnd()) {
    trimmed.pop();
  }

  if (trimmed.length) {
    trimmed[0].text = trimmed[0].text.trimStart();
    trimmed[trimmed.length - 1].text =
      trimmed[trimmed.length - 1].text.trimEnd();
  }

  return trimmed;
}

function paragraphOf(runs: BodyRun[]): BodyParagraph | undefined {
  return hasText(runs) ? { runs: trimEdges(runs) } : undefined;
}

/** A code block holds its text directly, line breaks included. */
function codeRuns(node: RichNode): BodyRun[] {
  return inlineRuns(node).map(run => ({
    ...run,
    text: run.text.replace(/\s*\n\s*/g, ' '),
  }));
}

/** One table row as one paragraph, its cells side by side. */
function rowParagraph(row: RichNode): BodyParagraph | undefined {
  const runs = childrenOf(row).flatMap((cell, index) => {
    const cellRuns = collectAll(cell).flatMap((paragraph, at) => [
      ...(at ? [{ text: ' ' }] : []),
      ...paragraph.runs,
    ]);

    return cellRuns.length && index ? [{ text: ' – ' }, ...cellRuns] : cellRuns;
  });

  return paragraphOf(runs);
}

/** The paragraphs of one list, each item's first one carrying its marker. */
function listParagraphs(list: RichNode): BodyParagraph[] {
  const ordered = list.type === 'orderedList';
  const attrs =
    list.attrs && typeof list.attrs === 'object' ?
      (list.attrs as { start?: unknown })
    : {};
  const start =
    typeof attrs.start === 'number' && Number.isInteger(attrs.start) ?
      attrs.start
    : 1;

  return childrenOf(list).flatMap((item, index) => {
    const paragraphs = collectAll(item);
    const [first] = paragraphs;

    // An item that opens with a nested list keeps that list's own markers.
    if (first && !first.marker) {
      first.marker = ordered ? `${start + index}. ` : '• ';
    }

    return paragraphs;
  });
}

function collect(node: RichNode, out: BodyParagraph[]) {
  for (const child of childrenOf(node)) {
    let paragraph: BodyParagraph | undefined;

    switch (child.type) {
      case 'paragraph':
        paragraph = paragraphOf(inlineRuns(child));
        break;
      case 'heading':
        // A subheading stays recognisable in the card's running text.
        paragraph = paragraphOf(
          inlineRuns(child).map(run => ({ ...run, bold: true }))
        );
        break;
      case 'codeBlock':
        paragraph = paragraphOf(codeRuns(child));
        break;
      case 'tableRow':
        paragraph = rowParagraph(child);
        break;
      case 'bulletList':
      case 'orderedList':
        out.push(...listParagraphs(child));
        continue;
      default:
        // listItem, blockquote, table and anything newer: descend.
        collect(child, out);
        continue;
    }

    if (paragraph) {
      out.push(paragraph);
    }
  }
}

function collectAll(node: RichNode): BodyParagraph[] {
  const out: BodyParagraph[] = [];

  collect(node, out);

  return out;
}

/**
 * The paragraphs of the given rich-text documents, in order. Blank paragraphs
 * are dropped; a value that is not a document contributes nothing.
 */
export function richTextBody(documents: unknown[]): BodyParagraph[] {
  return documents.flatMap(document => {
    const node = asNode(document);

    return node ? collectAll(node) : [];
  });
}
