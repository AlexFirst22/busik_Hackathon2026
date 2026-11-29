// Every date on the radar can be started with Do it now: one the agent added without a task gets one of its own.
import { describe, expect, it } from 'vitest';
import { eventTask } from '../Radar';

describe('the task of a date', () => {
  it('names the date, its time and place, and the country', () => {
    const task = eventTask(
      { title: 'Cudzinecká polícia: predĺženie pobytu', date: '2026-12-03', time: '09:00', place: 'OCP Košice' },
      'Slovakia',
    );
    expect(task).toContain('«Cudzinecká polícia: predĺženie pobytu» is on 2026-12-03 09:00, OCP Košice');
    expect(task).toContain('I live in Slovakia');
    expect(task).toContain('Ask me before you submit anything');
  });

  it('reads well without a time or a place', () => {
    expect(eventTask({ title: 'Renew the residence permit', date: '2027-01-15' })).toContain(
      '«Renew the residence permit» is on 2027-01-15. I live in Slovakia.',
    );
  });
});
