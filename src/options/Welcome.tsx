// The first run: the welcome page, opened when the extension is installed. A paper plane flies across the top, then
// three questions, one at a time: the user's native country, the country they are in now, and anything about
// themselves, written as in a chat. The answers go to the local profile (Settings → Data shows them) and to the agent's
// prompt, so it knows whose offices and services to use. Open the chat opens the side panel on this tab.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import { profileStorage, saveToProfile } from '@src/store/profile';
import type { Profile } from '@src/store/profile';
import { useStorage } from '@src/ui/hooks';
import { currentLanguage, setLanguage, t, useLanguage } from '@src/ui/i18n';
import type { MessageKey } from '@src/ui/i18n';
import { applyTheme } from '@src/ui/theme';
import { LogoMark } from '@src/ui/icons';
import { COUNTRY_CODES, countryCode } from '@src/store/countries';
import { aboutSyncStorage, textHash } from '@src/store/about-sync';
import type { AboutSync } from '@src/store/about-sync';
import { Flag } from '@src/ui/flag';

const PANEL_PATH = 'sidepanel.html';
const EMPTY: Profile = {};

/** The three answers, under the profile keys the agent's forms use. */
export const WELCOME_KEYS = {
  native: 'native_country',
  current: 'current_country',
  about: 'about_me',
} as const;

type Question = {
  key: (typeof WELCOME_KEYS)[keyof typeof WELCOME_KEYS];
  label: MessageKey;
  hint: MessageKey;
  kind: 'country' | 'about';
};

const QUESTIONS: Question[] = [
  { key: WELCOME_KEYS.native, label: 'welcome.q.native', hint: 'welcome.q.nativeHint', kind: 'country' },
  { key: WELCOME_KEYS.current, label: 'welcome.q.current', hint: 'welcome.q.currentHint', kind: 'country' },
  { key: WELCOME_KEYS.about, label: 'welcome.q.about', hint: 'welcome.q.aboutHint', kind: 'about' },
];

/** The profile's labels for the three answers, in English: Settings shows them, the agent reads them. */
const PROFILE_LABELS: Record<Question['key'], string> = {
  native_country: 'Native country',
  current_country: 'Country I am in now',
  about_me: 'About me',
};

const btn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-medium leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent disabled:opacity-40';
const primary = `${btn} border border-nb-primary-border bg-nb-primary text-nb-on-primary shadow-soft hover:bg-nb-primary-hover`;
const secondary = `${btn} border border-nb-border bg-nb-bg text-nb-fg hover:bg-nb-surface`;
const field =
  'w-full rounded-lg border border-nb-border bg-nb-bg px-3.5 py-3 text-[15px] text-nb-fg placeholder:text-nb-muted focus:border-nb-accent focus:outline-none focus:ring-1 focus:ring-nb-accent';

