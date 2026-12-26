// Placeholder example runs must not reach a release (they are made-up data). Owner: UI builder.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../examples');

describe('example runs', () => {
  it.runIf(process.env.RELEASE === '1')('no placeholder example runs remain', () => {
    expect(readdirSync(dir).filter((f) => f.startsWith('placeholder-'))).toEqual([]);
  });
});
