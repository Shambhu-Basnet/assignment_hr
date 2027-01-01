import { useSyncExternalStore } from 'react';
import { Notice } from './Notice';

interface Toast {
  id: number;
  tone: 'good' | 'bad';
  message: string;
}

const SHOWN_MS = 5_000;
let lastId = 0;
let current: Toast | null = null;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  current = next;
  listeners.forEach((notify) => notify());
}

/** Reports the result of an action whose dialog or page has already gone. */
export function toast(message: string, tone: Toast['tone'] = 'good') {
  const id = ++lastId;
  set({ id, tone, message });
  setTimeout(() => {
    if (current?.id === id) set(null);
  }, SHOWN_MS);
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** Always mounted, because screen readers only announce changes to a region they know. */
export function Toaster() {
  const shown = useSyncExternalStore(subscribe, () => current);
  return (
    <div className="toaster" role="status">
      {shown && (
        <Notice key={shown.id} tone={shown.tone}>
          {shown.message}
        </Notice>
      )}
    </div>
  );
}
