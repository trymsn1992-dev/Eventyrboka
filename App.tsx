import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { SetupScreen } from './components/SetupScreen';
import { BookPage } from './components/BookPage';
import { ProfileScreen, SaveState } from './components/ProfileScreen';
import { PlanScreen } from './components/PlanScreen';
import { StoryMagic, heroPicture, heroShortName } from './components/StoryMagic';
import { PrintDialog } from './components/PrintDialog';
import { PrintBook } from './components/PrintBook';
import { LoginBenefits, WishPanel, niceDate } from './components/Wishes';
import { ProfileMenu } from './components/ProfileMenu';
import { StoryOptions, StorySegment, Choice, SavedStory, StoryPlan, SideCharacter, METAPHORS, DEFAULT_ART_STYLE, DURATIONS, PLAN_NAMES, TOTAL_PAGES, WISHES_PER_WEEK, wishCount, wishTotal } from './types';
import { loadOwnHero } from './services/hero';
import { buyReadAloud, generateCharacterSheet, generateIllustration, generateOpener, generatePage, setReadAloudAccess } from './services/geminiService';
import {
  AccountStatus,
  buyWishes,
  cancelSubscription,
  chooseFreePlan,
  confirmPayment,
  keepPaymentReturn,
  subscribe,
  takePaymentReturn,
  takeStoryOrder,
  deleteStory as deleteStoryAccount,
  fetchStatus,
  forgetShareLink,
  initialStatus,
  loadLocalPreferences,
  loadStories,
  logout,
  pendingShareLink,
  redeemShareLink,
  rememberPreferences,
  rememberStatus,
  saveStory as saveStoryAccount,
  SetupPreferences,
} from './services/account';
import { PendingStory, savePendingStory, takePendingStory } from './services/guestStory';
import {
  insightBegin,
  insightError,
  insightLoggedIn,
  insightPage,
  insightResume,
  insightSaved,
  insightStarted,
  insightStartFailed,
  insightStop,
  insightWall,
  insightWho,
} from './services/insight';
import { logEvent, logStoryStarted } from './services/analytics';
import { currentDuo, noteFoldTurn, noteTurnHint, turnHintWanted, useDuo } from './services/duo';
import { DuoBook } from './components/DuoBook';
import { AlertCircle, CheckCircle2, Loader2, MessageSquare, Sun, Moon } from 'lucide-react';

const FEEDBACK_URL = 'https://grinas.typeform.com/to/sFjrTX2j';

const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
};

// Build time and commit, filled in by vite.config.ts.
declare const __APP_VERSION__: string;

