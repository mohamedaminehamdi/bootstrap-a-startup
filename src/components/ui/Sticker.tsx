// The Loud design's two small primitives: sticker buttons (hard shadow, pill) and tilted tags. Owner: foundation builder.
// Server-safe (no hooks), so pages and client components can both use them.
import type { CSSProperties, ReactNode } from 'react';

export type Tone = 'lemon' | 'pink' | 'violet' | 'white' | 'sky' | 'orange' | 'ink';
export type Size = 'sm' | 'md' | 'lg';

/** Class names for a sticker button on any element: <button className={sticker('pink')}>, <Link className={sticker()}>. */
export const sticker = (tone: Tone = 'lemon', size: Size = 'md') => `sticker sticker-${tone}${size === 'md' ? '' : ` sticker-${size}`}`;

/** A small tilted label: "Simulated", "Real: 188 visitors", "would join". */
export function Tag({ children, tone = 'white', tilt = -5, size = 'md' }: { children: ReactNode; tone?: Tone; tilt?: number; size?: 'md' | 'lg' }) {
  return (
    <span className={`tag tag-${tone}${size === 'lg' ? ' tag-lg' : ''}`} style={tilt === -5 ? undefined : ({ '--tilt': `${tilt}deg` } as CSSProperties)}>
      {children}
    </span>
  );
}
