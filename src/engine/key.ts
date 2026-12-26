// The visitor's key in this browser (TECH §6, amendment fix 11). Memory plus sessionStorage by default: gone when the tab
// closes. "Remember on this device" adds localStorage, and that copy expires after RUN_LIMITS.keyMemoryDays.
// The key is read only to build the provider in src/llm.ts; it is never put in a Run, a prompt or a request to our backend.
import { APP, RUN_LIMITS } from '../config/app';

const NAME = `${APP.storagePrefix}.key`;
type Stores = { session: Storage | null; local: Storage | null };
let memory: string | null = null;

const browser = (): Stores => ({
  session: typeof sessionStorage === 'undefined' ? null : sessionStorage,
  local: typeof localStorage === 'undefined' ? null : localStorage,
});

/** Anthropic API keys start with sk-ant-. A quick shape check gives a clear message before any call. */
export const looksLikeKey = (key: string) => /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());

export function rememberKey(key: string, persist: boolean, stores: Stores = browser(), now = Date.now()) {
  memory = key.trim();
  stores.session?.setItem(NAME, memory);
  if (persist) stores.local?.setItem(NAME, JSON.stringify({ key: memory, savedAt: now }));
  else stores.local?.removeItem(NAME);
}

export function loadKey(stores: Stores = browser(), now = Date.now()): { key: string; remembered: boolean } | null {
  if (memory) return { key: memory, remembered: !!stores.local?.getItem(NAME) };
  const session = stores.session?.getItem(NAME);
  let saved: { key?: string; savedAt?: number } = {};
  try {
    saved = JSON.parse(stores.local?.getItem(NAME) ?? '{}');
  } catch {
    stores.local?.removeItem(NAME);
  }
  const fresh = typeof saved.key === 'string' && typeof saved.savedAt === 'number' && now - saved.savedAt < RUN_LIMITS.keyMemoryDays * 864e5;
  if (!fresh) stores.local?.removeItem(NAME);
  memory = session ?? (fresh ? saved.key! : null);
  return memory ? { key: memory, remembered: fresh } : null;
}

export function forgetKey(stores: Stores = browser()) {
  memory = null;
  stores.session?.removeItem(NAME);
  stores.local?.removeItem(NAME);
}