export function Welcome() {
  useLanguage();
  const settings = useStorage(settingsStorage, DEFAULT_SETTINGS);
  const profile = useStorage(profileStorage, EMPTY);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const tabId = useRef<number | undefined>();
  useEffect(() => void setLanguage(settings.uiLanguage), [settings.uiLanguage]);
  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    void chrome.tabs.getCurrent().then(tab => (tabId.current = tab?.id));
  }, []);
  // Earlier answers are offered again. Nothing is guessed: a migrant's browser language names where they come from,
  // not where they are.
  useEffect(() => {
    setAnswers(prev => {
      const next = { ...prev };
      for (const q of QUESTIONS) if (next[q.key] === undefined && profile[q.key]) next[q.key] = profile[q.key].value;
      return next;
    });
  }, [profile]);

  const question = QUESTIONS[step];
  const value = answers[question.key] ?? '';
  const last = step === QUESTIONS.length - 1;

  /** The answers were confirmed and saved: the last step then offers Open the chat. */
  const [saved, setSaved] = useState(false);
  /** Open the chat was pressed: if the panel did not open, the page says how to open it. */
  const [opened, setOpened] = useState(false);
  const answer = (key: string, v: string) => {
    setAnswers(a => ({ ...a, [key]: v }));
    // A changed answer is confirmed again.
    setSaved(false);
  };

  /** Confirm: saves what was answered and marks the welcome done. */
  const confirm = () => {
    void Promise.all([
      saveToProfile(QUESTIONS.map(q => ({ key: q.key, label: PROFILE_LABELS[q.key], value: answers[q.key] ?? '' }))),
      settingsStorage.set(s => ({ ...s, onboarded: true })),
    ]).then(
      () => setSaved(true),
      error => console.error('[welcome] answers not saved', error),
    );
  };

  /** Open the chat on this tab. Inside the click: sidePanel.open needs the user's gesture, so nothing is awaited first. */
  const openChat = () => {
    setOpened(true);
    const id = tabId.current;
    if (id === undefined) return;
    try {
      void chrome.sidePanel.setOptions({ tabId: id, path: PANEL_PATH, enabled: true }).catch(() => undefined);
      void chrome.sidePanel.open({ tabId: id }).catch(() => undefined);
    } catch {
      // Chrome refused at once: the page says how to open the panel.
    }
  };

  return (
    <div className="min-h-full bg-nb-canvas">
      <div className="mx-auto flex min-h-full max-w-xl flex-col items-center gap-8 px-6 pb-12 pt-6 sm:pt-10">
        <PenScene />
        <header className="mp-rise flex flex-col items-center gap-3 text-center">
          <div className="flex items-center gap-2.5">
            <LogoMark size={34} />
            <h1 className="text-[32px] font-semibold leading-none tracking-tight text-nb-fg">Byrokrat</h1>
          </div>
          <p className="max-w-md text-[15px] leading-relaxed text-nb-muted">{t('welcome.tagline')}</p>
        </header>

        {/* Above what follows it: its animation makes it a layer of its own, and the country list drops out of it. */}
        <main
          className="mp-rise relative z-10 w-full rounded-2xl border border-nb-border bg-nb-bg p-6 shadow-soft"
          style={{ animationDelay: '0.25s' }}>
          {saved ? (
            // Confirmed: the questions are done, and the card holds only Open the chat.
            <div className="mp-rise flex flex-col items-center gap-4 py-4 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-nb-positive text-white ring-4 ring-nb-positive-faint">
                <Tick size={24} />
              </span>
              <p role="status" className="text-sm text-nb-muted">
                {t(opened ? 'welcome.openHint' : 'welcome.saved')}
              </p>
              <AboutRead profile={profile} />
              <button type="button" className={primary} onClick={openChat}>
                {t('welcome.finish')}
                <Arrow />
              </button>
            </div>
          ) : (
            <>
              <Progress step={step} />
              <div key={step} className="mp-rise mt-5 flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-nb-positive text-sm font-semibold text-white ring-4 ring-nb-positive-faint">
                    {step + 1}
                  </span>
                  <div className="flex flex-col gap-1">
                    <h2 className="text-xl font-semibold leading-tight tracking-tight text-nb-fg">
                      {t(question.label)}
                    </h2>
                    <p className="text-sm leading-relaxed text-nb-muted">{t(question.hint)}</p>
                  </div>
                </div>
                {question.kind === 'country' ? (
                  <CountryInput
                    id={question.key}
                    value={value}
                    onChange={v => answer(question.key, v)}
                    onEnter={() => setStep(step + 1)}
                  />
                ) : (
                  <AboutInput value={value} onChange={v => answer(question.key, v)} onSend={confirm} />
                )}
              </div>
              <div className="mt-6 flex items-center justify-between gap-3">
                {step > 0 ? (
                  <button type="button" className={secondary} onClick={() => setStep(step - 1)}>
                    {t('welcome.back')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-sm text-nb-muted hover:text-nb-fg hover:underline"
                    onClick={() => {
                      confirm();
                      openChat();
                    }}>
                    {t('welcome.skip')}
                  </button>
                )}
                {last ? (
                  <button type="button" className={primary} onClick={confirm}>
                    {t('welcome.confirm')}
                    <Tick />
                  </button>
                ) : (
                  <button type="button" className={primary} onClick={() => setStep(step + 1)}>
                    {t('welcome.next')}
                    <Arrow />
                  </button>
                )}
              </div>
            </>
          )}
        </main>
        <p
          className="mp-rise max-w-md text-center text-xs leading-relaxed text-nb-muted"
          style={{ animationDelay: '0.4s' }}>
          🔒 {t('welcome.privacy')}
        </p>
      </div>
    </div>
  );
}

