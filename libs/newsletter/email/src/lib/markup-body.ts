/**
 * The bridge between an article's text (`BodyParagraph[]`, read from its
 * rich-text blocks) and the newsletter's own prose markup (`**fett**`,
 * `[Text](url)`, `- ` bullets; see `inline.tsx`).
 *
 * The editor edits article text in the newsletter's prose field, so a
 * «Basler*in des Tages» or a Kurz-News can be corrected without leaving the
 * issue: `bodyMarkup` turns the article's paragraphs into the lines that field
 * edits, `markupBody` turns edited lines back into paragraphs the cards draw.
 *
 * Lossy on purpose, in one direction only: the markup has no italics, and a
 * bold link becomes a plain link. Those are the forms the prose field cannot
 * show either, so nothing appears in the field that the card would then drop.
 */
import type { BodyParagraph, BodyRun } from './article-body';
import { inlineMarkup } from './inline';

const BULLET = '- ';
const BULLET_MARKER = '• ';

function runMarkup(run: BodyRun): string {
  const { text } = run;

  if (run.href && !/[[\]]/.test(text) && text.trim()) {
    return `[${text}](${run.href})`;
  }

  if (run.bold && !text.includes('*') && text.trim()) {
    // The delimiters hug the words: `**Titel: **` would read as bold to the
    // pattern, but a trailing space inside them is invisible in the field.
    const lead = text.match(/^\s*/)?.[0] ?? '';
    const trail = text.match(/\s*$/)?.[0] ?? '';

    return `${lead}**${text.trim()}**${trail}`;
  }

  return text;
}

/** An article's paragraphs as prose lines, one per paragraph. */
export function bodyMarkup(paragraphs: BodyParagraph[]): string[] {
  return paragraphs
    .map(paragraph => {
      const text = paragraph.runs.map(runMarkup).join('').trim();

      if (!paragraph.marker) {
        return text;
      }

      return paragraph.marker === BULLET_MARKER ?
          `${BULLET}${text}`
        : `${paragraph.marker}${text}`;
    })
    .filter(line => line.length > 0);
}

/** One prose line as runs: bold, links and plain text. */
export function markupRuns(line: string): BodyRun[] {
  const runs: BodyRun[] = [];
  const pattern = inlineMarkup();
  let last = 0;
  let match: RegExpExecArray | null;

  const plain = (text: string) => {
    if (text) {
      runs.push({ text });
    }
  };

  while ((match = pattern.exec(line)) !== null) {
    // A merge tag: left in the surrounding plain text, as the renderer does.
    if (match[1] !== undefined) {
      continue;
    }

    plain(line.slice(last, match.index));

    if (match[2] !== undefined) {
      runs.push({ text: match[2], bold: true });
    } else {
      runs.push({ text: match[3] ?? '', href: match[4] });
    }

    last = pattern.lastIndex;
  }

  plain(line.slice(last));

  return runs;
}

/** Prose lines as paragraphs, `- ` lines as bullet items. */
export function markupBody(lines: string[]): BodyParagraph[] {
  return lines
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(line =>
      line.startsWith(BULLET) ?
        { runs: markupRuns(line.slice(BULLET.length)), marker: BULLET_MARKER }
      : { runs: markupRuns(line) }
    );
}
