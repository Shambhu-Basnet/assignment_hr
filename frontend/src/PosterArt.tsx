import type { CSSProperties } from 'react';

/** Two inks per poster. Every pair is readable as text on background. */
const INKS = [
  { bg: '#1b2a8a', fg: '#ffc2d8' },
  { bg: '#f4b52e', fg: '#43104c' },
  { bg: '#0e5a4a', fg: '#d3f58c' },
  { bg: '#f5abc4', fg: '#5c0d2f' },
  { bg: '#552679', fg: '#ffcda8' },
];

export const posterStyle = (concertId: number) => {
  const { bg, fg } = INKS[(concertId - 1) % INKS.length]!;
  return { '--poster-bg': bg, '--poster-fg': fg } as CSSProperties;
};

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const PATTERNS = [
  // Echoing rings
  () =>
    range(6).map((i) => (
      <circle
        key={i}
        cx="270"
        cy="130"
        r={14 + i * 20}
        fill="none"
        strokeWidth={11 - i * 1.2}
        stroke="currentColor"
      />
    )),
  // Hanging lanterns
  () =>
    range(6).map((i) => {
      const x = 40 + i * 68;
      const y = [70, 150, 95, 185, 60, 135][i]!;
      return (
        <g key={i} fill="currentColor">
          <rect x={x - 1} y="0" width="2" height={y - 30} />
          <rect x={x - 10} y={y - 34} width="20" height="6" />
          {range(5).map((s) => (
            <rect
              key={s}
              x={x - [20, 27, 30, 27, 20][s]!}
              y={y - 25 + s * 11}
              width={[40, 54, 60, 54, 40][s]}
              height="8"
              rx="4"
            />
          ))}
          <rect x={x - 10} y={y + 32} width="20" height="6" />
        </g>
      );
    }),
  // Sound levels
  () =>
    range(16).map((i) => {
      const h = 50 + 95 * Math.abs(Math.sin(i * 0.9) + Math.sin(i * 0.37));
      return <rect key={i} x={i * 25 + 4} y={250 - h} width="16" height={h} fill="currentColor" />;
    }),
  // Stage lights
  () =>
    range(12).map((i) => {
      const a = (i / 12) * Math.PI * 2;
      const at = (angle: number) => `${200 + 420 * Math.cos(angle)},${120 + 420 * Math.sin(angle)}`;
      return <polygon key={i} points={`200,120 ${at(a)} ${at(a + 0.26)}`} fill="currentColor" />;
    }),
];

/** Decorative art, always the same for the same concert. */
export function PosterArt({ concertId }: { concertId: number }) {
  return (
    <svg
      className="poster-art"
      viewBox="0 0 400 250"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {PATTERNS[(concertId - 1) % PATTERNS.length]!()}
    </svg>
  );
}
