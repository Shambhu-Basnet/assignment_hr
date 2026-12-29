import { useSyncExternalStore, type MouseEvent } from 'react';

// A few fixed routes do not justify a routing library.
const subscribe = (notify: () => void) => {
  window.addEventListener('popstate', notify);
  return () => window.removeEventListener('popstate', notify);
};

export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

export function navigate(href: string) {
  window.history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

/** Props for a real link that navigates without a page load. */
export const linkTo = (href: string) => ({
  href,
  onClick: (e: MouseEvent) => {
    // Leave "open in new tab" and similar to the browser.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  },
});
