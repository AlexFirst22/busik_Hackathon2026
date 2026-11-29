// The plan of the user's goal (`plan_steps`), pinned above the composer: every step with its state, the form of the
// step that needs the user's data (`request_fields`) right under that step, and a green tick with "Task completed" when
// the run finished well. Step titles, notes and field labels are the model's text, shown as plain text.
// Drawn in Simple Design System's style: a white card with a gray border, near-black buttons, and SDS green for
// progress and the step numbers.
import { useState } from 'react';
import type { DisplayEntry, OpenPrompt } from '@src/ui/protocol';
import type { FormField, PlanStep } from '@src/store/types';
import { t } from '@src/ui/i18n';
import { containsCardNumber, plain } from './Cards';

type Plan = Extract<DisplayEntry, { kind: 'plan' }>;
type Field = FormField & { saved?: string };

const btn =
  'inline-flex items-center justify-center rounded-lg px-3 py-2 text-[13px] font-medium leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent';
const primary = `${btn} border border-nb-primary-border bg-nb-primary text-nb-on-primary hover:bg-nb-primary-hover disabled:opacity-40`;
const secondary = `${btn} border border-nb-border bg-nb-bg text-nb-fg hover:bg-nb-surface`;
const input =
  'w-full min-w-0 rounded-lg border border-nb-border bg-nb-bg px-3 py-2 text-[13px] text-nb-fg placeholder:text-nb-muted focus:border-nb-accent focus:outline-none focus:ring-1 focus:ring-nb-accent';

function Check({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={3}>
      <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A step's number: solid green while it runs, a green tick when done, red when it failed, gray while it waits. */
function StepMark({ step, n }: { step: PlanStep; n: number }) {
  const base =
    'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums';
  if (step.status === 'done')
    return (
      <span className={`${base} bg-nb-positive-soft text-nb-positive-text`}>
        <Check className="size-3.5" />
      </span>
    );
  if (step.status === 'failed') return <span className={`${base} bg-nb-danger-soft text-nb-danger-text`}>✕</span>;
  if (step.status === 'active')
    return (
      <span className={`${base} bg-nb-positive text-white ring-4 ring-nb-positive-faint dark:ring-nb-positive-soft`}>
        {n}
      </span>
    );
  return <span className={`${base} border border-nb-border bg-nb-surface text-nb-muted`}>{n}</span>;
}

const isSecret = (f: Field) => f.type === 'password' || f.type === 'code';

/** A password field with Show and Hide. */
function SecretInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex gap-2">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        autoComplete="off"
        className={input}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <button type="button" className={secondary} onClick={() => setShown(s => !s)}>
        {t(shown ? 'form.hide' : 'form.show')}
      </button>
    </div>
  );
}

/** The form of a step: saved values filled in, and the question whether to keep new answers on this computer. */
export function StepForm({ prompt, answer }: { prompt: OpenPrompt; answer: (a: unknown) => void }) {
  const fields = (Array.isArray(prompt.data.fields) ? prompt.data.fields : []) as Field[];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map(f => [f.key, f.saved ?? f.known ?? ''])),
  );
  const [problem, setProblem] = useState<string | null>(null);
  // New or changed answers are the ones to ask about; values offered from the profile and kept as they are need no ask.
  // A value the agent knew from the user's own words is new to the profile, so keeping it is asked.
  // Passwords and codes are never kept, so they never ask.
  const fresh = fields.some(
    f => !isSecret(f) && (values[f.key] ?? '').trim() && (values[f.key] ?? '').trim() !== (f.saved ?? ''),
  );
  const send = (save: boolean) => {
    const missing = fields.filter(f => f.required && !(values[f.key] ?? '').trim());
    if (missing.length) return setProblem(t('form.missing', { fields: missing.map(f => plain(f.label)).join(', ') }));
    if (Object.values(values).some(containsCardNumber)) return setProblem(t('form.cardNumber'));
    answer({ outcome: 'continue', values, save });
  };
  return (
    <form
      className="mt-3 flex flex-col gap-3 rounded-lg border border-nb-border bg-nb-bg p-3 shadow-soft"
      onSubmit={e => {
        e.preventDefault();
        send(false);
      }}>
      <p className="text-[13px] font-semibold text-nb-fg">{plain(prompt.data.title)}</p>
      {fields.map(f => {
        const id = `${prompt.id}-${f.key}`;
        const value = values[f.key] ?? '';
        const set = (v: string) => setValues(prev => ({ ...prev, [f.key]: v }));
        const fromProfile = f.saved !== undefined && value === f.saved;
        const fromUser = !fromProfile && f.known !== undefined && value === f.known;
        return (
          <div key={f.key} className="flex flex-col gap-1.5">
            <label htmlFor={id} className="flex items-center gap-1.5 text-xs font-medium text-nb-fg">
              <span>{plain(f.label)}</span>
              {f.required ? <span className="text-nb-danger">*</span> : null}
              {fromProfile ? (
                <span className="rounded-full bg-nb-positive-faint px-2 py-px text-[10px] font-medium text-nb-positive-text dark:bg-nb-positive-soft">
                  {t('form.fromProfile')}
                </span>
              ) : fromUser ? (
                <span className="rounded-full bg-nb-surface px-2 py-px text-[10px] font-medium text-nb-muted">
                  {t('form.fromAbout')}
                </span>
              ) : null}
            </label>
            {f.type === 'textarea' ? (
              <textarea
                id={id}
                rows={Math.min(12, Math.max(3, Math.ceil(value.length / 60)))}
                className={input}
                value={value}
                onChange={e => set(e.target.value)}
              />
            ) : f.type === 'select' ? (
              <select id={id} className={input} value={value} onChange={e => set(e.target.value)}>
                <option value="">—</option>
                {(f.options ?? []).map(o => (
                  <option key={o} value={o}>
                    {plain(o)}
                  </option>
                ))}
              </select>
            ) : f.type === 'password' ? (
              <SecretInput id={id} value={value} onChange={set} />
            ) : (
              <input
                id={id}
                type={f.type === 'number' || f.type === 'code' ? 'text' : f.type}
                inputMode={f.type === 'number' || f.type === 'code' ? 'numeric' : undefined}
                autoComplete={f.type === 'code' ? 'one-time-code' : 'off'}
                className={input}
                value={value}
                onChange={e => set(e.target.value)}
              />
            )}
            {f.hint ? <span className="text-[11px] text-nb-muted">{plain(f.hint)}</span> : null}
            {isSecret(f) ? <span className="text-[11px] text-nb-muted">🔒 {t('form.secretNote')}</span> : null}
          </div>
        );
      })}
      {problem ? (
        <p
          role="alert"
          className="rounded-lg border border-nb-warning-soft bg-nb-warning-faint px-3 py-2 text-xs text-nb-warning-text">
          {problem}
        </p>
      ) : null}
      {fresh ? (
        <div className="flex flex-col gap-2 rounded-lg bg-nb-surface p-3">
          <p className="text-xs font-semibold text-nb-fg">{t('form.consent')}</p>
          <p className="text-[11px] text-nb-muted">{t('form.local')}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" className={primary} onClick={() => send(true)}>
              {t('form.saveAndSend')}
            </button>
            <button type="button" className={secondary} onClick={() => send(false)}>
              {t('form.sendOnly')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primary}>
            {t('form.send')}
          </button>
        </div>
      )}
      <button
        type="button"
        className="self-start text-xs text-nb-muted underline-offset-2 hover:text-nb-fg hover:underline"
        onClick={() => answer({ outcome: 'cancel' })}>
        {t('form.cancel')}
      </button>
    </form>
  );
}

