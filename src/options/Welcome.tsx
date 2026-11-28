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
import { COUNTRY_CODES } from './countries';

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

  /** Saves what was answered, marks the welcome done, and opens the chat on this tab. */
  const finish = () => {
    // The panel opens inside the click: sidePanel.open needs the user's gesture, so it comes before any await.
    const id = tabId.current;
    if (id !== undefined) {
      void chrome.sidePanel.setOptions({ tabId: id, path: PANEL_PATH, enabled: true });
      chrome.sidePanel.open({ tabId: id }).catch(() => undefined);
    }
    void saveToProfile(QUESTIONS.map(q => ({ key: q.key, label: PROFILE_LABELS[q.key], value: answers[q.key] ?? '' })));
    void settingsStorage.set(s => ({ ...s, onboarded: true }));
  };

  return (
    <div className="min-h-full bg-nb-canvas">
      <div className="mx-auto flex min-h-full max-w-xl flex-col items-center gap-8 px-6 pb-12 pt-6 sm:pt-10">
        <PlaneScene />
        <header className="mp-rise flex flex-col items-center gap-3 text-center">
          <div className="flex items-center gap-2.5">
            <LogoMark size={34} />
            <h1 className="text-[32px] font-semibold leading-none tracking-tight text-nb-fg">Migra Perun</h1>
          </div>
          <p className="max-w-md text-[15px] leading-relaxed text-nb-muted">{t('welcome.tagline')}</p>
        </header>

        <main
          className="mp-rise w-full rounded-2xl border border-nb-border bg-nb-bg p-6 shadow-soft"
          style={{ animationDelay: '0.25s' }}>
          <Progress step={step} />
          <div key={step} className="mp-rise mt-5 flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-nb-positive text-sm font-semibold text-white ring-4 ring-nb-positive-faint">
                {step + 1}
              </span>
              <div className="flex flex-col gap-1">
                <h2 className="text-xl font-semibold leading-tight tracking-tight text-nb-fg">{t(question.label)}</h2>
                <p className="text-sm leading-relaxed text-nb-muted">{t(question.hint)}</p>
              </div>
            </div>
            {question.kind === 'country' ? (
              <CountryInput
                id={question.key}
                value={value}
                onChange={v => setAnswers(a => ({ ...a, [question.key]: v }))}
                onEnter={() => setStep(step + 1)}
              />
            ) : (
              <AboutInput
                value={value}
                onChange={v => setAnswers(a => ({ ...a, [question.key]: v }))}
                onSend={finish}
              />
            )}
          </div>
          <div className="mt-6 flex items-center justify-between gap-3">
            {step > 0 ? (
              <button type="button" className={secondary} onClick={() => setStep(step - 1)}>
                {t('welcome.back')}
              </button>
            ) : (
              <button type="button" className="text-sm text-nb-muted hover:text-nb-fg hover:underline" onClick={finish}>
                {t('welcome.skip')}
              </button>
            )}
            {last ? (
              <button type="button" className={primary} onClick={finish}>
                {t('welcome.finish')}
                <Arrow />
              </button>
            ) : (
              <button type="button" className={primary} onClick={() => setStep(step + 1)}>
                {t('welcome.next')}
                <Arrow />
              </button>
            )}
          </div>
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

/** A country, typed or picked from the list of every country in the interface's language. */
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
  const names = useMemo(() => {
    const display = new Intl.DisplayNames([language.replace('_', '-')], { type: 'region' });
    return COUNTRY_CODES.map(code => display.of(code) ?? code).sort((a, b) => a.localeCompare(b, language));
  }, [language]);
  return (
    <div className="relative">
      <GlobeIcon />
      <input
        // A new question gets the focus, so the user can type at once.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        id={id}
        list={`${id}-list`}
        aria-label={t(id === WELCOME_KEYS.native ? 'welcome.q.native' : 'welcome.q.current')}
        className={`${field} pl-10`}
        placeholder={t('welcome.countryPlaceholder')}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') onEnter();
        }}
      />
      <datalist id={`${id}-list`}>
        {names.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}

