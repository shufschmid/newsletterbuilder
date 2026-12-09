/** Prose as the fields hold it — one string — and as blocks store it: lines. */
export const toLines = (value: unknown): string[] =>
  typeof value === 'string' ?
    value
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
  : [];

export const fromLines = (lines: string[] | undefined): string =>
  (lines ?? []).join('\n');
