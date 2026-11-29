// The wallet keeps what the user checked, cleanly; the radar puts its dates and the agent's in one list, nearest first,
// and every item can go to a calendar.
import { describe, expect, it } from 'vitest';
import { cleanDoc, fieldKey, isoDate, walletLines } from '../wallet';
import type { WalletDoc } from '../wallet';
import { addEvent, daysUntil, eventsStorage, radarItems, toIcs, urgencyOf } from '../radar';
import { parseReport } from '@src/side-panel/digitize';
import { agentSystemPrompt } from '@src/agent/prompt';
import { allTools, kindOf } from '@src/agent/tools';

const doc = (over: Partial<WalletDoc> = {}): WalletDoc => ({
  id: 'd1',
  kind: 'certificate',
  title: 'Zváračský preukaz EN ISO 9606-1',
  fields: [
    { key: 'full_name', label: 'Name', value: 'Olena Koval' },
    { key: 'qualification', label: 'Qualification', value: '135 P BW 1.2' },
  ],
  expires: '2026-12-20',
  addedAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...over,
});

const TODAY = new Date(2026, 10, 29);

describe('the wallet', () => {
  it('reads dates as documents write them', () => {
    expect(isoDate('15.05.2027')).toBe('2027-05-15');
    expect(isoDate('1/2/2028')).toBe('2028-02-01');
    expect(isoDate('2027-05-15')).toBe('2027-05-15');
    expect(isoDate('May 2027')).toBeUndefined();
  });

  it('keeps clean keys, drops empty values and secrets, and never repeats a key', () => {
    expect(fieldKey('Dátum narodenia')).toBe('datum_narodenia');
    const clean = cleanDoc({
      kind: 'nonsense' as never,
      title: '  ',
      expires: '20.12.2026',
      fields: [
        { key: 'Full name', label: 'Name', value: ' Olena Koval ' },
        { key: 'full_name', label: 'Name again', value: 'Olena' },
        { key: 'note', label: 'Note', value: '   ' },
        { key: 'card_number', label: 'Card number', value: '4111 1111 1111 1111' },
      ],
    });
    expect(clean.kind).toBe('other');
    expect(clean.title).toBe('Document');
    expect(clean.expires).toBe('2026-12-20');
    expect(clean.fields).toEqual([
      { key: 'full_name', label: 'Name', value: 'Olena Koval' },
      { key: 'full_name_2', label: 'Name again', value: 'Olena' },
    ]);
  });

  it('gives the agent titles, dates and keys, never values', () => {
    const [line] = walletLines([doc()]);
    expect(line).toBe(
      '- «Zváračský preukaz EN ISO 9606-1» (certificate, valid until 2026-12-20): full_name, qualification',
    );
    expect(line).not.toContain('Olena');
    const prompt = agentSystemPrompt({ wallet: walletLines([doc()]) });
    expect(prompt).toContain("## The user's documents");
    expect(prompt).not.toContain('Olena');
  });

  it('takes the reader’s answer apart safely', () => {
    expect(
      parseReport({
        kind: 'diploma',
        title: 'Diplom',
        expires: '31.12.2030',
        fields: [
          { key: 'institution', label: 'Institution', value: 'KhNU' },
          { key: 'x', value: '' },
        ],
      }),
    ).toEqual({
      kind: 'diploma',
      title: 'Diplom',
      expires: '2030-12-31',
      fields: [{ key: 'institution', label: 'Institution', value: 'KhNU' }],
    });
    expect(parseReport(null)).toEqual({ kind: 'other', title: 'Document', fields: [] });
  });
});

describe('the deadline radar', () => {
  it('counts days and tells overdue, soon and later', () => {
    expect(daysUntil('2026-11-29', TODAY)).toBe(0);
    expect(daysUntil('2026-12-20', TODAY)).toBe(21);
    expect(urgencyOf('2026-11-28', TODAY)).toBe('overdue');
    expect(urgencyOf('2026-12-29', TODAY)).toBe('soon');
    expect(urgencyOf('2027-01-15', TODAY)).toBe('later');
  });

  it('puts the wallet’s expiries and the stored events in one list, nearest first, each with its task', () => {
    const items = radarItems(
      [doc(), doc({ id: 'd2', title: 'Diploma', expires: undefined })],
      [
        {
          id: 'e1',
          title: 'Foreign police appointment',
          date: '2026-12-03',
          time: '09:00',
          source: 'agent',
          createdAt: '',
        },
      ],
      TODAY,
      d => ({ title: `«${d.title}» expires`, prompt: `Renew ${d.title}` }),
    );
    expect(items.map(i => [i.title, i.days, i.urgency])).toEqual([
      ['Foreign police appointment', 4, 'soon'],
      ['«Zváračský preukaz EN ISO 9606-1» expires', 21, 'soon'],
    ]);
    expect(items[1]).toMatchObject({ source: 'wallet', docId: 'd1', prompt: 'Renew Zváračský preukaz EN ISO 9606-1' });
  });

  it('adds an event once per title and day, and refuses one with no date', async () => {
    await eventsStorage.set([]);
    expect(await addEvent({ title: 'Interview', date: 'soon', source: 'agent' })).toBeNull();
    await addEvent({ title: 'Interview', date: '03.12.2026', time: '9:30', source: 'agent' });
    await addEvent({ title: 'interview', date: '2026-12-03', place: 'Košice', source: 'agent' });
    // Tests have no chrome.storage: the last value written is the storage's snapshot.
    const events = eventsStorage.getSnapshot()!;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ date: '2026-12-03', place: 'Košice' });
  });

  it('writes an iCalendar file with a reminder the day before', () => {
    const timed = toIcs(
      { id: 'e1', title: 'Cudzinecká polícia, Bratislava', date: '2026-12-03', time: '09:00', place: 'Hrobákova 44' },
      new Date('2026-11-29T10:00:00Z'),
    );
    expect(timed).toContain('DTSTART:20261203T090000');
    expect(timed).toContain('DTEND:20261203T100000');
    expect(timed).toContain('SUMMARY:Cudzinecká polícia\\, Bratislava');
    expect(timed).toContain('TRIGGER:-P1D');
    const allDay = toIcs({ id: 'e2', title: 'Expires', date: '2026-12-31' });
    expect(allDay).toContain('DTSTART;VALUE=DATE:20261231');
    expect(allDay).toContain('DTEND;VALUE=DATE:20270101');
  });
});

describe('the agent’s add_event', () => {
  it('is offered, and is a state tool that needs no page', () => {
    expect(allTools().some(t => t.name === 'add_event')).toBe(true);
    expect(kindOf('add_event', {})).toBe('state');
  });
});
