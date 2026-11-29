// A country's flag, as a picture: Windows draws no flag emoji. The SVGs come from country-flag-icons (MIT), each its
// own file in the build, so a page loads only the flags it shows.
import { countryName } from '@src/store/countries';

const FILES = import.meta.glob<string>('../../node_modules/country-flag-icons/3x2/*.svg', {
  // Kept as files, not inlined into the page's code: a page loads only the flags it shows.
  query: '?no-inline',
  import: 'default',
  eager: true,
});

const BY_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4).toUpperCase(), url]),
);

/** Whether a flag exists for a country code. */
export function hasFlag(code: string | undefined): boolean {
  return !!code && code in BY_CODE;
}

/** The flag of `code` at `width` pixels, 3:2, with a hairline so white flags show on white; a globe for none. */
export function Flag({ code, width = 20, className = '' }: { code?: string; width?: number; className?: string }) {
  const src = code ? BY_CODE[code.toUpperCase()] : undefined;
  const height = Math.round((width * 2) / 3);
  if (!src) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={width}
        height={height}
        aria-hidden
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className={`shrink-0 text-nb-muted ${className}`}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
      </svg>
    );
  }
  return (
    <img
      src={src}
      alt={countryName(code!.toUpperCase())}
      width={width}
      height={height}
      loading="lazy"
      className={`shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_rgb(0_0_0/0.12)] ${className}`}
      style={{ width, height }}
    />
  );
}