const NO_SYNC: AboutSync = { hash: '', keys: [] };

/**
 * What the extension read from About me into the profile: while it reads, a spinner; then the fields, which forms and
 * the agent use from now on. Nothing when About me is empty.
 */
function AboutRead({ profile }: { profile: Profile }) {
  const sync = useStorage(aboutSyncStorage, NO_SYNC);
  const text = profile.about_me?.value?.trim() ?? '';
  if (!text) return null;
  const read = sync.hash === textHash(text);
  if (!read && !sync.error)
    return (
      <p className="flex items-center gap-2 text-sm text-nb-muted">
        <span className="size-3.5 animate-spin rounded-full border-2 border-nb-border border-t-nb-positive" />
        {t('welcome.reading')}
      </p>
    );
  if (!read) return <p className="max-w-sm text-xs text-nb-warning-text">{t('welcome.readLater')}</p>;
  const fields = sync.keys.filter(k => profile[k]);
  if (!fields.length) return null;
  return (
    <div className="w-full max-w-sm rounded-xl border border-nb-border bg-nb-surface p-3 text-left">
      <p className="mb-2 text-xs font-semibold text-nb-fg">{t('welcome.readTitle')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {fields.map(k => (
          <div key={k} className="contents">
            <dt className="text-nb-muted">{profile[k].label}</dt>
            <dd className="break-words text-nb-fg">{profile[k].value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** "Question 1 of 3" with a bar per question: green when answered or passed. */
function Progress({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex flex-1 gap-1.5" aria-hidden>
        {QUESTIONS.map((q, i) => (
          <span
            key={q.key}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= step ? 'bg-nb-positive' : 'bg-nb-surface'}`}
          />
        ))}
      </div>
      <span className="shrink-0 text-xs font-medium tabular-nums text-nb-muted">
        {t('welcome.progress', { n: step + 1, total: QUESTIONS.length })}
      </span>
    </div>
  );
}

/** A country, typed or picked from a list of every country, with its flag, in the interface's language. */
function CountryInput({
  id,
  value,
  onChange,
  onEnter,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onEnter: () => void;
}) {
  const language = currentLanguage();
  const countries = useMemo(() => {
    const display = new Intl.DisplayNames([language.replace('_', '-')], { type: 'region' });
    return COUNTRY_CODES.map(code => ({ code, name: display.of(code) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name, language),
    );
  }, [language]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  // Names that start with what was typed come first, then those that contain it.
  const query = value.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!query) return countries;
    const starts = countries.filter(c => c.name.toLowerCase().startsWith(query));
    const contains = countries.filter(c => !starts.includes(c) && c.name.toLowerCase().includes(query));
    return [...starts, ...contains];
  }, [countries, query]);
  const chosen = countryCode(value);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };
  const listId = `${id}-list`;
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3.5 top-1/2 flex -translate-y-1/2">
        <Flag code={chosen} width={22} />
      </span>
      <input
        // A new question gets the focus, so the user can type at once.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        id={id}
        role="combobox"
        aria-expanded={open && shown.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-${shown[active].code}` : undefined}
        aria-label={t(id === WELCOME_KEYS.native ? 'welcome.q.native' : 'welcome.q.current')}
        autoComplete="off"
        className={`${field} pl-12`}
        placeholder={t('welcome.countryPlaceholder')}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={e => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive(a => Math.min(Math.max(a + step, 0), Math.max(shown.length - 1, 0)));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            // Enter picks the highlighted country; with the list closed, or the country already picked, it goes on.
            if (open && shown[active] && shown[active].name !== value) pick(shown[active].name);
            else onEnter();
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && shown.length ? (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={t('welcome.countryPlaceholder')}
          className="absolute inset-x-0 top-full z-10 mt-1.5 max-h-64 overflow-y-auto rounded-lg border border-nb-border bg-nb-bg p-1 shadow-pop">
          {shown.map((c, i) => (
            // The list follows the field's keys (the field has the focus), so its options take no focus of their own.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <li
              key={c.code}
              id={`${id}-${c.code}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[14px] ${i === active ? 'bg-nb-surface text-nb-fg' : 'text-nb-fg'}`}
              // Picked on mouse down, before the field's blur closes the list.
              onMouseDown={e => {
                e.preventDefault();
                pick(c.name);
              }}
              onMouseEnter={() => setActive(i)}>
              <Flag code={c.code} width={22} />
              <span className="truncate">{c.name}</span>
              {c.name === value ? <span className="ml-auto text-nb-positive">✓</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * "About me": free text, which may stay empty. Enter is a new line; Ctrl+Enter (Cmd+Enter) confirms, as the button under
 * the card does.
 */
function AboutInput({ value, onChange, onSend }: { value: string; onChange: (v: string) => void; onSend: () => void }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-nb-border bg-nb-bg p-2 shadow-soft focus-within:border-nb-accent focus-within:ring-1 focus-within:ring-nb-accent">
      <textarea
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        aria-label={t('welcome.q.about')}
        rows={5}
        className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-nb-fg placeholder:text-nb-muted focus:outline-none"
        placeholder={t('welcome.aboutPlaceholder')}
        value={value}
        maxLength={2000}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      <div className="flex items-center justify-between px-2 pb-0.5 text-[11px] text-nb-muted">
        <span>{t('welcome.optional')}</span>
        <span className="tabular-nums">{value.length} / 2000</span>
      </div>
    </div>
  );
}

function Tick({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth={2.2}>
      <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M5 12h14M13 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The writing: one loop of the scene, in seconds; every part keeps time with it (SMIL, one clock). */
const LOOP = 6;

/** The lines the pen writes on the sheet: where each starts and ends, and when (as parts of the loop). */
const LINES = [
  { x0: 205, x1: 395, y: 78, from: 0.05, to: 0.27 },
  { x0: 205, x1: 380, y: 106, from: 0.31, to: 0.52 },
  { x0: 205, x1: 330, y: 134, from: 0.56, to: 0.7 },
];

/**
 * A line of handwriting: loops and waves of steady height, with a gap between words, so the ink advances evenly from
 * left to right and the pen's tip can follow it in a straight line.
 */
function scribble(x0: number, x1: number, y: number, seed: number): string {
  let d = `M ${x0} ${y}`;
  let x = x0;
  let i = seed;
  while (x < x1 - 8) {
    i++;
    // Every few letters, a word ends: the pen moves on without ink.
    if (i % 6 === 0) {
      x += 9;
      d += ` M ${x} ${y}`;
      continue;
    }
    const h = 5 + ((i * 7) % 5);
    const w = 7 + ((i * 3) % 4);
    d += ` c ${w * 0.3} ${-h} ${w * 0.7} ${-h} ${w * 0.5} 0 s ${w * 0.2} ${h * 0.6} ${w * 0.5} 0`;
    x += w;
  }
  return d;
}

/** The pen's tip over the loop: resting, then along each line as it is written, then to the stamp, then back. */
function penPath(): { values: string; keyTimes: string } {
  const points: Array<[number, number, number]> = [[0, 420, 40]];
  for (const l of LINES) points.push([l.from, l.x0, l.y], [l.to, l.x1, l.y]);
  points.push([0.76, 400, 165], [0.92, 420, 40], [1, 420, 40]);
  return {
    values: points.map(([, x, y]) => `${x} ${y}`).join(';'),
    keyTimes: points.map(([t]) => t.toFixed(3)).join(';'),
  };
}

/** The welcome's scene: a pen writing a form on a sheet of paper, which gets a green stamp when it is done. */
function PenScene(): ReactNode {
  const reduced = useMemo(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const pen = penPath();
  const ink = 'rgb(var(--nb-link))';
  return (
    <div className="w-full" aria-hidden>
      <svg viewBox="0 0 600 220" className="h-auto w-full overflow-visible">
        <g transform="rotate(-3 300 110)">
          {/* The sheet, its shadow and its ruled lines. */}
          <rect x={176} y={22} width={256} height={186} rx={8} fill="rgb(var(--nb-border))" opacity={0.5} />
          <rect
            x={170}
            y={16}
            width={256}
            height={186}
            rx={8}
            fill="rgb(var(--nb-bg))"
            stroke="rgb(var(--nb-border))"
            strokeWidth={2}
          />
          <path d="M 196 46 h 120" stroke="rgb(var(--nb-fg))" strokeWidth={4} strokeLinecap="round" opacity={0.8} />
          {[78, 106, 134].map(y => (
            <path key={y} d={`M 196 ${y + 4} h 210`} stroke="rgb(var(--nb-border))" strokeWidth={1.5} />
          ))}
          <path d="M 196 180 h 90" stroke="rgb(var(--nb-border))" strokeWidth={1.5} strokeDasharray="4 4" />
          {/* The handwriting: each line appears behind the pen, then the sheet starts again. */}
          {LINES.map((l, i) => (
            <path
              key={i}
              d={scribble(l.x0, l.x1, l.y, i * 3)}
              fill="none"
              stroke={ink}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={reduced ? 0 : 1}>
              {reduced ? null : (
                <animate
                  attributeName="stroke-dashoffset"
                  dur={`${LOOP}s`}
                  repeatCount="indefinite"
                  values="1;1;0;0;1"
                  keyTimes={`0;${l.from};${l.to};0.96;1`}
                />
              )}
            </path>
          ))}
          {/* The stamp: a green tick that lands when the form is written. */}
          <g transform="translate(372 166)">
            <g opacity={reduced ? 1 : 0}>
              {reduced ? null : (
                <>
                  <animate
                    attributeName="opacity"
                    dur={`${LOOP}s`}
                    repeatCount="indefinite"
                    values="0;0;1;1;0"
                    keyTimes="0;0.76;0.8;0.94;1"
                  />
                  <animateTransform
                    attributeName="transform"
                    type="scale"
                    dur={`${LOOP}s`}
                    repeatCount="indefinite"
                    values="1.6;1.6;1;1;1"
                    keyTimes="0;0.76;0.8;0.94;1"
                  />
                </>
              )}
              <circle r={21} fill="rgb(var(--nb-positive))" stroke="rgb(var(--nb-fg))" strokeWidth={2.5} />
              <path
                d="M -9 1 L -3 7 L 10 -7"
                fill="none"
                stroke="white"
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </g>
          {/* The pen: a fountain pen whose nib is at the group's origin, moved with the writing. */}
          <g transform={reduced ? 'translate(330 134)' : undefined}>
            {reduced ? null : (
              <animateTransform
                attributeName="transform"
                type="translate"
                dur={`${LOOP}s`}
                repeatCount="indefinite"
                values={pen.values}
                keyTimes={pen.keyTimes}
              />
            )}
            <g transform="rotate(38)">
              <path
                d="M 0 0 L -7 -16 L 7 -16 Z"
                fill="rgb(var(--nb-surface))"
                stroke="rgb(var(--nb-fg))"
                strokeWidth={2}
                strokeLinejoin="round"
              />
              <path d="M 0 -3 V -12" stroke="rgb(var(--nb-fg))" strokeWidth={1.5} strokeLinecap="round" />
              <rect x={-9} y={-30} width={18} height={14} rx={3} fill="rgb(var(--nb-muted))" />
              <rect x={-8} y={-38} width={16} height={8} fill="rgb(var(--nb-positive))" />
              <rect x={-8} y={-96} width={16} height={58} rx={6} fill="rgb(var(--nb-fg))" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}