const App: React.FC = () => {
  const [view, setView] = useState<'setup' | 'reading' | 'profile' | 'plan' | 'bok'>('setup');
  // The picks for the book being made with «Lag til print».
  const [printOptions, setPrintOptions] = useState<StoryOptions | null>(null);
  const [options, setOptions] = useState<StoryOptions | null>(null);
  const [plan, setPlan] = useState<StoryPlan | null>(null);
  const [segments, setSegments] = useState<StorySegment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedStories, setSavedStories] = useState<SavedStory[]>([]);
  // The page on screen. `segments` is the path the reader has taken.
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  // What the reader picked on each page (page index -> choice index, -1 for
  // "Avslutt historien"). Folded into the segments when the story is saved.
  const [chosenByPage, setChosenByPage] = useState<Record<number, number>>({});
  // Shared by every page of the current story: the seed every page is
  // written with, and the premise (the problem the story is about).
  const [storyMeta, setStoryMeta] = useState<{ seed: number; premise: string } | null>(null);
  // Label of the choice whose page is still being written, if any.
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  // Set while re-reading a saved story, so saving again updates that story
  // (same id, same stored illustrations) instead of making a copy.
  const [loadedStory, setLoadedStory] = useState<{ id: string; createdAt: number } | null>(null);
  // What gives the story on screen read-aloud: the pass it got when a wish
  // was spent on it, or the ticket of a «Magihistorie» from before wishes.
  // Both are saved with the story.
  type ReadAccess = { pass?: string; legacyTicket?: string };
  const [readAccess, setReadAccess] = useState<ReadAccess | null>(null);
  const applyReadAccess = (seed: number | null, access: ReadAccess | null) => {
    const has = access && (access.pass || access.legacyTicket) ? access : null;
    setReadAloudAccess(seed !== null && has ? { storyKey: String(seed), ...has } : null);
    setReadAccess(has);
  };
  // What a book made with «Lag til print» carries besides its pages: that it
  // has no choices, its title and who it is for. Kept while it is on screen,
  // so saving it again doesn't lose them.
  type BookExtras = Pick<SavedStory, 'linear' | 'title' | 'dedication'>;
  const [bookExtras, setBookExtras] = useState<BookExtras | null>(null);
  // The panel about the wishes (how many, what they cost, buy more).
  const [wishPanel, setWishPanel] = useState(false);
  const openWishes = () => {
    setWishPanel(true);
    logEvent('Ønsker åpnet');
  };
  // "Log in to save the story", shown when a guest presses save.
  const [loginGate, setLoginGate] = useState(false);
  const [leavingForLogin, setLeavingForLogin] = useState(false);
  // A good-news message (the red one is `error`).
  const [notice, setNotice] = useState<string | null>(null);
  // A share link for Prinsen was opened, and is waiting for a login.
  const [linkWaiting, setLinkWaiting] = useState(false);

  // Theme state. Dark unless the visitor has chosen light: the `dark` class
  // is set by an inline script in index.html before React
  // mounts, so the page doesn't flash the wrong background on cold load.
  // We mirror that into React state here so the toggle button can flip it.
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });
  const toggleTheme = () => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('magiboka_theme', next);
      } catch {
        // localStorage blocked in private mode — the class is still set,
        // the preference just won't survive reload. Fine for this session.
      }
      return next;
    });
  };

  // Account state. Drives the header login/logout UI and decides whether
  // story reads/writes go to Supabase or stay in the browser.
  const [account, setAccount] = useState<AccountStatus>(initialStatus());

  // The choices remembered between visits: age, reading length and drawing
  // style. They start from this browser's copy; the account's copy arrives a
  // moment later and wins — except for what was changed on this visit.
  const [prefs, setPrefs] = useState<SetupPreferences>(() => loadLocalPreferences());
  const prefsRef = useRef(prefs);
  const touchedPrefs = useRef(new Set<string>());
  // Whether an age was saved before this visit. Until one is, the setup
  // screen asks for it; afterwards it is changed on Min side.
  const [ageKnown, setAgeKnown] = useState(() => Boolean(loadLocalPreferences().ageGroup));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const saveSeq = useRef(0);

  const applyPrefs = (next: SetupPreferences) => {
    prefsRef.current = next;
    setPrefs(next);
  };

  // Change one or more of the choices: saved at once, here and on the account.
  const updatePrefs = (patch: SetupPreferences) => {
    Object.keys(patch).forEach(k => touchedPrefs.current.add(k));
    const next = { ...prefsRef.current, ...patch };
    applyPrefs(next);
    setAccount(prev => ({ ...prev, valg: next }));
    const seq = ++saveSeq.current;
    void rememberPreferences(next, account.innlogget).then(result => {
      if (saveSeq.current === seq) setSaveState(result);
    });
  };

  // Hide feedback banner + header on scroll down, reveal on scroll up.
  // Keeps the illustration prominent while reading, without permanently
  // losing access to the logo (restart) or feedback link.
  const [chromeVisible, setChromeVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  useEffect(() => {
    const SHOW_THRESHOLD = 50;
    const DELTA = 6;
    const handleScroll = () => {
      const y = window.scrollY;
      const last = lastScrollYRef.current;
      if (y < SHOW_THRESHOLD) {
        setChromeVisible(true);
      } else if (y > last + DELTA) {
        setChromeVisible(false);
      } else if (y < last - DELTA) {
        setChromeVisible(true);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Ask the server who we are. On success we also reload the story list,
  // because logged-in users read from Supabase while guests read from
  // IndexedDB, and we don't know which until the status lands.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let status = await fetchStatus();
      if (cancelled) return;
      insightWho(!status.innlogget ? 'gjest' : status.plan === 'pro' ? 'prinsen' : 'askeladden');
      // A share link for Prinsen opened in this browser: use it now if
      // logged in, otherwise ask for a login.
      const link = pendingShareLink();
      if (link && status.plan === 'pro') {
        forgetShareLink();
      } else if (link) {
        const result = await redeemShareLink(link);
        if (cancelled) return;
        if (result === 'ok') {
          forgetShareLink();
          status = await fetchStatus();
          if (cancelled) return;
          setNotice(
            status.giftUntil
              ? `Velkommen! Du er ${PLAN_NAMES.pro} til og med ${niceDate(status.giftUntil)}.`
              : `Velkommen! Du er ${PLAN_NAMES.pro}.`
          );
          logEvent('Prinsen-lenke brukt');
        } else if (result === 'login') {
          setLinkWaiting(true);
        } else if (result === 'wrong') {
          forgetShareLink();
          setError('Lenken virker ikke lenger.');
        }
      }
      // Back from paying with Vipps: ask how it went.
      const back = takePaymentReturn();
      let startNow: ReturnType<typeof takeStoryOrder> = null;
      if (back) {
        setNotice('Sjekker betalingen …');
        const result = await confirmPayment(back);
        if (cancelled) return;
        const order = back.kind === 'kjop' ? takeStoryOrder() : null;
        if (result.status === 'paid') {
          status = await fetchStatus();
          if (cancelled) return;
          const mine = result.mine && status.innlogget;
          if (back.kind === 'avtale') {
            setNotice(
              mine
                ? `Velkommen! Du er ${PLAN_NAMES.pro} nå.`
                : `Abonnementet er i gang. Logg inn med Vipps her for å bruke ${PLAN_NAMES.pro}.`
            );
            logEvent('Prinsen kjøpt');
          } else {
            if (mine && order) startNow = order;
            setNotice(
              !mine
                ? 'Betalingen er registrert. Logg inn med Vipps her for å bruke ønskene.'
                : order
                  ? 'Takk for kjøpet! Historien lages nå.'
                  : `Takk for kjøpet! Du har fått ${wishCount(result.count)}.`
            );
            logEvent('Historie kjøpt', { type: 'Ønske', antall: result.count });
          }
        } else if (result.status === 'cancelled') {
          setNotice(null);
          setError('Betalingen ble avbrutt. Ingenting er trukket.');
          logEvent('Kjøp avbrutt', { type: back.kind === 'avtale' ? PLAN_NAMES.pro : 'Ønske' });
        } else {
          keepPaymentReturn(back);
          setNotice(null);
          setError(
            'Vi fikk ikke bekreftet betalingen ennå. Last siden på nytt om litt. Er det betalt, går ingenting tapt.'
          );
        }
      }
      setAccount(status);
      if (startNow) void handleStartStory(startNow.options, status.plan === 'pro');
      // Back from logging in halfway through a story: open it again.
      const pending = takePendingStory();
      if (pending && !startNow) restorePendingStory(pending, status.innlogget);
      const fromAccount = Object.fromEntries(
        Object.entries(status.valg).filter(([k]) => !touchedPrefs.current.has(k))
      ) as SetupPreferences;
      applyPrefs({ ...prefsRef.current, ...fromAccount });
      if (status.valg.ageGroup) setAgeKnown(true);
      try {
        const stories = await loadStories(status.innlogget);
        if (!cancelled) setSavedStories(stories);
      } catch (e) {
        console.error('Failed to load stories', e);
        if (!cancelled) setError('Kunne ikke laste lagrede historier.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Show a short confirmation when the user comes back from Vipps.
  // ?vipps=ok / ?vipps=feil / ?vipps=avbrutt are set by /api/vipps/tilbake.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // Vipps links here from the Prinsen agreement in the app.
    const toPlan = params.get('side') === 'plan';
    if (toPlan) setView('plan');
    const code = params.get('vipps');
    if (!code && !toPlan) return;
    const message: Record<string, string> = {
      ok: 'Du er logget inn.',
      avbrutt: 'Vipps-innloggingen ble avbrutt.',
      feil: 'Vipps-innloggingen feilet. Prøv igjen.',
      'ikke-klar': 'Vipps-innlogging er ikke satt opp ennå.',
      oppdater: 'Du må oppdatere Vipps-appen for å logge inn.',
    };
    const msg = code ? message[code] : undefined;
    if (msg && code !== 'ok') setError(msg);
    params.delete('vipps');
    params.delete('side');
    const url =
      window.location.pathname +
      (params.toString() ? `?${params.toString()}` : '') +
      window.location.hash;
    window.history.replaceState(null, '', url);
  }, []);

  const handleLogout = async () => {
    await logout();
    setAccount({
      ...account,
      innlogget: false,
      fornavn: '',
      valg: {},
      plan: null,
      wishes: null,
      subscription: null,
      giftUntil: null,
    });
    setNotice(null);
    setView('setup');
    // After sign-out, the user sees their local IndexedDB stories again.
    try {
      const stories = await loadStories(false);
      setSavedStories(stories);
    } catch {
      setSavedStories([]);
    }
  };

  // ---- Story flow ---------------------------------------------------------
  //
  // Page 1 comes from /api/opener (fast). From then on, whenever the reader is
  // on the last page of the path, BOTH possible next pages are written in the
  // background (/api/side, one per choice), each knowing exactly what was
  // chosen. Tapping a choice turns the page at once if it's ready, otherwise
  // "Neste side blir til…" shows until it is. Only the page the reader
  // actually lands on gets an illustration.
  //
  // A story can be made and read to the end without a login. Saving it asks
  // for one: the story waits in the browser meanwhile
  // (services/guestStory.ts) and is saved when the reader is back.

  // Bumped for every new story, load and restart; async results that belong
  // to an older run are dropped.
  const runRef = useRef(0);
  // Character sheet for the current story. Made up front for new stories,
  // lazily for saved ones (only needed if the reader takes a new branch).
  const sheetRef = useRef<Promise<string | undefined> | null>(null);
  // The same sheet once it has arrived, so it can follow the story to Vipps and back.
  const sheetValue = useRef<string | undefined>(undefined);
  // True once the sheet is done (or failed): the second of the three dots
  // shown while a picture is drawn (components/IllustrationLoader.tsx).
  const [heroReady, setHeroReady] = useState(false);
  // Next-page requests, keyed by run + branch point + choice.
  const branchCache = useRef(new Map<string, Promise<StorySegment>>());

  const resetFlow = () => {
    runRef.current += 1;
    branchCache.current.clear();
    sheetRef.current = null;
    sheetValue.current = undefined;
    setHeroReady(false);
    setWaitingFor(null);
    setPrinting(null);
    setLoginGate(false);
    applyReadAccess(null, null);
    setBookExtras(null);
  };

  const getSheet = (opts: StoryOptions) => {
    if (!sheetRef.current) {
      const run = runRef.current;
      // A hero made from a photo already has its sheet, drawn from the photo
      // (services/hero.ts). It is drawn again from the description if the
      // story uses another drawing style, or is re-read on another device.
      const own = opts.heroToken ? loadOwnHero() : null;
      const ready =
        own && own.token === opts.heroToken && own.artStyle === (opts.artStyle ?? DEFAULT_ART_STYLE)
          ? own.sheet
          : null;
      sheetRef.current = (ready
        ? Promise.resolve<string | undefined>(ready)
        : generateCharacterSheet(opts.character, opts.artStyle, opts.heroToken)
      ).then(sheet => {
        if (runRef.current === run) {
          sheetValue.current = sheet;
          setHeroReady(true);
        }
        return sheet;
      });
    }
    return sheetRef.current;
  };

  // Keep the story in the browser, then go to Vipps.
  const loginFromStory = async () => {
    if (leavingForLogin) return;
    setLeavingForLogin(true);
    logEvent('Vipps-innlogging klikket');
    insightWall('klikket');
    if (options && storyMeta && segments.length > 0) {
      await savePendingStory({
        options,
        segments,
        chosenByPage,
        seed: storyMeta.seed,
        premise: storyMeta.premise,
        pageIndex: currentPageIndex,
        sheet: sheetValue.current,
      });
    }
    window.location.href = '/api/vipps/start';
  };

  // Every named side character along the path up to and including page `upTo`.
  const sideCharactersAlong = (segs: StorySegment[], upTo: number): SideCharacter[] => {
    const seen = new Map<string, SideCharacter>();
    const add = (s: SideCharacter) => {
      const key = s.name.toLowerCase();
      if (!seen.has(key)) seen.set(key, s);
    };
    (plan?.sideCharacters ?? []).forEach(add);
    segs.slice(0, upTo + 1).forEach(seg => (seg.sideCharacters ?? []).forEach(add));
    return [...seen.values()];
  };

  // The image endpoint takes at most 3 side characters: send the ones this
  // page mentions, falling back to the first few.
  const sideCharactersFor = (segment: StorySegment, all: SideCharacter[]) => {
    const haystack = `${segment.illustrationPrompt ?? ''} ${segment.text}`.toLowerCase();
    const named = all.filter(s => haystack.includes(s.name.toLowerCase()));
    return (named.length ? named : all).slice(0, 3);
  };

  // Fetches the illustration for page `index` and attaches it when it lands —
  // unless the reader has since started another story or taken another branch.
  const attachIllustrationAt = async (
    index: number,
    segment: StorySegment,
    opts: StoryOptions,
    sideCharacters: SideCharacter[]
  ) => {
    const run = runRef.current;
    const sheet = await getSheet(opts);
    const image = await generateIllustration(
      segment,
      opts,
      sideCharactersFor(segment, sideCharacters),
      sheet
    );
    // A picture that never came counts as an error in the story.
    if (!image && segment.illustrationPrompt && runRef.current === run) insightError();
    if (!image || runRef.current !== run) return;
    setSegments(prev => {
      if (prev[index]?.text !== segment.text) return prev;
      const next = [...prev];
      next[index] = { ...next[index], imageBase64: image };
      return next;
    });
  };

  // Starts (or reuses) the request for the page behind choice `choiceIdx` on
  // page `i`. choiceIdx -1 is the grown-up's "end the story on the next page".
  const requestBranch = (
    segs: StorySegment[],
    chosen: Record<number, number>,
    i: number,
    choiceIdx: number
  ): Promise<StorySegment> => {
    const key = `${runRef.current}|${i}|${choiceIdx}|${segs[i].text}`;
    const cached = branchCache.current.get(key);
    if (cached) return cached;
    if (!options || !storyMeta) return Promise.reject(new Error('Ingen historie å fortsette.'));
    const path = segs.slice(0, i + 1).map((s, j) => {
      const c = j === i ? choiceIdx : chosen[j];
      return { text: s.text, choice: c !== undefined && c >= 0 ? s.choices[c] : undefined };
    });
    const promise = generatePage({
      options,
      seed: storyMeta.seed,
      premise: storyMeta.premise,
      path,
      sideCharacters: sideCharactersAlong(segs, i),
      forceEnding: choiceIdx === -1,
    });
    branchCache.current.set(key, promise);
    // Forget a failed request, so tapping again retries it.
    promise.catch(() => {
      if (branchCache.current.get(key) === promise) branchCache.current.delete(key);
    });
    return promise;
  };

  // While the reader is on the last page of the path, write both next pages.
  useEffect(() => {
    if (view !== 'reading') return;
    const i = currentPageIndex;
    const seg = segments[i];
    if (!seg || seg.isEnding || i !== segments.length - 1) return;
    seg.choices.forEach((_, k) => {
      requestBranch(segments, chosenByPage, i, k).catch(() => undefined);
    });
    // requestBranch is recreated every render; the cache makes repeats free.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, currentPageIndex, segments, chosenByPage, storyMeta, options]);

  // Turn to the page behind `choiceIdx` on page `i`, waiting for it if needed.
  const goToBranch = async (i: number, choiceIdx: number, label: string) => {
    if (!options) return;
    const run = runRef.current;
    const segs = segments.slice(0, i + 1);
    const chosen: Record<number, number> = {};
    for (let j = 0; j < i; j++) {
      if (chosenByPage[j] !== undefined) chosen[j] = chosenByPage[j];
    }
    chosen[i] = choiceIdx;
    setWaitingFor(label);
    setError(null);
    const tappedAt = Date.now();
    const hadImage = Boolean(segments[i]?.imageBase64);
    try {
      const next = await requestBranch(segs, chosen, i, choiceIdx);
      if (runRef.current !== run) return;
      setSegments(prev => [...prev.slice(0, i + 1), next]);
      setChosenByPage(chosen);
      setCurrentPageIndex(i + 1);
      logEvent('Side lest', { side: i + 2 });
      if (next.isEnding) logEvent('Eventyr ferdig', { sider: i + 2, avsluttetTidlig: choiceIdx === -1 });
      insightPage(
        i + 2,
        Array.from({ length: i + 1 }, (_, j) => chosen[j] ?? 0),
        next.isEnding,
        choiceIdx === -1,
        Date.now() - tappedAt,
        hadImage
      );
      void attachIllustrationAt(i + 1, next, options, sideCharactersAlong([...segs, next], i + 1));
    } catch (err) {
      if (runRef.current !== run) return;
      const msg = err instanceof Error ? err.message : '';
      insightError();
      setError(msg || 'Klarte ikke å lage neste side. Prøv igjen.');
    } finally {
      if (runRef.current === run) setWaitingFor(null);
    }
  };

  // The wishes on screen, kept in step with what the server just spent:
  // the week's first, then bought ones. The server's own count arrives with
  // the next /api/meg.
  const spendLocal = (count: number) => {
    setAccount(prev => {
      if (!prev.wishes || count < 1) return prev;
      const fromWeek = Math.min(count, prev.wishes.week);
      const next = {
        ...prev,
        wishes: {
          ...prev.wishes,
          week: prev.wishes.week - fromWeek,
          bought: Math.max(0, prev.wishes.bought - (count - fromWeek)),
        },
      };
      rememberStatus(next);
      return next;
    });
  };
  // Ask the server again how many wishes there are (after something failed).
  const refreshWishes = async () => {
    const status = await fetchStatus();
    setAccount(prev => ({ ...prev, wishes: status.wishes, guestUsed: status.guestUsed }));
  };

  // `pro`: given when the account state on screen may not have landed yet.
  const handleStartStory = async (
    selectedOptions: StoryOptions,
    pro = account.plan === 'pro'
  ) => {
    resetFlow();
    const run = runRef.current;
    setOptions(selectedOptions);
    setPlan(null);
    setStoryMeta(null);
    setSegments([]);
    setCurrentPageIndex(0);
    setChosenByPage({});
    setLoadedStory(null);
    setIsLoading(true);
    setError(null);
    const seed = Math.floor(Math.random() * 1_000_000_000);
    // A story with something the family made themselves: its own hero or moral.
    const ownThings =
      Boolean(selectedOptions.heroToken) || !METAPHORS.includes(selectedOptions.metaphor);
    try {
      // Start the character sheet now so it's ready for page 1's picture.
      void getSheet(selectedOptions);
      insightBegin(selectedOptions, ownThings);
      const { segment: opener, premise, guest, wishes: spent, bought } =
        await generateOpener(selectedOptions, seed);
      if (runRef.current !== run) return;
      logStoryStarted(selectedOptions);
      logEvent('Historietype', { type: ownThings ? 'Magi' : 'Vanlig' });
      insightStarted({
        who: guest ? 'gjest' : pro ? 'prinsen' : 'askeladden',
        bought: Boolean(bought),
      });
      if (guest) {
        // The one story without a login is made.
        setAccount(prev => {
          const next = { ...prev, guestUsed: true };
          rememberStatus(next);
          return next;
        });
      } else {
        spendLocal(spent);
      }
      setStoryMeta({ seed, premise });
      setSegments([opener]);
      setView('reading');
      setIsLoading(false);
      void attachIllustrationAt(0, opener, selectedOptions, opener.sideCharacters ?? []);
    } catch (err) {
      if (runRef.current !== run) return;
      const msg = err instanceof Error ? err.message : "";
      setError(msg || "Beklager, vi klarte ikke å starte historien. Prøv igjen om et minutt.");
      logEvent('Oppstart feilet');
      insightStartFailed(msg);
      setIsLoading(false);
      // The wishes were given back (or there weren't enough): show the real count.
      void refreshWishes();
    }
  };

  // «Lag til print»: the whole book at once (components/PrintBook.tsx).
  const handleStartPrintBook = (selectedOptions: StoryOptions) => {
    resetFlow();
    insightStop();
    setPrintOptions(selectedOptions);
    setError(null);
    setView('bok');
    window.scrollTo({ top: 0 });
  };

  // Turn from page `i` to the page behind its choice `k`.
  const goTo = (i: number, k: number, label: string) => {
    // Re-reading a saved story along the same path — or a story saved before
    // choices mattered, where every choice led to the same page: just turn.
    const prior = chosenByPage[i];
    if (segments[i + 1] && (prior === k || prior === undefined)) {
      setChosenByPage(prev => ({ ...prev, [i]: k }));
      setCurrentPageIndex(i + 1);
      return;
    }
    void goToBranch(i, k, label);
  };

  const handleChoice = (choice: Choice) => {
    const i = currentPageIndex;
    const seg = segments[i];
    const k = seg ? seg.choices.indexOf(choice) : -1;
    if (!seg || k < 0 || waitingFor) return;
    // The open book on an iPhone Duo: the choice is made, and then the page
    // is turned (below).
    if (duoPicks) {
      pickOnDuo(i, k, choice.text);
      return;
    }
    goTo(i, k, choice.text);
  };

  // Parent escape hatch: the next page becomes the ending.
  const handleWrapUp = () => {
    const i = currentPageIndex;
    if (!segments[i] || waitingFor) return;
    if (segments[i + 1]?.isEnding && chosenByPage[i] === -1) {
      setCurrentPageIndex(i + 1);
      return;
    }
    void goToBranch(i, -1, 'Avslutt historien');
  };

  // Open the story that was waiting while the reader logged in.
  const restorePendingStory = (pending: PendingStory, innlogget: boolean) => {
    resetFlow();
    if (pending.sheet) {
      sheetRef.current = Promise.resolve(pending.sheet);
      sheetValue.current = pending.sheet;
      setHeroReady(true);
    }
    setOptions(pending.options);
    setPlan(null);
    setStoryMeta({ seed: pending.seed, premise: pending.premise });
    setSegments(pending.segments);
    setChosenByPage(pending.chosenByPage);
    setCurrentPageIndex(pending.pageIndex);
    setLoadedStory(pending.purchase ? pending.saved ?? null : null);
    applyReadAccess(pending.seed, {
      pass: pending.readAloudPass,
      legacyTicket: pending.personalTicket,
    });
    setView('reading');
    insightResume();
    // Logged in to save it: save it now. Saving again later (when a picture
    // has landed) updates the same story. (Back from buying wishes, the story
    // is just opened again.)
    if (innlogget && !pending.purchase) {
      insightLoggedIn();
      const saved = { id: generateId(), createdAt: Date.now() };
      setLoadedStory(saved);
      void storeStory(
        {
          ...saved,
          options: pending.options,
          segments: pending.segments.map((s, i) =>
            pending.chosenByPage[i] !== undefined ? { ...s, chosenIndex: pending.chosenByPage[i] } : s
          ),
          premise: pending.premise,
          seed: pending.seed,
        },
        true
      ).then(ok => {
        if (ok) setNotice('Eventyret er lagret. Du finner det på Min side.');
      });
    }
    // A picture that hadn't arrived when the reader left is drawn now.
    const page = pending.segments[pending.pageIndex];
    if (page && !page.imageBase64) {
      const seen = new Map<string, SideCharacter>();
      pending.segments
        .slice(0, pending.pageIndex + 1)
        .forEach(seg => (seg.sideCharacters ?? []).forEach(s => {
          if (!seen.has(s.name.toLowerCase())) seen.set(s.name.toLowerCase(), s);
        }));
      void attachIllustrationAt(pending.pageIndex, page, pending.options, [...seen.values()]);
    }
  };

  const handleRestart = () => {
    resetFlow();
    insightStop();
    setSegments([]);
    setOptions(null);
    setPlan(null);
    setStoryMeta(null);
    setCurrentPageIndex(0);
    setChosenByPage({});
    setLoadedStory(null);
    setView('setup');
    setError(null);
  };

  // Askeladden or Prinsen.
  const isPro = account.plan === 'pro';
  // Who is reading, for the insight events.
  useEffect(() => {
    insightWho(!account.innlogget ? 'gjest' : account.plan === 'pro' ? 'prinsen' : 'askeladden');
  }, [account.innlogget, account.plan]);
  const openPlan = () => {
    resetFlow();
    setView('plan');
    setError(null);
    logEvent('Plansiden åpnet');
    window.scrollTo({ top: 0 });
  };
  const applyPlan = (plan: 'gratis' | 'pro') => {
    setAccount(prev => {
      const next = { ...prev, plan };
      rememberStatus(next);
      return next;
    });
    logEvent('Plan valgt', { plan });
    setView('setup');
    window.scrollTo({ top: 0 });
  };
  // Buy the wishes a story is short of with Vipps; the story is made when
  // the buyer comes back.
  const [leavingToPay, setLeavingToPay] = useState(false);
  const handleBuyStory = async (selectedOptions: StoryOptions, count: number) => {
    if (leavingToPay) return;
    setLeavingToPay(true);
    setError(null);
    logEvent('Kjøp startet', { type: 'Ønske', antall: count });
    try {
      await buyWishes(count, { options: selectedOptions });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Noe gikk galt. Prøv igjen om litt.');
      setLeavingToPay(false);
    }
  };
  // Buy wishes from the panel. Resolves to an error message if it failed. A
  // story on screen waits in the browser and is opened again afterwards.
  const handleBuyWishes = async (count: number): Promise<string | null> => {
    logEvent('Kjøp startet', { type: 'Ønske', antall: count });
    try {
      if (view === 'reading' && options && storyMeta && segments.length > 0) {
        await savePendingStory({
          options,
          segments,
          chosenByPage,
          seed: storyMeta.seed,
          premise: storyMeta.premise,
          pageIndex: currentPageIndex,
          sheet: sheetValue.current,
          purchase: true,
          saved: loadedStory ?? undefined,
          readAloudPass: readAccess?.pass,
          personalTicket: readAccess?.legacyTicket,
        });
      }
      await buyWishes(count);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Noe gikk galt. Prøv igjen om litt.';
    }
  };
  // Prinsen: approve the agreement in Vipps. Resolves to an error message.
  const handleSubscribe = async (): Promise<string | null> => {
    logEvent('Prinsen-kjøp startet');
    try {
      await subscribe();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Noe gikk galt. Prøv igjen om litt.';
    }
  };
  const handleCancelSubscription = async (): Promise<string | null> => {
    try {
      const paidUntil = await cancelSubscription();
      setAccount(prev => {
        const next = { ...prev, subscription: { status: 'stoppet' as const, paidUntil } };
        rememberStatus(next);
        return next;
      });
      logEvent('Prinsen sagt opp');
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Noe gikk galt. Prøv igjen om litt.';
    }
  };
  const handleChooseFree = async (): Promise<boolean> => {
    const ok = await chooseFreePlan();
    if (ok) applyPlan('gratis');
    return ok;
  };

  // Min side: saved stories and the remembered choices.
  const openProfile = () => {
    resetFlow();
    setSaveState('idle');
    setView('profile');
    logEvent('Min side åpnet');
    setError(null);
    window.scrollTo({ top: 0 });
  };

  const storeStory = async (newStory: SavedStory, innlogget: boolean): Promise<boolean> => {
    try {
      const ok = await saveStoryAccount(newStory, innlogget);
      if (!ok) throw new Error('save-failed');
      logEvent('Eventyr lagret', { innlogget });
      insightSaved();
      setSavedStories(prev =>
        prev.some(s => s.id === newStory.id)
          ? prev.map(s => (s.id === newStory.id ? newStory : s))
          : [newStory, ...prev]
      );
      return true;
    } catch (e) {
      console.error("Save error:", e);
      setError(innlogget
        ? "Kunne ikke lagre eventyret til kontoen din. Prøv igjen om litt."
        : "Kunne ikke lagre eventyret. Det kan hende disken er full.");
      return false;
    }
  };

  // The story on screen, printed as a little book (components/PrintDialog.tsx).
  // Needs neither a login nor a saved story.
  const [printing, setPrinting] = useState<SavedStory | null>(null);
  const handlePrintStory = () => {
    if (!options || segments.length === 0) return;
    logEvent('Utskrift åpnet', { fra: 'siste side' });
    setPrinting({
      id: loadedStory?.id ?? generateId(),
      createdAt: loadedStory?.createdAt ?? Date.now(),
      options,
      segments,
      ...(bookExtras ?? {}),
    });
  };

  // The story on screen as it is saved. `pass`: the read-aloud pass, when it
  // was bought a moment ago and hasn't reached the state yet.
  const buildStory = (pass = readAccess?.pass): SavedStory | null =>
    !options || segments.length === 0
      ? null
      : {
          id: loadedStory?.id ?? generateId(),
          createdAt: loadedStory?.createdAt ?? Date.now(),
          options: options,
          segments: segments.map((s, i) =>
            chosenByPage[i] !== undefined ? { ...s, chosenIndex: chosenByPage[i] } : s
          ),
          plan: plan ?? undefined,
          premise: storyMeta?.premise,
          seed: storyMeta?.seed,
          ...(readAccess?.legacyTicket ? { personalTicket: readAccess.legacyTicket } : {}),
          ...(pass ? { readAloudPass: pass } : {}),
          ...(bookExtras ?? {}),
        };

  const handleSaveStory = async (): Promise<boolean> => {
    const newStory = buildStory();
    if (!newStory) return false;
    // Saving needs a login. (Where Vipps isn't set up, the story is kept in
    // this browser instead.)
    if (!account.innlogget && account.vippsReady) {
      setLoginGate(true);
      logEvent('Innlogging bedt om', { side: currentPageIndex + 1 });
      insightWall('sett');
      return false;
    }
    const ok = await storeStory(newStory, account.innlogget);
    if (ok) setLoadedStory({ id: newStory.id, createdAt: newStory.createdAt });
    return ok;
  };

  // Spend a wish on read-aloud of the story on screen. Resolves to an error
  // message, or null when read-aloud now works.
  const handleUnlockReadAloud = async (): Promise<string | null> => {
    if (!storyMeta) return 'Det er ingen historie å lese opp.';
    try {
      const pass = await buyReadAloud(String(storyMeta.seed));
      applyReadAccess(storyMeta.seed, { ...(readAccess ?? {}), pass });
      spendLocal(1);
      logEvent('Opplesning kjøpt');
      // A story that is already saved keeps the pass, so listening again is free.
      const story = loadedStory && account.innlogget ? buildStory(pass) : null;
      if (story) void saveStoryAccount(story, true);
      return null;
    } catch (err) {
      void refreshWishes();
      return err instanceof Error && err.message ? err.message : 'Noe gikk galt. Prøv igjen om litt.';
    }
  };

  const handleLoadStory = (story: SavedStory) => {
    resetFlow();
    // A saved story is not a new one: its row is left as it was.
    insightStop();
    // Backward compatibility for stories saved before duration was added
    const storyOptions = { ...story.options };
    if (!storyOptions.duration) {
      storyOptions.duration = DURATIONS[1]; // Default to 5 min
    }
    const chosen: Record<number, number> = {};
    story.segments.forEach((s, i) => {
      if (typeof s.chosenIndex === 'number') chosen[i] = s.chosenIndex;
    });
    if (story.plan?.characterSheetBase64) {
      sheetRef.current = Promise.resolve(story.plan.characterSheetBase64);
      setHeroReady(true);
    }

    setOptions(storyOptions);
    setPlan(story.plan ?? null);
    const seed = story.seed ?? Math.floor(Math.random() * 1_000_000_000);
    setStoryMeta({
      seed,
      premise: story.premise ?? story.plan?.logline ?? '',
    });
    setSegments(story.segments);
    setCurrentPageIndex(0);
    setChosenByPage(chosen);
    setLoadedStory({ id: story.id, createdAt: story.createdAt });
    setBookExtras(
      story.linear
        ? {
            linear: true,
            ...(story.title ? { title: story.title } : {}),
            ...(story.dedication ? { dedication: story.dedication } : {}),
          }
        : null
    );
    applyReadAccess(seed, {
      pass: typeof story.readAloudPass === 'string' ? story.readAloudPass : undefined,
      legacyTicket: typeof story.personalTicket === 'string' ? story.personalTicket : undefined,
    });
    setView('reading');
    logEvent('Lagret eventyr åpnet');
  };

  const handleDeleteStory = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await deleteStoryAccount(id, account.innlogget);
      setSavedStories(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      setError("Kunne ikke slette historien.");
    }
  };

  const currentSegment = segments[currentPageIndex];
  // The choice that led to the page on screen, shown as "Du valgte: …".
  const prevChoice = currentPageIndex > 0 ? chosenByPage[currentPageIndex - 1] : undefined;
  const arrivedVia =
    prevChoice !== undefined && prevChoice >= 0
      ? segments[currentPageIndex - 1]?.choices[prevChoice]?.text
      : undefined;

  // Every story is now exactly TOTAL_PAGES pages regardless of duration.
  const estimatedPages = TOTAL_PAGES;

  const isReading = view === 'reading';

  // On an iPhone Duo the story is a book (services/duo.ts, components/DuoBook.tsx).
  // Folded, the outer screen is its cover: the story is made in front of it,
  // and waits behind it until the phone is opened. Opened and held wide, the
  // shut book lies on the right half and opens around the fold. Every other
  // screen reads as before.
  const duo = useDuo();
  const duoBook = duo === 'closed' || duo === 'open';
  // 'shut': the cover is closed over the story. 'open': the story is read.
  const [cover, setCover] = useState<'shut' | 'open'>('shut');
  // The phone was unfolded while the book was ready: that opens it at once.
  // (Opened already, the book is opened with a tap.)
  const [unfolded, setUnfolded] = useState(false);
  // The book has been read: folded again, it says «les videre».
  const [readBefore, setReadBefore] = useState(false);
  // On the open book the reader picks, and then turns the page: with «Bla
  // om», with another tap on the same choice, or by folding the phone shut
  // and opening it again. Folded, the page turns behind the cover, and the
  // book opens on the new page.
  const [picked, setPicked] = useState<{ page: number; choice: number; label: string } | null>(null);
  // The page was turned by folding the phone: the choice, for the cover.
  const [foldTurn, setFoldTurn] = useState<string | null>(null);
  // Say under «Bla om» that folding turns the page too (the first few times).
  const [turnHint, setTurnHint] = useState(false);
  // A new story is a shut book, unless the phone is held upright. (Before the
  // first paint, so it never shows open for a moment.)
  useLayoutEffect(() => {
    const now = currentDuo();
    setCover(now === 'closed' || now === 'open' ? 'shut' : 'open');
    setUnfolded(false);
    setReadBefore(false);
    setPicked(null);
    setFoldTurn(null);
  }, [storyMeta?.seed]);
  useEffect(() => {
    if (cover !== 'open') return;
    setFoldTurn(null);
    if (isReading) setReadBefore(true);
  }, [cover, isReading]);
  // A pick belongs to its page.
  useEffect(() => {
    setPicked(prev => (prev && prev.page !== currentPageIndex ? null : prev));
  }, [currentPageIndex]);
  const duoPicks = duo === 'open' && cover === 'open';
  const turnPicked = (byFolding = false) => {
    if (!picked) return;
    setPicked(null);
    if (picked.page !== currentPageIndex) return;
    if (byFolding) {
      setFoldTurn(picked.label);
      noteFoldTurn();
    }
    goTo(picked.page, picked.choice, picked.label);
  };
  const pickOnDuo = (i: number, k: number, label: string) => {
    // The same choice again: that turns the page.
    if (picked && picked.page === i && picked.choice === k) {
      turnPicked();
      return;
    }
    if (!picked) {
      setTurnHint(turnHintWanted());
      noteTurnHint();
    }
    setPicked({ page: i, choice: k, label });
  };
  const lastDuo = useRef(duo);
  useLayoutEffect(() => {
    const before = lastDuo.current;
    lastDuo.current = duo;
    if (before === duo) return;
    if (duo === 'closed') {
      // Folding the phone shuts the book. After a pick, that turns the page.
      setCover('shut');
      setUnfolded(false);
      turnPicked(true);
    } else if (duo === 'open') {
      if (before === 'closed') setUnfolded(true);
    } else {
      // Held upright (or not seen as a Duo): read as on any phone, where a
      // choice turns the page at once.
      setCover('open');
      turnPicked();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duo]);
  const duoMaking = duoBook && view === 'setup' && isLoading && Boolean(options);
  const duoShut = duoBook && isReading && Boolean(currentSegment) && cover === 'shut';
  const coverTitle = bookExtras?.title || (options ? `Eventyret om ${options.character}` : 'Magiboka');
  // The open book on the Duo is paper, also in the dark: around it, the table
  // keeps the chosen theme.
  const paperBook = isReading && duo === 'open';
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' && !paperBook);
  }, [theme, paperBook]);
  const table = theme === 'dark' ? '#15161a' : '#e8e6e1';

  return (
    <div className={`min-h-screen ${isReading ? 'bk:h-screen duo:h-[100dvh] duo:min-h-0 bk:overflow-hidden' : ''} ${paperBook && theme === 'dark' ? 'bg-[#15161a]' : 'bg-[#e8e6e1] dark:bg-[#15161a]'} text-gray-900 dark:text-gray-100 transition-colors flex flex-col`}>
      {/* Chrome (the header) only outside the story.
          Reading gets the full viewport for the book, with a small
          floating Hjem button in the corner as the only control. */}
      {!isReading && (
        <div
          className={`sticky top-0 z-30 transition-transform duration-300 ease-out ${
            chromeVisible ? 'translate-y-0' : '-translate-y-full'
          }`}
        >
          {/* In dark mode the header has the night blue of the logo, so the logo
              sits in it without a box around it. */}
          <header className="bg-white dark:bg-[#000c31] shadow-sm dark:shadow-none dark:border-b dark:border-indigo-950 py-2.5 px-4 sm:py-4 sm:px-6">
            <div className="max-w-7xl mx-auto flex justify-between items-center gap-2 sm:gap-3">
              <button
                onClick={handleRestart}
                className="flex shrink-0 items-center cursor-pointer bg-white dark:bg-transparent rounded-xl px-2 py-1 dark:p-0 overflow-hidden shadow-sm dark:shadow-none ring-1 ring-gray-200 dark:ring-0"
                aria-label="Magiboka — til forsiden"
              >
                {/* The dark logo carries its own night-blue background and padding. */}
                <img src="/magiboka-logo.webp" alt="Magiboka" className="h-7 sm:h-8 md:h-10 w-auto dark:hidden" />
                <img src="/magiboka-logo-dark.webp" alt="Magiboka" width={645} height={188} className="hidden dark:block h-9 sm:h-10 md:h-12 w-auto" />
              </button>
              <div className="flex items-center gap-1 sm:gap-3">
                {account.innlogget ? (
                  /* Logged in: everything sits behind one button, «Min profil». */
                  <ProfileMenu
                    fornavn={account.fornavn}
                    wishes={account.plan ? account.wishes : null}
                    showProfile={Boolean(account.plan)}
                    savedCount={savedStories.length}
                    profileActive={view === 'profile'}
                    theme={theme}
                    onOpenWishes={openWishes}
                    onOpenProfile={openProfile}
                    onToggleTheme={toggleTheme}
                    onLogout={handleLogout}
                  />
                ) : (
                  <button
                    onClick={toggleTheme}
                    aria-label={theme === 'dark' ? 'Bytt til lyst tema' : 'Bytt til mørkt tema'}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full text-gray-600 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                  </button>
                )}
                {account.innlogget ? null : account.vippsReady ? (
                  <a
                    href="/api/vipps/start"
                    onClick={() => logEvent('Vipps-innlogging klikket')}
                    className="inline-flex items-center px-3 sm:px-4 py-2 rounded-full bg-[#FF5B24] text-[#1A0B05] font-bold hover:bg-[#FF7445] text-sm md:text-base whitespace-nowrap"
                  >
                    Logg inn<span className="hidden sm:inline">&nbsp;med Vipps</span>
                  </a>
                ) : null}
              </div>
            </div>
          </header>
          {linkWaiting && !account.innlogget && (
            <div className="bg-amber-100 dark:bg-amber-900 text-amber-950 dark:text-amber-50 text-sm md:text-base py-2.5 px-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center">
              <span className="font-semibold">
                Du har fått {PLAN_NAMES.pro} i gave: {wishCount(WISHES_PER_WEEK.pro)} hver uke.
              </span>
              {account.vippsReady ? (
                <a
                  href="/api/vipps/start"
                  onClick={() => logEvent('Vipps-innlogging klikket')}
                  className="inline-flex items-center px-4 py-1.5 rounded-full bg-[#FF5B24] text-[#1A0B05] font-bold hover:bg-[#FF7445] whitespace-nowrap"
                >
                  Logg inn med Vipps
                </a>
              ) : (
                <span>Logg inn for å ta den i bruk.</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating controls while reading — the only chrome visible once
          the banner and header are hidden. Hjem returns to setup; the
          sun/moon toggles theme without leaving the story. */}
      {isReading && (
        <div className="fixed top-3 left-3 z-40 flex items-center gap-2">
          <button
            onClick={handleRestart}
            aria-label="Til forsiden"
            className="bg-white dark:bg-[#000c31] shadow-md rounded-full p-1.5 dark:p-0 overflow-hidden ring-1 ring-gray-200 dark:ring-indigo-900 transition-colors"
          >
            <img src="/magiboka-logo.webp" alt="Magiboka" className="h-5 w-auto dark:hidden" />
            <img src="/magiboka-logo-dark.webp" alt="Magiboka" width={645} height={188} className="hidden dark:block h-7 lg:h-8 w-auto" />
          </button>
          <button
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Bytt til lyst tema' : 'Bytt til mørkt tema'}
            className="bg-white/80 dark:bg-gray-800/80 hover:bg-white dark:hover:bg-gray-800 shadow-md backdrop-blur-sm rounded-full p-2 text-gray-700 dark:text-gray-200 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      )}

      <main className={`flex-grow flex items-center justify-center relative ${isReading ? 'bk:p-4 duo:p-[6px]' : 'p-4 md:p-8 items-start'}`}>
        {error && (
           <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-50 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded flex items-center shadow-lg">
             <AlertCircle className="w-5 h-5 mr-2" />
             <span>{error}</span>
             <button onClick={() => setError(null)} className="ml-4 font-bold">✕</button>
           </div>
        )}
        {notice && !error && (
          <div role="status" className="fixed top-20 left-1/2 transform -translate-x-1/2 z-50 bg-emerald-100 border border-emerald-400 text-emerald-800 px-4 py-3 rounded flex items-center shadow-lg">
            <CheckCircle2 className="w-5 h-5 mr-2 shrink-0" />
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} aria-label="Lukk" className="ml-4 font-bold">✕</button>
          </div>
        )}

        {/* A guest pressed save: log in to save the story. */}
        {isReading && loginGate && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logg-inn-tittel"
          >
            <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-gray-800 border-2 border-indigo-100 dark:border-indigo-900 shadow-2xl p-6 sm:p-8 text-center">
              <h2 id="logg-inn-tittel" className="text-2xl font-extrabold text-gray-900 dark:text-gray-100">
                Logg inn for å lagre eventyret
              </h2>
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
                Eventyret venter her mens du logger inn, og lagres med en gang du er tilbake.
              </p>
              <LoginBenefits
                title="Med innlogging får dere"
                canLogIn={account.vippsReady || !account.checked}
                onLogin={loginFromStory}
                busy={leavingForLogin}
                className="mt-4"
              />
              <button
                type="button"
                onClick={() => setLoginGate(false)}
                disabled={leavingForLogin}
                className="mt-4 text-sm font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 underline underline-offset-4"
              >
                Ikke nå
              </button>
            </div>
          </div>
        )}

        {/* The wishes: how many, what they are used on, and how to get more. */}
        {wishPanel && account.wishes && (
          <WishPanel
            wishes={account.wishes}
            plan={account.plan}
            giftUntil={account.giftUntil}
            canBuy={account.canBuy}
            onBuy={handleBuyWishes}
            onOpenPlan={
              isReading
                ? undefined
                : () => {
                    setWishPanel(false);
                    openPlan();
                  }
            }
            onClose={() => setWishPanel(false)}
          />
        )}

        {/* While a new story is made: the picked hero and moral become a fairy tale. */}
        {view === 'setup' && isLoading && options && !duoMaking && <StoryMagic options={options} />}

        {/* The book on an iPhone Duo: the same one while the story is made
            and when it is ready, so the one moment runs into the next. */}
        {(duoMaking || duoShut) && (
          <DuoBook
            screen={duo === 'closed' ? 'outer' : 'inner'}
            stage={duoMaking ? 'making' : duo === 'open' && unfolded ? 'unfolded' : 'ready'}
            options={options}
            title={coverTitle}
            again={readBefore}
            turned={foldTurn && !error ? { label: foldTurn, writing: Boolean(waitingFor) } : null}
            table={table}
            onReadHere={() => setCover('open')}
            onOpened={() => {
              setCover('open');
              setUnfolded(false);
            }}
          />
        )}

        {isReading ? null : account.innlogget && !account.plan ? (
          // First time after login: choose Gratis or Pro.
          account.checked ? (
            <PlanScreen
              currentPlan={null}
              onChooseFree={handleChooseFree}
              onBack={() => undefined}
              canBuy={account.canBuy}
              canSubscribe={account.canSubscribe}
              subscription={account.subscription}
              giftUntil={account.giftUntil}
              onSubscribe={handleSubscribe}
              onCancel={handleCancelSubscription}
            />
          ) : (
            <Loader2 className="w-8 h-8 mt-24 animate-spin text-indigo-400" aria-label="Laster" />
          )
        ) : view === 'plan' ? (
          <PlanScreen
            currentPlan={account.plan}
            onChooseFree={handleChooseFree}
            onBack={handleRestart}
            canBuy={account.canBuy}
            canSubscribe={account.canSubscribe}
            subscription={account.subscription}
            giftUntil={account.giftUntil}
            onSubscribe={handleSubscribe}
            onCancel={handleCancelSubscription}
          />
        ) : view === 'setup' ? (
          <SetupScreen 
            onStart={(selected) => void handleStartStory(selected)}
            onStartPrint={handleStartPrintBook}
            isLoading={isLoading || leavingToPay} 
            wishes={account.innlogget ? account.wishes : null}
            onOpenWishes={openWishes}
            onWishesSpent={spendLocal}
            guestUsed={account.guestUsed}
            canBuy={account.canBuy}
            onBuy={handleBuyStory}
            preferences={prefs}
            onPreferenceChange={updatePrefs}
            askForAge={!ageKnown}
            onOpenProfile={() => openProfile()}
            isPro={isPro}
            onOpenPlan={openPlan}
            loggedIn={account.innlogget}
            canLogIn={account.vippsReady}
          />
        ) : view === 'bok' && printOptions ? (
          <PrintBook
            options={printOptions}
            onWishesSpent={spendLocal}
            onRefreshWishes={() => void refreshWishes()}
            onSave={(story) => storeStory(story, true)}
            onRead={handleLoadStory}
            onBack={handleRestart}
          />
        ) : view === 'profile' ? (
          <ProfileScreen
            fornavn={account.innlogget ? account.fornavn : ''}
            innlogget={account.innlogget}
            canLogIn={account.vippsReady}
            preferences={prefs}
            onPreferenceChange={updatePrefs}
            saveState={saveState}
            savedStories={savedStories}
            onLoadStory={handleLoadStory}
            onDeleteStory={handleDeleteStory}
            onBack={handleRestart}
            isPro={isPro}
            onOpenPlan={openPlan}
            wishes={account.innlogget ? account.wishes : null}
            onOpenWishes={openWishes}
          />
        ) : null}

        {isReading && printing && <PrintDialog story={printing} onClose={() => setPrinting(null)} />}

        {isReading && (
          currentSegment && (
            <BookPage
              segment={currentSegment}
              onChoice={handleChoice}
              onRestart={handleRestart}
              onSave={handleSaveStory}
              onPrint={handlePrintStory}
              onWrapUp={bookExtras?.linear ? undefined : handleWrapUp}
              waitingFor={waitingFor}
              picked={picked?.page === currentPageIndex ? picked.choice : null}
              onTurn={() => turnPicked()}
              turnHint={turnHint}
              arrivedVia={arrivedVia}
              isGenerating={isLoading}
              hero={
                options
                  ? { picture: heroPicture(options), name: heroShortName(options.character), ready: heroReady }
                  : undefined
              }
              pageNumber={currentPageIndex + 1}
              totalPages={estimatedPages}
              readAloud={readAccess !== null}
              onUnlockReadAloud={handleUnlockReadAloud}
              wishesLeft={
                !account.innlogget ? null : account.wishes ? wishTotal(account.wishes) : 1
              }
              onOpenWishes={openWishes}
            />
          )
        )}
      </main>

      {/* The way to give feedback, at the bottom of the page. */}
      {!isReading && (
        <a
          href={FEEDBACK_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm md:text-base py-2.5 px-4 flex items-center justify-center gap-2 hover:from-indigo-700 hover:to-purple-700 transition-colors"
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span className="text-center">
            Hjelp oss å gjøre Magiboka bedre — <span className="underline font-semibold">gi tilbakemelding</span>
          </span>
        </a>
      )}

      {/* Company details belong on the front page, not inside the story. */}
      {!isReading && (
      <footer className="bg-white/60 dark:bg-gray-900/60 border-t border-gray-200 dark:border-gray-800 py-4 px-6 text-xs text-gray-500 dark:text-gray-400">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center">
          <span>Nordgård</span>
          <span className="hidden sm:inline">·</span>
          <span>Org.nr. 937 095 082</span>
          <span className="hidden sm:inline">·</span>
          <a href="mailto:trymnord@gmail.com" className="hover:text-gray-700 dark:hover:text-gray-200 underline">trymnord@gmail.com</a>
          <span className="hidden sm:inline">·</span>
          <a href="/vilkar.html" className="hover:text-gray-700 dark:hover:text-gray-200 underline">Priser og salgsvilkår</a>
        </div>
        <p className="mt-1 text-center text-[11px] text-gray-500 dark:text-gray-400">Versjon {__APP_VERSION__}</p>
      </footer>
      )}
    </div>
  );
};

export default App;