// Run state in this browser (amendment fix 9): IndexedDB, saved after every step, so a reload resumes.
// Imported run.json files are schema-checked before anything reads them (fix 11).
import { APP } from '../config/app';
import { RunSchema, type Run } from '../contracts/run';

export type RunSummary = { id: string; idea: string; updatedAt: string; provider: Run['provider']; example: boolean };

export interface RunStore {
  get(id: string): Promise<Run | null>;
  put(run: Run): Promise<void>;
  list(): Promise<RunSummary[]>;
  delete(id: string): Promise<void>;
}

const summary = (r: Run): RunSummary => ({ id: r.id, idea: r.idea.text, updatedAt: r.updatedAt, provider: r.provider, example: r.example });
const newestFirst = (a: RunSummary, b: RunSummary) => b.updatedAt.localeCompare(a.updatedAt);

/** For tests and for browsers without IndexedDB (private windows in some browsers). */
export function memoryStore(): RunStore {
  const runs = new Map<string, Run>();
  return {
    get: async (id) => (runs.has(id) ? structuredClone(runs.get(id)!) : null),
    put: async (run) => void runs.set(run.id, structuredClone(run)),
    list: async () => [...runs.values()].map(summary).sort(newestFirst),
    delete: async (id) => void runs.delete(id),
  };
}

export function indexedDbStore(name = `${APP.storagePrefix}.runs`): RunStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('runs', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
    const s = (await open()).transaction('runs', mode).objectStore('runs');
    return new Promise<T>((resolve, reject) => {
      const req = f(s);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  return {
    // Stored runs are re-checked on the way out too: a stale schema must not crash the studio.
    get: async (id) => {
      const r = RunSchema.safeParse(await tx('readonly', (s) => s.get(id)));
      return r.success ? r.data : null;
    },
    put: async (run) => void (await tx('readwrite', (s) => s.put(run))),
    list: async () => ((await tx('readonly', (s) => s.getAll())) as Run[]).filter((r) => RunSchema.safeParse(r).success).map(summary).sort(newestFirst),
    delete: async (id) => void (await tx('readwrite', (s) => s.delete(id))),
  };
}

/** IndexedDB when the browser has it, else memory (the run then lasts only as long as the tab). */
export const browserStore = (): RunStore => (typeof indexedDB === 'undefined' ? memoryStore() : indexedDbStore());

/** Parses an imported run.json (a string or parsed JSON). Throws an Error in plain words; the run never half-loads. */
export function parseImportedRun(input: unknown): Run {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      throw new Error('This file is not valid JSON.');
    }
  }
  const r = RunSchema.safeParse(data);
  if (!r.success) {
    const where = r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'run'}: ${i.message}`).join('; ');
    throw new Error(`This file is not a run from ${APP.name} (or it was changed). ${where}`);
  }
  return r.data;
}