/** "About me", as a chat composer: Enter sends, Shift+Enter is a new line. */
function AboutInput({ value, onChange, onSend }: { value: string; onChange: (v: string) => void; onSend: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-nb-border bg-nb-bg p-2 shadow-soft focus-within:border-nb-accent focus-within:ring-1 focus-within:ring-nb-accent">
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
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      <div className="flex items-center justify-between px-2 pb-0.5">
        <span className="text-[11px] tabular-nums text-nb-muted">{value.length} / 2000</span>
        <button
          type="button"
          aria-label={t('welcome.finish')}
          title={t('welcome.finish')}
          className="flex size-8 items-center justify-center rounded-full border border-nb-primary-border bg-nb-primary text-nb-on-primary transition-colors hover:bg-nb-primary-hover"
          onClick={onSend}>
          <Arrow up />
        </button>
      </div>
    </div>
  );
}

function Arrow({ up = false }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden fill="none" stroke="currentColor" strokeWidth={2}>
      <path d={up ? 'M12 19V5M5 12l7-7 7 7' : 'M5 12h14M13 5l7 7-7 7'} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-nb-muted">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

/** The flight: the route as moving dashes, from a gray start to a green destination, with clouds drifting past. */
const ROUTE = 'M 40 170 C 150 40, 270 200, 380 110 S 520 50, 560 70';

function PlaneScene(): ReactNode {
  const reduced = useMemo(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  return (
    <div className="w-full" aria-hidden>
      <svg viewBox="0 0 600 220" className="h-auto w-full overflow-visible">
        <Cloud x={70} y={40} scale={1} className="mp-cloud" />
        <Cloud x={430} y={150} scale={0.8} className="mp-cloud mp-cloud-slow" />
        <Cloud x={260} y={20} scale={0.6} className="mp-cloud mp-cloud-slow" />
        {/* The route. */}
        <path d={ROUTE} fill="none" stroke="rgb(var(--nb-border))" strokeWidth={2.5} strokeLinecap="round" />
        <path
          d={ROUTE}
          fill="none"
          stroke="rgb(var(--nb-sky))"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeDasharray="2 12"
          className="mp-route"
        />
        {/* Where the user comes from, and where they are going. */}
        <circle cx={40} cy={170} r={6} fill="rgb(var(--nb-bg))" stroke="rgb(var(--nb-muted))" strokeWidth={2.5} />
        <circle cx={560} cy={70} r={16} fill="rgb(var(--nb-positive) / 0.15)" className="mp-pulse" />
        <circle cx={560} cy={70} r={7} fill="rgb(var(--nb-positive))" />
        {/* The plane, nose along the route. */}
        <g>
          <g transform="translate(-22 -15)">
            <path
              d="M2 14 L44 2 L28 30 L21 19 Z"
              fill="rgb(var(--nb-bg))"
              stroke="rgb(var(--nb-fg))"
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <path
              d="M44 2 L21 19 L19 29 L28 30"
              fill="rgb(var(--nb-surface))"
              stroke="rgb(var(--nb-fg))"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          </g>
          {reduced ? null : (
            <animateMotion
              dur="7s"
              repeatCount="indefinite"
              rotate="auto"
              path={ROUTE}
              keyPoints="0;1"
              keyTimes="0;1"
              calcMode="spline"
              keySplines="0.45 0 0.55 1"
            />
          )}
          {reduced ? (
            <animateMotion dur="0.01s" fill="freeze" rotate="auto" path={ROUTE} keyPoints="0.62;0.62" keyTimes="0;1" />
          ) : null}
        </g>
      </svg>
    </div>
  );
}

function Cloud({ x, y, scale, className }: { x: number; y: number; scale: number; className: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g className={className}>
        <path
          d="M20 40 a16 16 0 0 1 4 -31 a22 22 0 0 1 40 -4 a17 17 0 0 1 26 15 a12 12 0 0 1 -2 20 Z"
          fill="rgb(var(--nb-surface))"
          stroke="rgb(var(--nb-border))"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </g>
    </g>
  );
}
