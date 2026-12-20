// The iPhone Duo test bench (duo.html, served by the dev server only).
//
// The bench shows Magiboka inside a drawn iPhone Duo. It tells the page which
// phone and which screen it is on, and it stands in for the server with
// made-up stories, so the whole book can be tried without a phone or Gemini.
// Outside the dev server none of this exists: the build drops it.

export interface DuoBench {
  userAgent: string;
  // The whole screen the page is on, as `window.screen` gives it.
  screen: { width: number; height: number };
  fetch?: typeof fetch;
}

const DEV = (import.meta as unknown as { env: { DEV: boolean } }).env.DEV;

export const duoBench = (): DuoBench | null => {
  if (!DEV || typeof window === 'undefined' || window.parent === window) return null;
  try {
    return (window.parent as unknown as { __duoBench?: DuoBench }).__duoBench ?? null;
  } catch {
    // Shown inside a page from somewhere else: that is no bench.
    return null;
  }
};

if (DEV) {
  const bench = duoBench();
  if (bench?.fetch) window.fetch = bench.fetch;
}
