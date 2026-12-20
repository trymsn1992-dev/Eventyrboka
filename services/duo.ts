import { useSyncExternalStore } from 'react';
import { duoBench } from './duoBench';

// The iPhone Duo is a book. Folded, its outer screen is the cover. Opened and
// held wide, the fold runs down the middle of the big screen like the spine
// of a book lying open. Only the iPhone Duo gets this: every other screen,
// other folding phones included, sees Magiboka exactly as before.
//
// 'none'    — not an iPhone Duo, or not sure: nothing changes.
// 'closed'  — an iPhone Duo, folded: the small outer screen.
// 'open'    — an iPhone Duo, opened and held wide: the book lies open.
// 'upright' — an iPhone Duo, opened but held upright. The fold then runs
//             across the screen, so the story is read as on any phone.
//
// A web page is not told which phone it is on, so it is worked out from the
// screen. Apple gives Safari's sizes on the iPhone Duo (WebKit, Safari 27.1):
// the big screen is 951 × 585–620 held wide and 669 × 867–902 upright; the
// outer screen is 382 × 580–618 upright and 594 × 368–406 on its side. No
// other iPhone gives a page more than about 440 on its short side. And every
// other iPhone's screen is long and narrow (at most 0.56 as wide as long),
// where both of the Duo's are close to 0.7.
export type Duo = 'none' | 'closed' | 'open' | 'upright';

const measure = (): Duo => {
  if (typeof window === 'undefined') return 'none';
  const bench = duoBench();
  if (!/iPhone/.test(bench?.userAgent ?? navigator.userAgent)) return 'none';
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!w || !h) return 'none';
  // The big screen, with the page alone on it.
  if (Math.min(w, h) >= 500) return w > h ? 'open' : 'upright';
  // The outer screen. (The big screen shared with another window is read as
  // usual: its screen is far wider than the outer one.)
  const screenWidth = bench?.screen.width ?? window.screen.width;
  const screenHeight = bench?.screen.height ?? window.screen.height;
  const short = Math.min(screenWidth, screenHeight);
  const long = Math.max(screenWidth, screenHeight);
  if (short && long && short / long >= 0.62 && short < 560) return 'closed';
  return 'none';
};

let current: Duo = 'none';
const listeners = new Set<() => void>();

const apply = () => {
  const next = measure();
  // The classes are what the `bk:`, `duo:` and `duoup:` styles in index.html
  // listen to.
  const root = document.documentElement;
  root.classList.toggle('duo-open', next === 'open');
  root.classList.toggle('duo-closed', next === 'closed');
  root.classList.toggle('duo-upright', next === 'upright');
  if (next === current) return;
  current = next;
  listeners.forEach(listener => listener());
};

if (typeof window !== 'undefined') {
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
  // The first version remembered that a phone had been seen open.
  try {
    localStorage.removeItem('magiboka_brett');
  } catch {
    // Private mode: nothing was stored.
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const currentDuo = (): Duo => current;

export const useDuo = (): Duo => useSyncExternalStore(subscribe, currentDuo, () => 'none' as Duo);

// On the open book a page is turned with «Bla om», or by folding the phone
// shut and opening it again. Under «Bla om» it says so («eller lukk og åpne
// mobilen») the first few times, and no more once a page has been turned
// that way.
const TURN_HINT = 'magiboka_duo_bla';
const TURN_HINT_TIMES = 3;

export const turnHintWanted = (): boolean => {
  try {
    const seen = localStorage.getItem(TURN_HINT);
    return seen !== 'brukt' && Number(seen ?? 0) < TURN_HINT_TIMES;
  } catch {
    return true;
  }
};

export const noteTurnHint = (): void => {
  try {
    const seen = localStorage.getItem(TURN_HINT);
    if (seen !== 'brukt') localStorage.setItem(TURN_HINT, String(Number(seen ?? 0) + 1));
  } catch {
    // Private mode: the hint is shown each time.
  }
};

export const noteFoldTurn = (): void => {
  try {
    localStorage.setItem(TURN_HINT, 'brukt');
  } catch {
    // Private mode.
  }
};
