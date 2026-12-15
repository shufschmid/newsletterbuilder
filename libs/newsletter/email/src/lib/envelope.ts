import type { NewsletterDocument } from './document';

/**
 * What an issue says about itself outside its body: the subject line with
 * its running number, and the sender's name.
 */

/**
 * A subject that counts: «Basel Briefing #1746: Busy Sunday» is the start
 * «Basel Briefing #», the number 1746 and the separator «: »; what follows
 * belongs to one day.
 */
export interface SubjectStart {
  prefix: string;
  number: number;
  separator: string;
}

const NUMBERED = /^(.*?#)(\d{1,9})([\s:–—|·-]*)/u;

export function subjectStart(
  subject: string | undefined
): SubjectStart | undefined {
  const found = subject ? NUMBERED.exec(subject) : null;

  return found ?
      { prefix: found[1], number: Number(found[2]), separator: found[3] }
    : undefined;
}

const written = ({ prefix, number, separator }: SubjectStart) =>
  // The space after «:» is where the author goes on writing.
  `${prefix}${number}${separator.trim() ? `${separator.trim()} ` : separator}`;

/**
 * A subject without its day: the start with its number, or nothing when it
 * does not count. What a template made from an issue keeps.
 */
export function subjectFormat(subject: string | undefined): string | undefined {
  const start = subjectStart(subject);

  return start ? written(start) : undefined;
}

/**
 * The subject a new issue starts with: the number after the highest one
 * among `used` (the subjects of the issues so far with the same start), and
 * never below the start's own, so a template can set the first number or
 * jump ahead.
 */
export function nextSubject(
  start: SubjectStart,
  used: (string | undefined)[]
): string {
  const taken = used
    .map(subjectStart)
    .filter(each => each?.prefix === start.prefix)
    .map(each => (each?.number ?? 0) + 1);

  return written({ ...start, number: Math.max(start.number, ...taken) });
}

/** In a sender's name: the first name of who writes the issue. */
export const SENDER_FIRST_NAME = '{Vorname}';

const FIRST_NAME = /\{\s*vorname\s*\}/giu;

/** Who writes the issue: the author its greeting names. */
export function issueAuthor(
  document: Pick<NewsletterDocument, 'blocks'>
): string {
  for (const block of document.blocks) {
    if (block.type === 'greeting' && block.author.trim()) {
      return block.author.trim();
    }
  }

  return '';
}

/**
 * The sender's name as it goes out: `fromName` with `{Vorname}` replaced by
 * the author's first name («{Vorname} von Bajour.ch» → «David von
 * Bajour.ch»). `missingAuthor` says the name asks for an author the issue
 * does not have yet; it must not go out like that.
 */
export function senderName(
  fromName: string | undefined,
  author: string
): { name: string; missingAuthor: boolean } {
  const pattern = (fromName ?? '').trim();
  const firstName = author.trim().split(/\s+/u)[0] ?? '';
  const asks = pattern.search(FIRST_NAME) !== -1;

  return {
    name: pattern.replace(FIRST_NAME, firstName).replace(/\s+/gu, ' ').trim(),
    missingAuthor: asks && !firstName,
  };
}
