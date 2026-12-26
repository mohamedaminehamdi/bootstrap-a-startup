// The pages site never prints "0 of 0" (round 3 critique #12). Owner: content builder.
import { describe, expect, it } from 'vitest';
import { ofTotal, siteLines } from './lib';

const lines = ['sim', 'Real so far: A 2 of 2 visitors joined, B 0 of 0.', 'winner'];
const v = (a: number, b: number) => ({ A: { views: a, signups: a }, B: { views: b, signups: b } });

describe('no "0 of 0"', () => {
  it('rewrites the real line only when a version has no visitors', () => {
    expect(siteLines(lines, v(2, 1), false)).toBe(lines);
    expect(siteLines(lines, v(2, 0), false)[1]).toBe('Real so far: A 2 of 2 visitors joined, B no visitors yet.');
    expect(siteLines(lines, v(0, 3), true)[1]).toBe('Real: A no visitors, B 3 of 3.');
    expect(siteLines(lines, v(0, 0), false)).toEqual(['sim', 'No real visitors yet.', 'winner']);
    expect(ofTotal(0, 0)).toBe('no visitors yet');
    expect(ofTotal(1, 3)).toBe('1 of 3');
  });
});
