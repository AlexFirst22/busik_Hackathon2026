import type { Config } from 'tailwindcss';

const token = (name: string) => `rgb(var(--nb-${name}) / <alpha-value>)`;

export default {
  content: ['./src/**/*.{ts,tsx}', './entrypoints/**/*.html'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'nb-canvas': token('canvas'),
        'nb-bg': token('bg'),
        'nb-fg': token('fg'),
        'nb-muted': token('muted'),
        'nb-border': token('border'),
        'nb-surface': token('surface'),
        'nb-accent': token('accent'),
        'nb-accent-strong': token('accent-strong'),
        'nb-sky': token('sky'),
        'nb-link': token('link'),
        'nb-auto': token('auto'),
        'nb-on-accent': token('on-accent'),
        'nb-primary': token('primary'),
        'nb-primary-hover': token('primary-hover'),
        'nb-primary-border': token('primary-border'),
        'nb-on-primary': token('on-primary'),
        'nb-positive': token('positive'),
        'nb-positive-strong': token('positive-strong'),
        'nb-positive-soft': token('positive-soft'),
        'nb-positive-faint': token('positive-faint'),
        'nb-positive-text': token('positive-text'),
        'nb-warning': token('warning'),
        'nb-warning-soft': token('warning-soft'),
        'nb-warning-faint': token('warning-faint'),
        'nb-warning-text': token('warning-text'),
        'nb-danger': token('danger'),
        'nb-danger-soft': token('danger-soft'),
        'nb-danger-faint': token('danger-faint'),
        'nb-danger-text': token('danger-text'),
      },
      // SDS's Inter where the computer has it, else the system's sans (Segoe UI, SF Pro).
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          'sans-serif',
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
          '"Segoe UI Symbol"',
          '"Noto Color Emoji"',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          '"Liberation Mono"',
          '"Courier New"',
          'monospace',
        ],
      },
      boxShadow: {
        // SDS drop-shadow-100 and -400.
        soft: '0 1px 4px 0 rgb(var(--nb-shadow) / 0.1)',
        pop: '0 1px 4px -1px rgb(var(--nb-shadow) / 0.1), 0 4px 12px -4px rgb(var(--nb-shadow) / 0.1)',
      },
    },
  },
  plugins: [],
} satisfies Config;
