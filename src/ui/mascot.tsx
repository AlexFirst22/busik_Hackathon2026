// The logo's character, a document with round glasses and a tie, walking: what the panel shows while the agent thinks
// or works, in place of a spinner. Its legs step, its body bobs, and in a track it walks across and back. Drawn here, so
// it follows the theme; still when the system asks for reduced motion (the CSS keyframes are then cut short).

const NAVY = '#0f1f4d';
const BLUE = '#5b8def';
const PALE = '#a9c4f7';

/** The character, standing in a 64 × 72 box; `walking` moves its legs and body. */
export function Mascot({ size = 40, walking = true }: { size?: number; walking?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 72"
      width={size}
      height={(size * 72) / 64}
      aria-hidden
      className={`shrink-0 overflow-visible ${walking ? 'mp-walking' : ''}`}>
      {/* The shadow it walks on. */}
      <ellipse cx={32} cy={69} rx={17} ry={2.6} fill={BLUE} opacity={0.35} className="mp-shadow" />
      {/* The legs, each turning at the hip. */}
      <g className="mp-leg mp-leg-back">
        <path d="M 26 52 V 63" stroke={NAVY} strokeWidth={6.5} strokeLinecap="round" />
        <path d="M 26 52 V 63" stroke="white" strokeWidth={3.5} strokeLinecap="round" />
        <path
          d="M 22 66 Q 22 62 27 62 Q 31 62 31 66 Z"
          fill="white"
          stroke={NAVY}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </g>
      <g className="mp-leg">
        <path d="M 38 52 V 63" stroke={NAVY} strokeWidth={6.5} strokeLinecap="round" />
        <path d="M 38 52 V 63" stroke="white" strokeWidth={3.5} strokeLinecap="round" />
        <path
          d="M 34 66 Q 34 62 39 62 Q 43 62 43 66 Z"
          fill="white"
          stroke={NAVY}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </g>
      {/* The body: the document, with its face, bobbing as it steps. */}
      <g className="mp-body">
        {/* The arm with the stamp, swinging. */}
        <g className="mp-arm">
          <path d="M 49 30 Q 55 28 56 22" fill="none" stroke={NAVY} strokeWidth={5} strokeLinecap="round" />
          <path d="M 49 30 Q 55 28 56 22" fill="none" stroke="white" strokeWidth={2.4} strokeLinecap="round" />
          <rect x={52} y={14} width={8} height={6} rx={1.5} fill={BLUE} stroke={NAVY} strokeWidth={1.6} />
          <circle cx={56} cy={11} r={3} fill={BLUE} stroke={NAVY} strokeWidth={1.6} />
        </g>
        <path
          d="M 14 6 H 42 L 50 14 V 52 Q 50 54 48 54 H 16 Q 14 54 14 52 Z"
          fill="white"
          stroke={NAVY}
          strokeWidth={2.4}
          strokeLinejoin="round"
        />
        <path d="M 42 6 V 14 H 50" fill={PALE} stroke={NAVY} strokeWidth={2} strokeLinejoin="round" />
        <path d="M 19 13 H 36 M 19 18 H 32" stroke={BLUE} strokeWidth={2.6} strokeLinecap="round" />
        {/* Glasses, smiling eyes, cheeks, mouth and tie. */}
        <circle cx={25} cy={28} r={5} fill="none" stroke={NAVY} strokeWidth={2} />
        <circle cx={39} cy={28} r={5} fill="none" stroke={NAVY} strokeWidth={2} />
        <path d="M 30 28 H 34" stroke={NAVY} strokeWidth={2} />
        <path
          d="M 23 29 Q 25 26.5 27 29 M 37 29 Q 39 26.5 41 29"
          fill="none"
          stroke={NAVY}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        <ellipse cx={21} cy={36} rx={2.6} ry={1.5} fill={PALE} />
        <ellipse cx={43} cy={36} rx={2.6} ry={1.5} fill={PALE} />
        <path d="M 29 36 Q 32 39.5 35 36 Z" fill={BLUE} stroke={NAVY} strokeWidth={1.4} strokeLinejoin="round" />
        <path
          d="M 30 41 H 34 L 33 43 L 34.5 49 L 32 51.5 L 29.5 49 L 31 43 Z"
          fill={BLUE}
          stroke={NAVY}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

/** The character walking across its track and back while the agent works: the panel's progress indicator. */
export function WalkingMascot({ size = 44 }: { size?: number }) {
  return (
    <div className="relative h-14 w-full overflow-hidden" aria-hidden>
      <div className="absolute inset-x-0 bottom-1 border-b border-dashed border-nb-border" />
      <div className="mp-stroll absolute bottom-0" style={{ ['--mp-size' as string]: `${size}px` }}>
        <Mascot size={size} />
      </div>
    </div>
  );
}
