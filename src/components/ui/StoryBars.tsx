// Story progress: thin bars, one per step, plus one word for the step on screen. Owner: foundation builder.
// No hooks: with onPick (from a client component) the steps reached so far become buttons.
import type { CSSProperties } from 'react';

export function StoryBars({
  steps,
  current,
  progress,
  reached = current,
  onPick,
}: {
  steps: readonly string[];
  /** Index of the step on screen. */
  current: number;
  /** 0-1 fill of the current bar (for example reactions in so far). Full when left out. */
  progress?: number;
  /** Furthest step reached; steps up to it are buttons when onPick is given. */
  reached?: number;
  onPick?: (i: number) => void;
}) {
  return (
    <div className="story-bars">
      <ol>
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'now' : 'next';
          const style = i === current ? ({ '--p': Math.max(0, Math.min(1, progress ?? 1)) } as CSSProperties) : undefined;
          return (
            <li key={s}>
              {onPick && i <= reached ? (
                <button
                  type="button"
                  className="sb"
                  data-s={state}
                  style={style}
                  aria-label={`Step ${i + 1}: ${s}`}
                  aria-current={i === current ? 'step' : undefined}
                  onClick={() => onPick(i)}
                />
              ) : (
                <span className="sb" data-s={state} style={style} aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
      <p className="story-word">
        <span className="sr">
          Step {current + 1} of {steps.length}:{' '}
        </span>
        {steps[current]}
      </p>
    </div>
  );
}
