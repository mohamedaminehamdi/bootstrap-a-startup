'use client';
// The crowd as blob characters. Owner: foundation builder. Driven by data: the studio theatre and the example replay pass
// one CrowdPerson per simulated person (state from seatState in numbers.ts) and at most one speech bubble.
// Plain CSS: a blob pops when its state changes (each state has its own keyframes name, so the animation restarts),
// would-join blobs keep hopping, and prefers-reduced-motion shows the finished state (globals.css).
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Persona, Reaction } from '@/contracts/run';
import { SEAT_LABEL, seatState, type SeatState } from './numbers';
import { Tag } from './ui/Sticker';

export type CrowdPerson = { id: string; label: string; state: SeatState; age?: string; personality?: string };
export type CrowdSay = { id: string; text: string; tag?: string };
export type BlobCrowdProps = {
  people: CrowdPerson[];
  /** The one speech bubble, over the person with this id. */
  say?: CrowdSay | null;
  /** Click or Enter on a blob. Without it the blobs are decoration: not focusable, hidden from screen readers. */
  onOpen?: (id: string) => void;
  /** Accessible name of the group. */
  label?: string;
};

/** A persona and their reaction to the version on show, as a blob. */
export const crowdPerson = (p: Persona, r?: Reaction): CrowdPerson => ({
  id: p.id,
  label: p.label,
  state: seatState(p, r),
  age: p.traits.age,
  personality: p.traits.personality,
});

/** "Salon owner, 35-44, cautious planner": how a person is named wherever one is shown. */
export const who = (p: Pick<CrowdPerson, 'label' | 'age' | 'personality'>) => [p.label, p.age, p.personality].filter(Boolean).join(', ');

/** Jitter in [lo, hi), the same on the server and in every browser (integer hash, no Math.random). */
function jit(i: number, k: number, lo: number, hi: number) {
  let h = Math.imul(i * 31 + k, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (lo + (((h >>> 0) % 1000) / 1000) * (hi - lo)).toFixed(2);
}

export function BlobCrowd({ people, say = null, onOpen, label = 'Simulated people' }: BlobCrowdProps) {
  const box = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLElement | null)[]>([]);
  const [focus, setFocus] = useState(0);
  const n = people.length;
  const speaker = say ? people.findIndex((p) => p.id === say.id) : -1;
  const sayKey = say ? `${say.id}\n${say.text}` : '';

  // Columns follow the crowd size: about 2:1 on wide screens (200 -> 20), taller on phones (200 -> 14).
  const wide = Math.max(1, Math.ceil(Math.sqrt(n * 2)));
  const narrow = Math.max(1, Math.ceil(Math.sqrt(n * 0.9)));
  const vars = { '--c-wide': wide, '--r-wide': Math.ceil(n / wide), '--c-sm': narrow } as CSSProperties;

  // Place the bubble over its speaker (below when there is no room above), kept inside the crowd's box.
  useLayoutEffect(() => {
    const b = bubble.current;
    const s = box.current;
    const c = cells.current[speaker];
    if (!b || !s || !c) return;
    const sr = s.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    const w = b.offsetWidth;
    const cx = cr.left + cr.width / 2 - sr.left;
    let top = cr.top - sr.top - b.offsetHeight - 16;
    const below = top < 0;
    if (below) top = cr.bottom - sr.top + 16;
    const left = Math.max(4, Math.min(sr.width - w - 4, cx - w / 2));
    b.style.left = `${left}px`;
    b.style.top = `${top}px`;
    b.style.setProperty('--tx', `${Math.max(22, Math.min(w - 22, cx - left))}px`);
    b.toggleAttribute('data-below', below);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      b.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.3,1.6,.5,1)' });
  }, [sayKey, speaker]);

  const move = (i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    setFocus(next);
    cells.current[next]?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    // Row length as laid out right now (it changes with the screen width); jitter is a transform, so offsetTop is exact.
    const top = cells.current[0]?.offsetTop;
    let row = 0;
    while (row < n && cells.current[row]?.offsetTop === top) row++;
    row = Math.max(1, row);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row, Home: -(i % row), End: row - 1 - (i % row) }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    move(i + step);
  };

  return (
    <div className="crowd" ref={box} style={vars} role={onOpen ? 'group' : undefined} aria-label={onOpen ? label : undefined} aria-hidden={onOpen ? undefined : true}>
      <div className="crowd-grid">
        {people.map((p, i) => {
          const style = {
            '--x': `${jit(i, 1, -13, 13)}%`,
            '--y': `${jit(i, 2, -13, 13)}%`,
            '--r': `${jit(i, 3, -12, 12)}deg`,
            '--k': jit(i, 4, 0.82, 1.12),
            '--d': `${jit(i, 5, 0, 1.4)}s`,
          } as CSSProperties;
          const ref = (el: HTMLElement | null) => {
            cells.current[i] = el;
          };
          const blob = <i className="blob" data-state={p.state} />;
          if (!onOpen)
            return (
              <span key={p.id} ref={ref} className="crowd-cell" style={style} data-talk={i === speaker || undefined}>
                {blob}
              </span>
            );
          const name = `${who(p)}: ${SEAT_LABEL[p.state]}`;
          return (
            <button
              key={p.id}
              ref={ref}
              type="button"
              className="crowd-cell"
              style={style}
              data-talk={i === speaker || undefined}
              tabIndex={i === focus ? 0 : -1}
              aria-label={name}
              title={name}
              onFocus={() => setFocus(i)}
              onKeyDown={(e) => onKey(e, i)}
              onClick={() => onOpen(p.id)}
            >
              {blob}
            </button>
          );
        })}
      </div>
      {say && speaker >= 0 && (
        // Visual only: the same words are in the person's sheet, and a bubble every few seconds would flood a screen reader.
        <div className="bubble" ref={bubble} aria-hidden="true">
          <p>{say.text}</p>
          <span className="bubble-who">{who(people[speaker])}</span>
          {say.tag && <Tag tone="lemon">{say.tag}</Tag>}
        </div>
      )}
    </div>
  );
}
