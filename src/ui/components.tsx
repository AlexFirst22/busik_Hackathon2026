// Small shared components for the panel and the settings page. Page and model strings are only ever rendered as
// text nodes here, never as HTML.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary:
    'border border-nb-primary-border bg-nb-primary font-medium text-nb-on-primary shadow-sm hover:bg-nb-primary-hover disabled:opacity-50 disabled:hover:bg-nb-primary',
  secondary:
    'border border-nb-border bg-nb-bg shadow-sm hover:border-nb-accent/40 hover:bg-nb-surface disabled:opacity-50',
  ghost: 'hover:bg-nb-surface disabled:opacity-50',
  danger: 'border border-nb-danger-soft bg-nb-bg text-nb-danger-text hover:bg-nb-danger-faint',
};

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`rounded-lg px-3.5 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    // eslint-disable-next-line jsx-a11y/label-has-associated-control
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-nb-muted">{label}</span>
      {children}
      {hint ? <span className="text-xs text-nb-muted">{hint}</span> : null}
    </label>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`min-w-0 max-w-full rounded-lg border border-nb-border bg-nb-bg px-2.5 py-1.5 text-sm transition-colors focus:border-nb-accent focus:outline-none focus:ring-2 focus:ring-nb-accent/25 ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`max-w-full rounded-lg border border-nb-border bg-nb-bg px-2.5 py-1.5 text-sm transition-colors focus:border-nb-accent focus:outline-none focus:ring-2 focus:ring-nb-accent/25 ${className}`}
      {...props}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-nb-border bg-nb-bg p-4 shadow-soft ${className}`}>{children}</div>;
}

/** A boxed note, in the size and shape of the Auto notice in Settings: 14 px text and 12 px corners. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  const tones = {
    info: 'border-nb-accent/20 bg-nb-surface',
    warn: 'border-nb-warning-soft bg-nb-warning-faint text-nb-warning-text',
    error: 'border-nb-danger-soft bg-nb-danger-faint text-nb-danger-text   ',
    ok: 'border-nb-positive-soft bg-nb-positive-faint text-nb-positive-text',
  };
  return <div className={`rounded-xl border px-3 py-2 text-sm leading-relaxed ${tones[tone]}`}>{children}</div>;
}

/** An on/off switch. It carries its own `aria-label`, as the settings rows expect. */
export function Switch({
  checked,
  onChange,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent ${checked ? 'bg-nb-positive' : 'bg-nb-border'}`}
      {...props}>
      <span
        className={`inline-block size-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`}
      />
    </button>
  );
}