export function PlanCard({
  plan,
  forms,
  answer,
  tall = false,
  inline = false,
}: {
  plan: Plan;
  /** Drawn in the task view's scrolling column: no height of its own, and the outcome is the view's. */
  inline?: boolean;
  /** The composer is folded: the steps may take more of the panel. */
  tall?: boolean;
  /** Open forms; each is drawn under its step, or at the end when its step is not in the plan. */
  forms: OpenPrompt[];
  answer: (id: string, a: unknown) => void;
}) {
  const done = plan.steps.filter(s => s.status === 'done').length;
  const total = plan.steps.length;
  const formOf = (n: number) => forms.filter(f => Number(f.data.step) === n);
  const loose = forms.filter(f => !(Number(f.data.step) >= 1 && Number(f.data.step) <= total));
  return (
    <section
      aria-label={t('plan.title')}
      className={`flex ${inline ? '' : `mx-3 mb-3 ${tall ? 'max-h-[78vh]' : 'max-h-[60vh]'} overflow-y-auto`} flex-col gap-3 rounded-2xl border bg-nb-bg p-4 text-sm shadow-soft ${plan.finished ? 'border-nb-positive' : 'border-nb-border'}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-nb-fg">{t('plan.title')}</h2>
        <span className="shrink-0 rounded-full bg-nb-positive-faint px-2.5 py-0.5 text-xs font-semibold tabular-nums text-nb-positive-text dark:bg-nb-positive-soft">
          {done} / {total}
        </span>
      </div>
      <p className="-mt-1 text-[13px] text-nb-muted">{plain(plan.goal)}</p>
      {/* The progress bar: SDS green on the secondary background. */}
      <div
        role="progressbar"
        aria-label={t('plan.progress', { done, total })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 overflow-hidden rounded-full bg-nb-surface">
        <div
          className="h-full rounded-full bg-nb-positive transition-[width] duration-500"
          style={{ width: `${total ? (done / total) * 100 : 0}%` }}
        />
      </div>
      <ol className="flex flex-col">
        {plan.steps.map((s, i) => (
          <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
            {/* The line that joins a step to the next one: green once the step is done. */}
            {i < total - 1 ? (
              <span
                aria-hidden
                className={`absolute left-3 top-6 -ml-px h-[calc(100%-1.5rem)] w-0.5 ${s.status === 'done' ? 'bg-nb-positive' : 'bg-nb-border'}`}
              />
            ) : null}
            <StepMark step={s} n={i + 1} />
            <div
              className={`min-w-0 flex-1 ${s.status === 'active' ? '-my-1 rounded-lg bg-nb-surface px-2.5 py-1' : 'pt-0.5'}`}>
              <p
                className={
                  s.status === 'active'
                    ? 'font-semibold text-nb-fg'
                    : s.status === 'pending'
                      ? 'text-nb-muted'
                      : s.status === 'failed'
                        ? 'text-nb-danger-text'
                        : 'text-nb-fg'
                }>
                {plain(s.title)}
              </p>
              {s.note ? <p className="text-xs text-nb-muted">{plain(s.note)}</p> : null}
              {formOf(i + 1).map(f => (
                <StepForm key={f.id} prompt={f} answer={a => answer(f.id, a)} />
              ))}
            </div>
          </li>
        ))}
      </ol>
      {loose.map(f => (
        <StepForm key={f.id} prompt={f} answer={a => answer(f.id, a)} />
      ))}
      {plan.finished === 'success' && !inline ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-nb-positive-soft bg-nb-positive-faint p-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-nb-positive text-white">
            <Check className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-nb-positive-text">{t('plan.finished')}</p>
            {plan.summary ? <p className="text-xs text-nb-positive-text/80">{plain(plan.summary)}</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
