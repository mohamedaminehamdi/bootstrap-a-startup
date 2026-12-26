'use client';
// My runs list, download and import. Owner: UI builder. Uses the engine's run store (IndexedDB, schema-checked).
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { browserStore, parseImportedRun, type RunStore, type RunSummary } from '@/engine/store';
import { fmtDate } from './numbers';
import { Tag, sticker } from './ui/Sticker';

export function MyRuns() {
  const store = useRef<RunStore | null>(null);
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const refresh = () => store.current?.list().then(setRuns, () => setRuns([]));
  useEffect(() => {
    store.current = browserStore();
    refresh();
  }, []);

  async function download(id: string) {
    const run = await store.current?.get(id);
    if (!run) return setMessage({ kind: 'error', text: 'That run could not be read.' });
    const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `run-${run.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importFile(file: File) {
    try {
      const run = parseImportedRun(await file.text());
      await store.current?.put(run);
      setMessage({ kind: 'ok', text: 'Imported. It is in the list below.' });
      refresh();
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    }
  }

  return (
    <div>
      <div className="c-row">
        <label className={`${sticker('lemon')} runs-import`}>
          Import run.json
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className="runs-msg">
          {message.text}
        </p>
      )}
      {runs === null ? (
        <p className="runs-msg">Reading this browser&apos;s runs.</p>
      ) : runs.length === 0 ? (
        <div className="c-row" style={{ margin: 'var(--s-6) 0' }}>
          <p className="c-line" style={{ margin: 0 }}>
            Nothing here yet.
          </p>
          <Link className={sticker('white')} href="/">
            Test an idea
          </Link>
        </div>
      ) : (
        <ul className="runs-list">
          {runs.map((r) => (
            <li key={r.id} className="runs-card">
              <p>
                <Tag tone={r.provider === 'mock' ? 'white' : 'lemon'}>{r.provider === 'mock' ? 'Practice' : 'Your key'}</Tag> {fmtDate(r.updatedAt)}
              </p>
              <h2>{r.idea}</h2>
              <div className="c-row" style={{ gap: 'var(--s-3)' }}>
                <Link className={sticker('pink', 'sm')} href={`/studio/?run=${encodeURIComponent(r.id)}`}>
                  Open
                </Link>
                <button type="button" className={sticker('white', 'sm')} onClick={() => download(r.id)}>
                  Download
                </button>
                <button
                  type="button"
                  className={sticker('white', 'sm')}
                  onClick={async () => {
                    if (!confirm('Delete this run from this browser? A published page is not affected.')) return;
                    await store.current?.delete(r.id);
                    refresh();
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
