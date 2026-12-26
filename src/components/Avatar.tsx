// A drawn avatar from a seed: our own simple figures, never a photo or a real person. Owner: UI builder.
const SKIN = ['#f3d2b8', '#e6b896', '#c98e66', '#a86b48', '#7d4b30', '#5a3422'];
const HAIR = ['#2b1d18', '#4a2f22', '#7a4a2a', '#b07a3c', '#d9b56a', '#8e8a86', '#3c2b4a'];
const TOP = ['#4f6bd8', '#3c9d8f', '#d0576b', '#e0a12f', '#7b5ec4', '#2f7fb4', '#c4673a', '#5c8a3b'];
const BACK = ['#efe9f6', '#e5eef7', '#f6ece4', '#e8f3ec', '#f4e8ef'];

const HAIRDOS = [
  'M10 17c0-6 4-10 10-10s10 4 10 10c-2-3-5-4-10-4s-8 1-10 4z', // short
  'M9 20c-1-8 4-13 11-13s12 5 11 13c-1-4-3-6-5-7-3 2-9 2-12 0-2 1-4 3-5 7z', // swept
  'M8 28c-2-12 3-21 12-21s14 9 12 21l-3-1c1-7-1-12-9-12s-10 5-9 12z', // long
  'M11 14a9 7 0 0 1 18 0c-3-1-6-2-9-2s-6 1-9 2z', // cropped
  'M20 4a5 5 0 1 1 0 9a5 5 0 1 1 0-9zM10 18c0-5 4-8 10-8s10 3 10 8c-3-2-6-3-10-3s-7 1-10 3z', // bun
  'M8 20c0-8 5-13 12-13s12 5 12 13c-1 2-2 3-3 3 0-4-1-7-2-8-4 1-10 1-14 0-1 1-2 4-2 8-1 0-2-1-3-3z', // curls
];

export function Avatar({ seed, size = 40, muted = false }: { seed: number; size?: number; muted?: boolean }) {
  const at = (list: string[], salt: number) => list[Math.abs(Math.floor(seed / salt)) % list.length];
  const hair = HAIRDOS[Math.abs(seed) % HAIRDOS.length];
  const glasses = Math.floor(seed / 7) % 4 === 0;
  return (
    <svg className="avatar" viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" focusable="false" style={muted ? { filter: 'grayscale(1)', opacity: 0.7 } : undefined}>
      <circle cx="20" cy="20" r="20" fill={at(BACK, 3)} />
      <path d="M6 40c1-8 7-12 14-12s13 4 14 12z" fill={at(TOP, 5)} />
      <rect x="17" y="22" width="6" height="7" rx="2" fill={at(SKIN, 11)} />
      <ellipse cx="20" cy="18" rx="8" ry="9" fill={at(SKIN, 11)} />
      <path d={hair} fill={at(HAIR, 13)} />
      {glasses && (
        <g fill="none" stroke="#2a1a33" strokeWidth="1.2">
          <circle cx="16.5" cy="19" r="2.6" />
          <circle cx="23.5" cy="19" r="2.6" />
          <path d="M19.1 19h1.8" />
        </g>
      )}
    </svg>
  );
}
