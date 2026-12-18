import { useSyncExternalStore } from 'react';

// A phone that folds (iPhone Duo and its like) is a book: closed, it shows the
// cover on its small outer screen; opened, the story lies as a spread across
// the big inner screen.
//
// 'none'   — an ordinary screen; nothing changes.
// 'closed' — a folding phone, folded. The story waits behind its cover.
// 'open'   — a folding phone, opened. The book lies open.
//
// A web page is not told that a phone folds, so it is worked out from the
// screen: a phone whose screen is suddenly wide and nearly square has been
// opened. A folded one looks like any other phone, so that this browser has
// been seen opened is remembered; only then does a narrow screen mean 'closed'.
export type Fold = 'none' | 'closed' | 'open';

const KEY = 'magiboka_brett';

const known = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const remember = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Private mode: it is found out again the next time the phone is opened.
  }
};

const isPhone = (): boolean => /iPhone|Android.+Mobile/.test(navigator.userAgent);

const measure = (): Fold => {
  if (typeof window === 'undefined') return 'none';
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!w || !h) return 'none';
  // Browsers that do tell: the page spans two screen halves side by side.
  const twoHalves = window.matchMedia('(horizontal-viewport-segments: 2)').matches;
  // Wider than any phone held upright, and far from as oblong as one on its side.
  const wideAndSquare = w >= 560 && w / h >= 0.65 && w / h <= 1.5;
  const before = known();
  if (twoHalves || (wideAndSquare && (isPhone() || before))) {
    if (!before) remember();
    return 'open';
  }
  if (before && w < 520) return 'closed';
  return 'none';
};

let current: Fold = 'none';
const listeners = new Set<() => void>();

const apply = () => {
  const next = measure();
  // The classes are what the `bk:` and `fold:` styles in index.html listen to.
  const root = document.documentElement;
  root.classList.toggle('fold-open', next === 'open');
  root.classList.toggle('fold-closed', next === 'closed');
  if (next === current) return;
  current = next;
  listeners.forEach(listener => listener());
};

if (typeof window !== 'undefined') {
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const currentFold = (): Fold => current;

export const useFold = (): Fold => useSyncExternalStore(subscribe, currentFold, () => 'none' as Fold);
