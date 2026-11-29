// About me goes into the profile as fields, once per change: the forms and the agent then use those fields everywhere.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ScriptedModel } from '@src/llm';
import { profileStorage, profileValue } from '@src/store/profile';
import { aboutSyncStorage, applyAbout, parseAbout, syncAbout, textHash } from '../about-profile';

// chrome.storage.local in memory, so the reader reads back what it wrote.
const store: Record<string, unknown> = {};
beforeAll(() => {
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: {
        get: async (keys: string[]) => Object.fromEntries(keys.map(k => [k, store[k]])),
        set: async (items: Record<string, unknown>) => void Object.assign(store, items),
      },
    },
  };
});
afterAll(() => {
  delete (globalThis as { chrome?: unknown }).chrome;
});

const ABOUT = 'Меня зовут Олена Коваль, родилась 14.03.1994 в Харькове. Гражданство Украина. Телефон +421 905 123 456.';

describe('reading About me', () => {
  it('keeps known fields with a value, and makes the full name from its parts', () => {
    expect(parseAbout({ first_name: ' Олена ', last_name: 'Коваль', phone: '', password: 'x', unknown: 'y' })).toEqual([
      { key: 'first_name', label: 'First name', value: 'Олена' },
      { key: 'last_name', label: 'Last name', value: 'Коваль' },
      { key: 'full_name', label: 'Full name', value: 'Олена Коваль' },
    ]);
  });

  it('replaces what the last reading gave, and keeps the user’s other answers', () => {
    const profile = {
      email: { label: 'E-mail', value: 'olena@example.com', updatedAt: '' },
      phone: { label: 'Phone', value: 'old', updatedAt: '', source: 'about' as const },
      city: { label: 'City', value: 'Bratislava', updatedAt: '', source: 'about' as const },
    };
    const next = applyAbout(profile, ['phone', 'city'], [{ key: 'phone', label: 'Phone', value: '+421 905' }], 't');
    expect(next).toEqual({
      email: { label: 'E-mail', value: 'olena@example.com', updatedAt: '' },
      phone: { label: 'Phone', value: '+421 905', updatedAt: 't', source: 'about' },
    });
  });

  it('reads once per change, and the forms find the fields', async () => {
    await profileStorage.set({ about_me: { label: 'About me', value: ABOUT, updatedAt: '' } });
    await aboutSyncStorage.set({ hash: '', keys: [] });
    const model = new ScriptedModel([
      {
        toolCalls: [
          {
            name: 'report_profile',
            id: 'r',
            input: {
              first_name: 'Олена',
              last_name: 'Коваль',
              date_of_birth: '14.03.1994',
              nationality: 'Ukraine',
              phone: '+421 905 123 456',
            },
          },
        ],
      },
    ]);
    let calls = 0;
    const chat = async () => {
      calls++;
      return model.chat();
    };
    const sync = await syncAbout(chat);
    expect(sync.hash).toBe(textHash(ABOUT));
    expect(sync.keys).toEqual(['first_name', 'last_name', 'date_of_birth', 'nationality', 'phone', 'full_name']);
    const profile = await profileStorage.get();
    expect(profileValue(profile, 'priezvisko')).toBe('Коваль');
    expect(profileValue(profile, 'datum_narodenia')).toBe('14.03.1994');
    expect(profile.first_name.source).toBe('about');
    // The same text is not read again.
    await syncAbout(chat);
    expect(calls).toBe(1);
  });
});
