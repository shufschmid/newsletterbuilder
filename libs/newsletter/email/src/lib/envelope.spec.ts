import {
  nextSubject,
  senderName,
  subjectFormat,
  subjectStart,
} from './envelope';

describe('subject numbering', () => {
  it('counts on from the highest number used so far', () => {
    const start = subjectStart('Basel Briefing #1746: Busy Sunday 🛍️');

    expect(start).toEqual({
      prefix: 'Basel Briefing #',
      number: 1746,
      separator: ': ',
    });
    expect(
      nextSubject(start!, [
        'Basel Briefing #1746: Busy Sunday 🛍️',
        'Basel Briefing #1745: Etwas',
        'FCB-Briefing #99: Anderes Format',
        undefined,
      ])
    ).toBe('Basel Briefing #1747: ');
  });

  it('starts with the number of the template and keeps no day in a format', () => {
    expect(nextSubject(subjectStart('Briefing #12:')!, [])).toBe(
      'Briefing #12: '
    );
    expect(subjectFormat('Briefing #12: Heute')).toBe('Briefing #12: ');
    expect(subjectFormat('Frohe Festtage')).toBeUndefined();
  });
});

describe('senderName', () => {
  it('puts the author’s first name into the sender', () => {
    expect(senderName('{Vorname} von Bajour.ch', 'David Rutschmann')).toEqual({
      name: 'David von Bajour.ch',
      missingAuthor: false,
    });
    expect(senderName('{Vorname} von Bajour.ch', '').missingAuthor).toBe(true);
    expect(senderName('Bajour', '')).toEqual({
      name: 'Bajour',
      missingAuthor: false,
    });
  });
});
