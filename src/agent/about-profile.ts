// About me into the profile: the free text the user wrote on the welcome page is read once by the model into the
// profile's own fields (first_name, last_name, date_of_birth…). From then on those fields are the user's data
// everywhere: the forms the agent asks offer them, Settings → Data lists them, the prompt names their keys. The text is
// read again only when it changes; fields it gave before and no longer gives are removed.
import { streamTurn } from '@src/llm';
import type { ChatModel } from '@src/llm';
import { aboutSyncStorage, textHash } from '@src/store/about-sync';
import type { AboutSync } from '@src/store/about-sync';
import { profileStorage } from '@src/store/profile';
import type { Profile } from '@src/store/profile';

/** The fields About me is read into, with the labels Settings shows. */
export const ABOUT_FIELDS: Record<string, string> = {
  first_name: 'First name',
  last_name: 'Last name',
  full_name: 'Full name',
  date_of_birth: 'Date of birth',
  place_of_birth: 'Place of birth',
  sex: 'Sex',
  nationality: 'Nationality',
  marital_status: 'Marital status',
  phone: 'Phone',
  email: 'E-mail',
  address: 'Address',
  city: 'City',
  postal_code: 'Postal code',
  passport_number: 'Passport number',
  occupation: 'Occupation',
  education: 'Education',
  languages: 'Languages',
  residence_status: 'Residence status',
  residence_valid_until: 'Residence valid until',
  employer: 'Employer',
};

export { aboutSyncStorage, textHash };
export type { AboutSync };

const REPORT_TOOL = {
  report_profile: {
    description: 'Report the facts the user stated about themselves.',
    parameters: {
      type: 'object',
      properties: Object.fromEntries(Object.keys(ABOUT_FIELDS).map(key => [key, { type: 'string' }])),
      additionalProperties: false,
    },
  },
};

const SYSTEM = `You turn what a user wrote about themselves into profile fields with the tool report_profile.
- Only facts the user stated. Leave out a field the text does not state; never guess.
- Keep names exactly as written, in the user's spelling; split a name into first_name and last_name and also give full_name.
- Dates as the user wrote them. Countries and languages in English.
- Never report passwords, card numbers or personal identification numbers.`;

/** Reads the text into fields with one tool call; only fields with a value. */
export async function readAbout(
  text: string,
  chat: ChatModel,
  signal?: AbortSignal,
): Promise<Array<{ key: string; label: string; value: string }>> {
  const result = await streamTurn({
    chat,
    system: SYSTEM,
    messages: [{ role: 'user', content: `What I wrote about myself:\n<about-me>\n${text}\n</about-me>` }],
    tools: REPORT_TOOL,
    toolChoice: 'required',
    retry: { attempts: 2, baseMs: 500, maxMs: 2000 },
    signal,
  });
  if (result.error) throw new Error(result.error.message);
  const call = result.toolCalls.find(c => c.toolName === 'report_profile' && !c.invalid);
  if (!call) throw new Error('The model did not read About me.');
  return parseAbout(call.input);
}

/** The tool's answer as fields: known keys only, non-empty values, a full name from its parts when missing. */
export function parseAbout(raw: unknown): Array<{ key: string; label: string; value: string }> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const value = (k: string) => (typeof r[k] === 'string' ? (r[k] as string).trim().slice(0, 300) : '');
  const values: Record<string, string> = {};
  for (const key of Object.keys(ABOUT_FIELDS)) if (value(key)) values[key] = value(key);
  if (!values.full_name && values.first_name && values.last_name)
    values.full_name = `${values.first_name} ${values.last_name}`;
  return Object.entries(values).map(([key, v]) => ({ key, label: ABOUT_FIELDS[key], value: v }));
}

/**
 * The profile after a new reading: the fields the last reading gave and this one does not are removed, this one's are
 * written (About me is the newest thing the user said about them). Other saved answers stay.
 */
export function applyAbout(
  profile: Profile,
  previousKeys: string[],
  fields: Array<{ key: string; label: string; value: string }>,
  at: string,
): Profile {
  const next = { ...profile };
  const now = new Set(fields.map(f => f.key));
  for (const key of previousKeys) if (!now.has(key)) delete next[key];
  for (const f of fields) next[f.key] = { label: f.label, value: f.value, updatedAt: at, source: 'about' };
  return next;
}

let running: Promise<AboutSync> | null = null;

/**
 * Reads About me into the profile when it changed since it was last read; does nothing otherwise. One reading at a time.
 * Empty About me removes the fields it gave.
 */
export function syncAbout(chat: () => Promise<ChatModel>, signal?: AbortSignal): Promise<AboutSync> {
  running ??= (async () => {
    try {
      const [profile, last] = await Promise.all([profileStorage.get(), aboutSyncStorage.get()]);
      const text = profile.about_me?.value?.trim() ?? '';
      const hash = text ? textHash(text) : '';
      if (hash === last.hash && !last.error) return last;
      const at = new Date().toISOString();
      try {
        const fields = text ? await readAbout(text, await chat(), signal) : [];
        await profileStorage.set(p => applyAbout(p, last.keys, fields, at));
        const sync = { hash, keys: fields.map(f => f.key), at };
        await aboutSyncStorage.set(sync);
        return sync;
      } catch (error) {
        const failed = { ...last, error: error instanceof Error ? error.message : String(error) };
        await aboutSyncStorage.set(failed);
        return failed;
      }
    } finally {
      running = null;
    }
  })();
  return running;
}
