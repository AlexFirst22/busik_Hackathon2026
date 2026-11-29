// Bright icons for the panel's header, drawn like emoji: flat colour fills with a dark navy outline, as the logo's
// character is. Each sits in a 32-unit box; the button around it carries the label, so they are hidden from assistive
// technology.
import type { ReactNode } from 'react';

const LINE = '#0f1f4d';
const W = 2;

function Box({ size = 32, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      className="shrink-0"
      strokeLinejoin="round"
      strokeLinecap="round">
      {children}
    </svg>
  );
}

/** Documents: an amber wallet with a blue card peeking out. */
export function WalletColorIcon({ size }: { size?: number }) {
  return (
    <Box size={size}>
      <rect
        x={8}
        y={4}
        width={17}
        height={12}
        rx={2.5}
        transform="rotate(-10 16 10)"
        fill="#5b8def"
        stroke={LINE}
        strokeWidth={W}
      />
      <path d="M 11 8.5 H 19" stroke="white" strokeWidth={1.6} transform="rotate(-10 16 10)" />
      <rect x={3} y={10} width={26} height={18} rx={4.5} fill="#ffb547" stroke={LINE} strokeWidth={W} />
      <rect x={18} y={15} width={11} height={8} rx={3} fill="#ffd27a" stroke={LINE} strokeWidth={W} />
      <circle cx={22.5} cy={19} r={1.6} fill={LINE} />
    </Box>
  );
}

/** Deadlines: a calendar page with a red top and blue days. */
export function CalendarColorIcon({ size }: { size?: number }) {
  return (
    <Box size={size}>
      <rect x={4} y={6} width={24} height={22} rx={4} fill="white" stroke={LINE} strokeWidth={W} />
      <path d="M 4 10 Q 4 6 8 6 H 24 Q 28 6 28 10 V 13 H 4 Z" fill="#ff5a5f" stroke={LINE} strokeWidth={W} />
      <rect x={9} y={3} width={3} height={6} rx={1.5} fill={LINE} />
      <rect x={20} y={3} width={3} height={6} rx={1.5} fill={LINE} />
      <rect x={8} y={16.5} width={4} height={3.5} rx={1} fill="#5b8def" />
      <rect x={14} y={16.5} width={4} height={3.5} rx={1} fill="#5b8def" />
      <rect x={20} y={16.5} width={4} height={3.5} rx={1} fill="#a9c4f7" />
      <rect x={8} y={22} width={4} height={3.5} rx={1} fill="#a9c4f7" />
      <rect x={14} y={22} width={4} height={3.5} rx={1} fill="#2ec27e" />
    </Box>
  );
}

/** New chat: a green speech bubble with a plus. */
export function NewChatColorIcon({ size }: { size?: number }) {
  return (
    <Box size={size}>
      <path
        d="M 6 5 H 26 Q 29 5 29 8 V 20 Q 29 23 26 23 H 14 L 8 28 V 23 H 6 Q 3 23 3 20 V 8 Q 3 5 6 5 Z"
        fill="#2ec27e"
        stroke={LINE}
        strokeWidth={W}
      />
      <path d="M 16 9.5 V 18.5 M 11.5 14 H 20.5" stroke="white" strokeWidth={3} />
    </Box>
  );
}

/** Recent tasks: a yellow clock with a blue arrow turning back. */
export function HistoryColorIcon({ size }: { size?: number }) {
  return (
    <Box size={size}>
      <circle cx={17} cy={17} r={11.5} fill="#ffd54a" stroke={LINE} strokeWidth={W} />
      <path d="M 17 10.5 V 17 L 21.5 19.5" fill="none" stroke={LINE} strokeWidth={2.4} />
      <path d="M 4 9 L 6.5 15 L 12 12" fill="#5b8def" stroke={LINE} strokeWidth={1.6} />
      <circle cx={17} cy={17} r={1.6} fill={LINE} />
    </Box>
  );
}

/** Settings: a violet gear with a white centre. */
export function SettingsColorIcon({ size }: { size?: number }) {
  const teeth = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <Box size={size}>
      {teeth.map(angle => (
        <rect
          key={angle}
          x={13.5}
          y={2.5}
          width={5}
          height={7}
          rx={1.5}
          transform={`rotate(${angle} 16 16)`}
          fill="#9b7bff"
          stroke={LINE}
          strokeWidth={W}
        />
      ))}
      <circle cx={16} cy={16} r={10} fill="#9b7bff" stroke={LINE} strokeWidth={W} />
      <circle cx={16} cy={16} r={4} fill="white" stroke={LINE} strokeWidth={W} />
    </Box>
  );
}

/** Explain this page: a magnifying glass over a page. */
export function ExplainColorIcon({ size = 18 }: { size?: number }) {
  return (
    <Box size={size}>
      <path d="M 5 3 H 18 L 23 8 V 27 H 5 Z" fill="white" stroke={LINE} strokeWidth={W} />
      <path d="M 9 9 H 16 M 9 13 H 14" stroke="#5b8def" strokeWidth={2} />
      <circle cx={19} cy={18} r={6} fill="#a9e7ff" stroke={LINE} strokeWidth={W} />
      <path d="M 23.5 22.5 L 28.5 27.5" stroke={LINE} strokeWidth={3.4} />
    </Box>
  );
}
