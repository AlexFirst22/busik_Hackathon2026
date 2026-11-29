// What the user already gave comes back in the agent's forms: saved answers under another key or split from a full
// name, and values the agent knows from About me, offered for the user to check. Passwords never come from either.
import { describe, expect, it } from 'vitest';
import { profileValue } from '../profile';
import type { Profile } from '../profile';
import { checkForm } from '@src/agent/migrant';

const saved = (values: Record<string, string>): Profile =>
  Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { label: k, value, updatedAt: '' }]));

describe('saved answers under the form’s keys', () => {
  it('finds the same data under another key', () => {
    const profile = saved({ surname: 'Koval', citizenship: 'Ukraine', phone_number: '+421 905 123 456' });
    expect(profileValue(profile, 'last_name')).toBe('Koval');
    expect(profileValue(profile, 'priezvisko')).toBe('Koval');
    expect(profileValue(profile, 'nationality')).toBe('Ukraine');
    expect(profileValue(profile, 'phone')).toBe('+421 905 123 456');
    expect(profileValue(profile, 'email')).toBeUndefined();
  });

  it('makes a name from its parts, and the parts from a name', () => {
    expect(profileValue(saved({ first_name: 'Olena', last_name: 'Koval' }), 'full_name')).toBe('Olena Koval');
    const full = saved({ full_name: 'Olena Maria Koval' });
    expect(profileValue(full, 'first_name')).toBe('Olena Maria');
    expect(profileValue(full, 'meno')).toBe('Olena Maria');
    expect(profileValue(full, 'last_name')).toBe('Koval');
    expect(profileValue(saved({ full_name: 'Olena' }), 'last_name')).toBeUndefined();
  });

  it('prefers the key itself', () => {
    expect(profileValue(saved({ last_name: 'Koval', surname: 'Kovalenko' }), 'surname')).toBe('Kovalenko');
  });
});

describe('values the agent knows from About me', () => {
  it('are kept on the field, and never on a password or a code', () => {
    const check = checkForm({
      step: 1,
      title: 'Údaje žiadateľa',
      fields: [
        { key: 'first_name', label: 'Meno', value: 'Olena' },
        { key: 'password', label: 'Heslo', type: 'password', value: 'hunter2' },
        { key: 'sms_code', label: 'Kód', type: 'code', value: '1234' },
      ],
    });
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.form.fields.map(f => [f.key, f.known])).toEqual([
      ['first_name', 'Olena'],
      ['password', undefined],
      ['sms_code', undefined],
    ]);
  });
});
