
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Choice, StorySegment, wishCount } from '../types';
import { Button } from './Button';
import { ArrowDown, ArrowRight, ChevronLeft, ChevronRight, RefreshCw, CheckCircle, Sparkles, Save, Home, Printer, Volume2, Loader2, StopCircle, Music, Mic, MessageSquare, Star } from 'lucide-react';
import { generateSpeech } from '../services/geminiService';
import { IllustrationLoader, type LoaderHero } from './IllustrationLoader';
import { logEvent } from '../services/analytics';
import { insightError, insightRated, insightReadAloud } from '../services/insight';
import { currentDuo, useDuo } from '../services/duo';

const FEEDBACK_URL = 'https://grinas.typeform.com/to/sFjrTX2j';

const WAIT_QUESTIONS = [
  "Hva ser du i bildet?",
  "Hvor mange farger kan du finne?",
  "Hva tror du skjer videre?",
  "Hvis du var i bildet, hva ville du gjort?",
  "Hvilken lyd tror du du ville hørt her?",
  "Finner du noe skjult i bildet?",
  "Hva ville du sagt hvis du var der?",
  "Hvem i bildet ligner mest på deg?",
  "Hva lukter det kanskje her?",
  "Hva synes du er finest i bildet?",
  "Kan du telle alle tingene i bildet?",
  "Hva ville du gjort først hvis du var med?",
  "Hvilken ting i bildet ville du tatt med hjem?",
  "Hva tror du figurene snakker om?",
];

const WAIT_MESSAGES = [
  "Blar om til neste side...",
  "Pønsker ut hva som skjer...",
  "Tegner neste bilde...",
  "Koker sammen litt magi...",
  "Spisser blyantene...",
  "Fargelegger fantasien...",
  "Hva skjer nå, mon tro?",
  "Skriver så blekket spruter...",
];

interface BookPageProps {
  segment: StorySegment;
  onChoice: (choice: Choice) => void;
  onRestart: () => void;
  onSave: () => Promise<boolean>;
  // Print the story as a little book (asked for on the last page).
  onPrint?: () => void;
  onWrapUp?: () => void;
  // Label of the choice whose page is still being written. While set, the
  // choices are replaced by a "Neste side blir til…" indicator.
  waitingFor?: string | null;
  // The open book on an iPhone Duo: the choice picked on this page, which
  // waits for the page to be turned. «Bla om» (onTurn) turns it; so does
  // folding the phone (App.tsx). turnHint: say so under «Bla om».
  picked?: number | null;
  onTurn?: () => void;
  turnHint?: boolean;
  // The choice that led to this page, shown as "Du valgte: …" above the text.
  arrivedVia?: string;
  isGenerating: boolean;
  // The hero, shown with a 1-2-3 while the page's picture is drawn.
  hero?: LoaderHero;
  pageNumber: number;
  totalPages?: number; // Total estimated pages
  // Read-aloud of a story costs one wish, once. True when this story has it.
  readAloud: boolean;
  // Spend a wish on read-aloud of this story. Resolves to an error message,
  // or null when it went well (read-aloud then works at once).
  onUnlockReadAloud: () => Promise<string | null>;
  // Wishes left; null when not logged in.
  wishesLeft: number | null;
  onOpenWishes: () => void;
}

const BookPageView: React.FC<BookPageProps & { hostRef: React.RefObject<HTMLDivElement | null> }> = ({
  hostRef,
  segment,
  onChoice,
  onRestart,
  onSave,
  onPrint,
  onWrapUp,
  waitingFor,
  picked = null,
  onTurn,
  turnHint = false,
  arrivedVia,
  isGenerating,
  hero,
  pageNumber,
  totalPages,
  readAloud,
  onUnlockReadAloud,
  wishesLeft,
  onOpenWishes
}) => {
  // Shown when "Les høyt" is tapped on a story that doesn't have read-aloud
  // yet: what it costs, and the button that spends the wish.
  const [showUnlock, setShowUnlock] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  // Chunked text reveal: the page text is split into one-sentence chunks and
  // shown one at a time in a fixed-height frame on mobile. Keeps text small
  // so the illustration stays prominent and the layout never shifts.
  // (Older saved stories carry a "bridge" sentence per choice; it is no
  // longer shown — the next page now opens with what the choice led to.)
  const activeSource = segment.text;
  const textChunks = React.useMemo(() => {
    return activeSource
      .split('\n')
      .flatMap(p => p.split(/(?<=[.!?…])\s+(?=[A-ZÆØÅ«"'])/))
      .map(s => s.trim())
      .filter(Boolean);
  }, [activeSource]);
  const [chunksRevealed, setChunksRevealed] = useState(1);
  // Desktop readers get the whole paragraph; the sentence-at-a-time frame is
  // for small screens where text has to compete with the illustration.
  // An iPhone Duo opened and held wide is read like a desktop: the book lies
  // open, with the fold as its spine (services/duo.ts). The `bk:` styles are
  // the open book's, `duo:` only the Duo's; see index.html.
  const duo = useDuo();
  const [isWide, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  );
  const isDesktop = isWide || duo === 'open';
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener?.('change', update);
    return () => mql.removeEventListener?.('change', update);
  }, []);
  // The furthest card reached on this page. Once the last one has been seen
  // the choices stay, also when the reader steps back to re-read.
  const [furthestChunk, setFurthestChunk] = useState(1);
  const currentChunk = Math.min(chunksRevealed, textChunks.length);
  const isLastChunk = currentChunk >= textChunks.length;
  const goToChunk = (n: number) => {
    const target = Math.max(1, Math.min(n, textChunks.length));
    setChunksRevealed(target);
    setFurthestChunk(f => Math.max(f, target));
  };
  const allChunksShown = isDesktop || furthestChunk >= textChunks.length;
  const textContainerRef = useRef<HTMLDivElement>(null);
  const choicesRef = useRef<HTMLDivElement>(null);
  // How tall the choices are. "Neste side blir til…" takes their place and
  // keeps their height, so the text above does not jump when one is tapped.
  const choicesHeight = useRef(0);
  useLayoutEffect(() => {
    if (choicesRef.current) choicesHeight.current = choicesRef.current.offsetHeight;
  });
  // A page is its number and text. The segment object itself is replaced when
  // the illustration lands, and that must not reset the page the reader is on.
  const pageKey = `${pageNumber}|${segment.text}`;
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  
  // Audio states
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  // The voice made for this page's text, kept so it can be played again
  // (or from the start) without waiting for it to be made once more.
  const voiceRef = useRef<{ text: string; buffer: AudioBuffer } | null>(null);
  const hasVoice = voiceRef.current?.text === segment.text;
  const segmentTextRef = useRef(segment.text);
  segmentTextRef.current = segment.text;

  // Waiting-state (next-page loading) states
  const [waitQuestion, setWaitQuestion] = useState<string>(WAIT_QUESTIONS[0]);
  const [waitMessage, setWaitMessage] = useState<string>(WAIT_MESSAGES[0]);
  const [waitProgress, setWaitProgress] = useState<number>(0);

  useEffect(() => {
    if (!isGenerating) {
      setWaitProgress(0);
      return;
    }

    // Pick a fresh question + message when generation starts
    setWaitQuestion(WAIT_QUESTIONS[Math.floor(Math.random() * WAIT_QUESTIONS.length)]);
    setWaitMessage(WAIT_MESSAGES[Math.floor(Math.random() * WAIT_MESSAGES.length)]);
    setWaitProgress(0);

    const msgInterval = setInterval(() => {
      setWaitMessage(WAIT_MESSAGES[Math.floor(Math.random() * WAIT_MESSAGES.length)]);
    }, 3500);

    const progInterval = setInterval(() => {
      setWaitProgress(prev => {
        const remaining = 95 - prev;
        const increment = Math.max(0.1, remaining * 0.02 + Math.random() * 0.5);
        return Math.min(95, prev + increment);
      });
    }, 100);

    return () => {
      clearInterval(msgInterval);
      clearInterval(progInterval);
    };
  }, [isGenerating]);

  useEffect(() => {
    // New page: back to the top and the first sentence, and stop any audio.
    // 'instant' also cancels a glide to the previous page's choices.
    textContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    window.scrollTo({ top: 0, behavior: 'instant' });
    stopAudio();
    setChunksRevealed(1);
    setFurthestChunk(1);
    setShowUnlock(false);
    setUnlockError(null);
    setRating(0);
    setHoverRating(0);
  }, [pageKey]);

  useEffect(() => {
    // The page changed, or its illustration just landed: offer saving again
    // so the saved copy gets the picture too.
    setIsSaved(false);
  }, [segment]);

  useEffect(() => () => stopAudio(), []);

  // On small screens the choices land below the fold once the last sentence
  // is shown, so glide down until they are in view. On desktop the right-hand
  // page is left alone: moving it would push the start of the text out of
  // sight before it has been read.
  const choicesShown = allChunksShown && !segment.isEnding && !waitingFor && !isGenerating;
  useEffect(() => {
    if (!choicesShown || isDesktop) return;
    const timer = window.setTimeout(() => {
      const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
      choicesRef.current?.scrollIntoView({ behavior, block: 'nearest' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [choicesShown, pageKey, isDesktop]);

  // On desktop the choices can sit below the fold of the right-hand page.
  // Watch whether they are in view, so a pointer can show the way down.
  const [choicesInView, setChoicesInView] = useState(true);
  useEffect(() => {
    if (!isDesktop || !choicesShown) return;
    const target = choicesRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setChoicesInView(entry.isIntersecting),
      { root: textContainerRef.current, threshold: 0.15 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [isDesktop, choicesShown, pageKey]);
  const scrollToChoices = () => {
    const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth';
    choicesRef.current?.scrollIntoView({ behavior, block: 'end' });
  };

  // Swipe on the text card: left for the next sentence, right for the previous.
  const touchStartX = useRef<number | null>(null);

  // Timers that turn the text cards in step with the read-aloud.
  const syncTimers = useRef<number[]>([]);
  const clearSyncTimers = () => {
    syncTimers.current.forEach(t => window.clearTimeout(t));
    syncTimers.current = [];
  };

  const stopAudio = () => {
    clearSyncTimers();
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
      } catch (e) {
        // Ignore if already stopped
      }
      sourceRef.current = null;
    }
    setIsPlaying(false);
  };

  const handleSaveClick = async () => {
    setIsSaving(true);
    const success = await onSave();
    setIsSaving(false);
    if (success) {
      setIsSaved(true);
    }
  };

  // Plays the page's voice from the start, turning the text cards along.
  const playVoice = (buffer: AudioBuffer) => {
    stopAudio();
    const ctx = audioContextRef.current;
    if (!ctx) return;
    // Phones may have put the audio to sleep since the last time.
    if (ctx.state === 'suspended') void ctx.resume();

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      // A stopped or restarted voice must not switch off the one playing now.
      if (sourceRef.current !== source) return;
      clearSyncTimers();
      setIsPlaying(false);
      sourceRef.current = null;
    };
    sourceRef.current = source;
    source.start(0);
    setIsPlaying(true);

    // Small screens show one sentence at a time: turn the cards as the
    // voice gets to each sentence. The voice reads the whole page in one
    // go, so each sentence's start is estimated from its share of the text
    // (plus a little for the pause after it).
    if (!isDesktop && textChunks.length > 1) {
      const weights = textChunks.map(c => c.length + 12);
      const total = weights.reduce((a, b) => a + b, 0);
      let elapsed = 0;
      goToChunk(1);
      textChunks.forEach((_, i) => {
        if (i > 0) {
          const at = (elapsed / total) * buffer.duration * 1000;
          syncTimers.current.push(window.setTimeout(() => goToChunk(i + 1), at));
        }
        elapsed += weights[i];
      });
    }
  };

  // "Start på nytt": the voice from the first sentence again.
  const restartVoice = () => {
    const voice = voiceRef.current;
    if (voice && voice.text === segment.text) playVoice(voice.buffer);
  };

  const handleReadAloud = async () => {
    if (!readAloud) {
      setShowUnlock(true);
      logEvent('Lås truffet', { funksjon: 'Les høyt' });
      return;
    }
    await startReading();
  };

  // Spend a wish on read-aloud of this story, then start reading.
  const handleUnlock = async () => {
    setUnlocking(true);
    setUnlockError(null);
    const failed = await onUnlockReadAloud();
    setUnlocking(false);
    if (failed) {
      setUnlockError(failed);
      return;
    }
    setShowUnlock(false);
    await startReading();
  };

  const startReading = async () => {
    if (isPlaying) {
      stopAudio();
      return;
    }
    // Already made for this page: play it again right away.
    if (voiceRef.current?.text === segment.text) {
      playVoice(voiceRef.current.buffer);
      return;
    }
    const text = segment.text;

    setIsLoadingAudio(true);
    setAudioProgress(0);
    logEvent('Les høyt');
    insightReadAloud();

    // The API gives no progress, and making the voice takes about a minute:
    // fill the bar to 90 % over roughly that long.
    const progressInterval = setInterval(() => {
      setAudioProgress(prev => Math.min(90, prev + 0.75));
    }, 500);

    try {
      const base64Audio = await generateSpeech(text);
      
      if (!base64Audio) {
        console.error("No audio data returned");
        clearInterval(progressInterval);
        setIsLoadingAudio(false);
        return;
      }

      // Finish progress bar
      clearInterval(progressInterval);
      setAudioProgress(100);

      // Small delay to show 100% before playing
      await new Promise(resolve => setTimeout(resolve, 300));

      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      }
      const ctx = audioContextRef.current;
      
      // Decode Base64 string to Uint8Array
      const binaryString = atob(base64Audio);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      // Convert raw PCM (Int16) to AudioBuffer (Float32)
      const dataInt16 = new Int16Array(bytes.buffer);
      const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
      const channelData = buffer.getChannelData(0);
      for (let i = 0; i < dataInt16.length; i++) {
        channelData[i] = dataInt16[i] / 32768.0;
      }

      voiceRef.current = { text, buffer };
      // The reader may have turned the page while the voice was being made.
      if (segmentTextRef.current === text) playVoice(buffer);

    } catch (error) {
      console.error("Error playing audio:", error);
      insightError();
    } finally {
      clearInterval(progressInterval);
      setIsLoadingAudio(false);
    }
  };

  const hasImage = !!segment.imageBase64;
  
  // Calculate progress percentage
  const progress = totalPages ? Math.min((pageNumber / totalPages) * 100, 100) : 0;

  return (
    <div ref={hostRef} className="relative w-full max-w-6xl">
    {/* The page turn on wide screens is built here (see BookPage below),
        outside the book, so the lifted page is not cut off at its edges. */}
    <div data-turn-layer aria-hidden="true" className="turn-layer" />
    {/* On the Duo: the other pages of the book, along its outer edges. */}
    <div aria-hidden="true" className="hidden duo:block duo-edges absolute inset-0 pointer-events-none" />
    <div data-book className="relative flex flex-col bk:flex-row w-full bk:h-[90vh] duo:h-[calc(100dvh-12px)] h-auto bg-[#fdfbf7] dark:bg-gray-800 bk:rounded-r-3xl bk:rounded-l-md duo:rounded-[6px] book-shadow duo:shadow-[0_12px_32px_rgba(0,0,0,0.45)] bk:overflow-hidden bk:border-r-4 duo:border-r-0 border-gray-200 dark:border-gray-700">

      {/* Book Spine visual - Hidden on Mobile to save space */}
      <div className="hidden bk:block duo:hidden absolute left-0 top-0 bottom-0 w-6 md:w-10 bg-gradient-to-r from-gray-300 via-gray-100 to-[#fdfbf7] dark:from-gray-950 dark:via-gray-900 dark:to-gray-800 z-10 shadow-inner"></div>
      {/* The Duo has its fold down the middle: that is the spine. */}
      <div aria-hidden="true" className="hidden duo:block duo-gutter" />
      
      {/* Content Container */}
      
        {/* Left Page: Illustration (Top on Mobile) */}
        <div data-book-left className={`w-full ${isGenerating ? 'bk:w-3/5' : 'bk:w-1/2'} duo:w-1/2 bk:p-8 duo:px-6 duo:pt-12 duo:pb-3 bk:ml-10 duo:ml-0 z-0 flex items-center justify-center bg-opacity-50 relative bk:border-r duo:border-r-0 border-gray-200 dark:border-gray-700 border-dashed bk:page-curl bg-indigo-50/30 dark:bg-indigo-950/20 duo:bg-transparent transition-all duration-500 ease-out duo:transition-none`}>
          <div className="w-full h-full flex flex-col items-center justify-center bk:border-4 bk:border-double bk:border-indigo-100 dark:bk:border-indigo-900 bk:rounded-lg bk:p-6 duo:p-0 duo:border-0 duo:rounded-none bk:bg-white dark:bk:bg-gray-900 duo:bg-transparent bk:shadow-inner duo:shadow-none">
             <div className={`relative w-full flex-none bk:flex-1 bg-white dark:bg-gray-900 bk:bg-gray-50 dark:bk:bg-gray-900 duo:bg-transparent bk:rounded-md overflow-hidden duo:overflow-visible flex items-center justify-center bk:shadow-none min-h-[280px] duo:min-h-0 ${isGenerating ? 'h-[70vh]' : 'h-[58vh]'} max-h-[133.34vw] bk:h-auto bk:max-h-full transition-all duration-500 ease-out`}>
                {/* The loader stays mounted while the image loads so the
                    animation keeps running; it fades out as the image fades in. */}
                <div
                  className={`absolute inset-0 transition-opacity duration-700 ease-out ${hasImage ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
                >
                  <IllustrationLoader hero={hero} />
                </div>
                {hasImage && (
                  <img
                    src={segment.imageBase64}
                    alt={segment.illustrationPrompt}
                    // On a phone the picture fills the width; a little is cut
                    // off top and bottom rather than leaving bars at the sides.
                    // (Not on the Duo held upright: its screen is too wide for
                    // that, so the whole picture is shown.) On the Duo's open
                    // book it is a plate on the left-hand page.
                    className="relative w-full h-full object-cover bk:object-contain duoup:object-contain duo:w-auto duo:max-w-full duo:rounded-[3px] duo:shadow-[0_2px_12px_rgba(60,40,10,0.28)]"
                  />
                )}
             </div>
             <div className="my-2 bk:mb-0 bk:mt-4 duo:mt-2 text-indigo-300 duo:text-[#a3967c] text-xs bk:text-sm duo:text-xs font-serif italic text-center">
                Side {pageNumber}
             </div>
          </div>
        </div>

        {/* Right Page: Text and Choices (Bottom on Mobile) */}
        <div data-book-right className={`w-full ${isGenerating ? 'bk:w-2/5' : 'bk:w-1/2'} duo:w-1/2 bg-[#fdfbf7] dark:bg-gray-800 relative flex flex-col bk:h-full transition-all duration-500 ease-out duo:transition-none`}>

          {/* Waiting Panel - only when generating with no choice picked yet
              (legacy fallback; the Neste-side button handles the main case). */}
          {isGenerating && (
            <div className="h-full flex flex-col items-center justify-center px-6 py-8 bk:p-8 text-center min-h-[280px]">
              <div className="w-full max-w-sm bg-white dark:bg-gray-900 border-2 border-indigo-100 dark:border-indigo-900 rounded-2xl p-5 bk:p-6 shadow-md mb-5 bk:mb-6">
                <p className="text-[11px] bk:text-xs uppercase tracking-widest text-indigo-400 font-bold mb-3">
                  — Mens dere venter —
                </p>
                <h3 className="text-lg bk:text-2xl font-serif font-bold text-indigo-800 dark:text-indigo-100 mb-3 leading-snug">
                  {waitQuestion}
                </h3>
                <p className="text-xs bk:text-sm text-gray-500 italic">
                  Se på bildet sammen og snakk om det!
                </p>
              </div>

              <div className="flex items-center gap-2 text-indigo-600 mb-3">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-sm bk:text-base font-serif italic">
                  {waitMessage}
                </span>
              </div>

              <div className="w-40 bk:w-48 h-2 bg-gray-200 rounded-full overflow-hidden border border-gray-300/50 shadow-inner">
                <div
                  className="h-full bg-gradient-to-r from-indigo-300 via-purple-300 to-indigo-400 rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${waitProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Audio Loading Overlay */}
          {isLoadingAudio && (
            <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#fdfbf7]/95 dark:bg-gray-800/95 backdrop-blur-sm transition-all duration-500">
              <div className="relative mb-8">
                <div className="absolute inset-0 bg-indigo-200 dark:bg-indigo-500 rounded-full animate-ping opacity-25"></div>
                <div className="bg-indigo-100 dark:bg-indigo-900 p-6 rounded-full relative shadow-lg">
                  <Mic className="w-12 h-12 text-indigo-600 dark:text-indigo-200" />
                </div>
                <Music className="absolute -top-2 -right-4 w-8 h-8 text-purple-500 animate-bounce" style={{ animationDelay: '0s' }} />
                <Music className="absolute top-10 -left-6 w-6 h-6 text-pink-500 animate-bounce" style={{ animationDelay: '0.2s' }} />
                <Music className="absolute -bottom-2 -right-2 w-5 h-5 text-blue-500 animate-bounce" style={{ animationDelay: '0.4s' }} />
              </div>
              
              <h3 className="text-xl font-serif font-bold text-indigo-800 dark:text-indigo-100 text-center px-4 mb-2">
                Varmer opp stemmen...
              </h3>
              <p className="text-sm text-indigo-400 dark:text-indigo-300 mb-6 text-center px-6">
                Det tar omtrent ett minutt å lage opplesningen.
              </p>

              <div className="w-48 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden relative">
                 <div 
                   className="h-full bg-gradient-to-r from-indigo-400 to-purple-500 transition-all duration-200"
                   style={{ width: `${audioProgress}%` }}
                 />
              </div>
            </div>
          )}
          
          {/* Scrollable content container (hidden while next page is generating) */}
          {!isGenerating && (
          <div className="flex-1 px-4 pt-2 pb-6 bk:p-12 duo:px-8 duo:pt-8 duo:pb-4 bk:overflow-y-auto duo:flex duo:flex-col" ref={textContainerRef}>
            
            <div className="mb-6 bk:mb-10 duo:mb-4">
              <style>{`
                @keyframes chunkSwap { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
                @keyframes nudgeDown { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(5px); } }
                @media (prefers-reduced-motion: reduce) { .hint-nudge { animation: none !important; } }
              `}</style>
              {isDesktop ? (
                // Desktop: full paragraph, no tap-to-advance, no progress dots.
                <div className="rounded-2xl px-5 py-6 bk:px-7 bk:py-8 duo:p-0">
                  {arrivedVia && (
                    <p className="text-[11px] bk:text-xs uppercase tracking-widest text-indigo-400 font-bold mb-3">
                      Du valgte: {arrivedVia}
                    </p>
                  )}
                  <p
                    className="font-serif text-gray-800 dark:text-gray-100 duo:text-[#2b2318] leading-relaxed text-xl bk:text-2xl duo:text-[19px] duo:leading-[1.6] first-letter:text-5xl bk:first-letter:text-6xl duo:first-letter:text-[52px] first-letter:font-bold first-letter:text-indigo-600 dark:first-letter:text-indigo-300 duo:first-letter:text-indigo-700 first-letter:float-left first-letter:mr-3 first-letter:-mt-2"
                    style={{ whiteSpace: 'pre-line' }}
                  >
                    {activeSource}
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile: one sentence at a time in a fixed-height card, so
                      the image never shifts. Tapping the card goes on; tapping
                      its left third goes back. Swiping works too. */}
                  <div
                    className={`relative w-full rounded-2xl min-h-[190px] border transition-colors select-none ${
                      textChunks.length > 1
                        ? 'border-amber-100 bg-amber-50/40 dark:border-amber-200/25 dark:bg-amber-200/5'
                        : 'border-transparent'
                    }`}
                    onTouchStart={(e) => {
                      touchStartX.current = e.touches[0]?.clientX ?? null;
                    }}
                    onTouchEnd={(e) => {
                      const start = touchStartX.current;
                      touchStartX.current = null;
                      const end = e.changedTouches[0]?.clientX;
                      if (start === null || end === undefined) return;
                      const dx = end - start;
                      if (Math.abs(dx) < 45) return; // a tap — the buttons handle it
                      e.preventDefault();
                      goToChunk(currentChunk + (dx < 0 ? 1 : -1));
                    }}
                  >
                    {/* Every sentence of the page lies in the same cell, and
                        only the current one is shown. The card is therefore as
                        tall as the longest sentence all the time, and nothing
                        below it moves when the sentence changes. */}
                    <div className="grid w-full min-h-[190px]" aria-live="polite">
                      {textChunks.map((chunk, idx) => {
                        const shown = idx === currentChunk - 1;
                        return (
                          <div
                            key={`${pageNumber}-${idx}`}
                            aria-hidden={!shown}
                            style={shown ? { animation: 'chunkSwap 0.4s ease-out' } : { visibility: 'hidden' }}
                            className="col-start-1 row-start-1 w-full px-5 pt-6 pb-12 flex flex-col items-center justify-center"
                          >
                            {arrivedVia && idx === 0 && (
                              <p className="text-[11px] uppercase tracking-widest text-indigo-400 font-bold mb-3 text-center">
                                Du valgte: {arrivedVia}
                              </p>
                            )}
                            <p
                              className={`font-serif text-gray-800 dark:text-gray-100 leading-relaxed text-xl text-center ${
                                // The text is centred, so the big first letter stays
                                // in the line: floated left it lands far from its word.
                                idx === 0
                                  ? 'first-letter:text-4xl first-letter:font-bold first-letter:text-indigo-600 dark:first-letter:text-indigo-300'
                                  : ''
                              }`}
                            >
                              {chunk}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {textChunks.length > 1 && (
                      <>
                        {/* Tap zones: left third back, the rest forward. */}
                        <button
                          type="button"
                          aria-label="Forrige setning"
                          disabled={currentChunk === 1}
                          onClick={() => goToChunk(currentChunk - 1)}
                          className="absolute inset-y-0 left-0 w-[30%] rounded-l-2xl enabled:active:bg-amber-200/30 dark:enabled:active:bg-amber-200/10 disabled:cursor-default"
                        />
                        <button
                          type="button"
                          aria-label="Neste setning"
                          disabled={isLastChunk}
                          onClick={() => goToChunk(currentChunk + 1)}
                          className="absolute inset-y-0 right-0 w-[70%] rounded-r-2xl enabled:active:bg-amber-200/30 dark:enabled:active:bg-amber-200/10 disabled:cursor-default"
                        />

                        {/* Small arrows show which way a tap goes. */}
                        {currentChunk > 1 && (
                          <ChevronLeft
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-3 left-3 w-5 h-5 text-amber-800/50 dark:text-amber-200/50"
                          />
                        )}
                        {!isLastChunk && (
                          <ChevronRight
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-3 right-3 w-5 h-5 text-amber-800/70 dark:text-amber-200/70"
                          />
                        )}
                      </>
                    )}
                  </div>
                  {/* Progress dots: shows how far through the page we are */}
                  {textChunks.length > 1 && (
                    <div className="flex items-center justify-center gap-1.5 mt-3">
                      {textChunks.map((_, idx) => (
                        <span
                          key={idx}
                          className={`block h-1.5 rounded-full transition-all duration-300 ${
                            idx < currentChunk
                              ? 'w-6 bg-indigo-400'
                              : 'w-3 bg-indigo-100 dark:bg-gray-600'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
              {/* Les høyt sits under the text frame now so it does not compete
                  with the illustration for attention at the top. */}
              <div className="mt-5 duo:mt-4 flex flex-col items-center gap-2">
                <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={handleReadAloud}
                  disabled={isLoadingAudio || isGenerating}
                  className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-all shadow-sm ${
                    isPlaying
                      ? 'bg-red-100 text-red-600 hover:bg-red-200'
                      : 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'
                  } ${isLoadingAudio ? 'opacity-70 cursor-wait' : ''}`}
                >
                  {isLoadingAudio ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <StopCircle className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                  {isLoadingAudio ? 'Laster lyd...' : isPlaying ? 'Stopp opplesning' : hasVoice ? 'Les høyt igjen' : 'Les høyt'}
                  {!readAloud && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-950 whitespace-nowrap">
                      <Star className="w-3 h-3 fill-amber-950" aria-hidden="true" />
                      {wishCount(1)}
                    </span>
                  )}
                </button>
                {isPlaying && hasVoice && (
                  <button
                    onClick={restartVoice}
                    className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-all shadow-sm bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Start på nytt
                  </button>
                )}
                </div>
                {showUnlock && !readAloud && (
                  <div role="status" className="max-w-sm rounded-2xl bg-amber-50 dark:bg-amber-400/10 border border-amber-200 dark:border-amber-400/30 px-4 py-3 text-center text-sm text-gray-700 dark:text-gray-200">
                    {wishesLeft === null ? (
                      <p>Logg inn for å få historien lest opp.</p>
                    ) : wishesLeft > 0 ? (
                      <>
                        <p>
                          Opplesning av hele historien koster {wishCount(1)}. Du har {wishCount(wishesLeft)}.
                        </p>
                        <button
                          type="button"
                          onClick={handleUnlock}
                          disabled={unlocking}
                          className="mt-2 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-70"
                        >
                          {unlocking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4 fill-amber-300 text-amber-300" />}
                          Bruk et ønske og les høyt
                        </button>
                      </>
                    ) : (
                      <>
                        <p>Opplesning koster {wishCount(1)}, og du har ingen igjen.</p>
                        <button
                          type="button"
                          onClick={onOpenWishes}
                          className="mt-2 font-semibold text-indigo-600 dark:text-indigo-300 underline underline-offset-4"
                        >
                          Se ønskene
                        </button>
                      </>
                    )}
                    {unlockError && (
                      <p role="alert" className="mt-2 font-semibold text-red-600 dark:text-red-400">{unlockError}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-auto space-y-6 duo:space-y-3 pb-8 duo:pb-1">
               {segment.isEnding ? (
                <div className="text-center py-10 duo:py-2 bg-green-50 duo:bg-transparent rounded-2xl border-2 duo:border-0 border-green-200 shadow-sm duo:shadow-none">
                  <div className="bg-green-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4 duo:hidden">
                      <CheckCircle className="w-10 h-10 text-green-600" />
                  </div>
                  <h3 className="text-2xl bk:text-3xl duo:text-2xl font-bold text-green-800 mb-3 duo:mb-1 font-serif">Snipp, snapp, snute!</h3>
                  <p className="text-green-700 mb-8 duo:mb-3 text-lg">Eventyret er ute.</p>
                  
                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 duo:gap-2 justify-center px-4 duo:px-0">
                    <Button
                      onClick={handleSaveClick}
                      variant="secondary"
                      className="text-lg px-6 py-3 duo:text-base duo:px-3 duo:py-2 whitespace-nowrap"
                      disabled={isSaved || isSaving}
                    >
                      {isSaved ? (
                        <>
                          <CheckCircle className="inline-block w-5 h-5 mr-2" />
                          Lagret
                        </>
                      ) : isSaving ? (
                        <>
                           <span className="animate-spin mr-2">⏳</span>
                           Lagrer...
                        </>
                      ) : (
                        <>
                          <Save className="inline-block w-5 h-5 mr-2" />
                          Lagre eventyr
                        </>
                      )}
                    </Button>
                    {onPrint && (
                      <Button onClick={onPrint} variant="secondary" className="text-lg px-6 py-3 duo:text-base duo:px-3 duo:py-2 whitespace-nowrap">
                        <Printer className="inline-block w-5 h-5 mr-2" />
                        Skriv ut
                      </Button>
                    )}
                    <Button onClick={onRestart} variant="primary" className="text-lg px-6 py-3 duo:text-base duo:px-3 duo:py-2 whitespace-nowrap">
                      <Home className="inline-block w-5 h-5 mr-2" />
                      Hjem
                    </Button>
                  </div>

                  <div className="mt-8 pt-6 duo:mt-3 duo:pt-2 border-t border-green-200">
                    <p className="text-green-800 font-serif text-lg mb-4 duo:text-base duo:mb-1">Hva syntes du om eventyret?</p>
                    <div
                      className="flex justify-center gap-1 mb-4 duo:mb-0"
                      onMouseLeave={() => setHoverRating(0)}
                      role="radiogroup"
                      aria-label="Vurder eventyret"
                    >
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (hoverRating || rating) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => {
                              setRating(star);
                              logEvent('Vurdering', { stjerner: star });
                              insightRated(star);
                            }}
                            onMouseEnter={() => setHoverRating(star)}
                            className="p-1 transition-transform hover:scale-110 active:scale-95"
                            aria-label={`${star} av 5 stjerner`}
                            aria-pressed={rating === star}
                          >
                            <Star
                              className={`w-8 h-8 bk:w-10 bk:h-10 duo:w-6 duo:h-6 transition-colors ${
                                active
                                  ? 'fill-yellow-400 text-yellow-400'
                                  : 'fill-transparent text-gray-300'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                    {rating > 0 && (
                      <div className="animate-in fade-in duration-300">
                        <p className="text-green-700 text-sm mb-3">
                          Takk! Vil du fortelle oss mer?
                        </p>
                        <a
                          href={FEEDBACK_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-white border-2 border-indigo-200 text-indigo-700 rounded-full font-semibold hover:bg-indigo-50 hover:border-indigo-400 transition-colors shadow-sm"
                        >
                          <MessageSquare className="w-4 h-4" />
                          Gi mer tilbakemelding
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              ) : !allChunksShown ? null : (
                waitingFor ? (
                  // A choice was tapped and its page is still being written.
                  <div
                    className="space-y-3"
                    role="status"
                    aria-live="polite"
                    style={{ minHeight: choicesHeight.current || undefined }}
                  >
                    <p className="text-[11px] bk:text-xs uppercase tracking-widest text-indigo-400 font-bold text-center">
                      Du valgte: {waitingFor}
                    </p>
                    <div className="w-full p-4 bk:p-5 duo:p-3 rounded-xl bk:rounded-2xl border-2 bg-white border-indigo-100 text-gray-400 dark:bg-gray-700 dark:border-indigo-900 dark:text-gray-300 cursor-wait">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-lg bk:text-xl duo:text-base font-serif">
                          {waitingFor === 'Avslutt historien' ? 'Siste side blir til…' : 'Neste side blir til…'}
                        </span>
                        <div className="rounded-full p-2 shrink-0 bg-indigo-50 dark:bg-gray-600">
                          <Loader2 className="w-5 h-5 bk:w-6 bk:h-6 text-indigo-400 animate-spin" />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                <div className="space-y-4" ref={choicesRef}>
                  <p className="text-xs bk:text-sm duo:text-[11px] uppercase tracking-widest text-indigo-400 font-bold mb-4 duo:mb-2 text-center">
                    {/* Page 1's choice is about looks (weather, a colour), not an action. */}
                    — {pageNumber === 1 ? 'Hva velger du?' : 'Hva vil du gjøre?'} —
                  </p>
                  <div className="space-y-4 duo:space-y-0 duo:grid duo:grid-cols-2 duo:gap-3">
                  {segment.choices.map((choice, idx) => (
                    <button
                      key={idx}
                      onClick={() => onChoice(choice)}
                      aria-pressed={picked === null ? undefined : picked === idx}
                      className={`w-full group relative p-4 bk:p-5 duo:p-3 duo:h-full bg-white dark:bg-gray-700 border-2 ${
                        picked === idx
                          ? 'duo:bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300'
                          : segment.chosenIndex === idx
                            ? 'duo:bg-white/80 border-indigo-400 dark:border-indigo-400'
                            : 'duo:bg-white/80 border-indigo-100 dark:border-indigo-900'
                      } ${picked !== null && picked !== idx ? 'opacity-60' : ''} rounded-xl bk:rounded-2xl hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-gray-600 dark:hover:border-indigo-600 hover:shadow-lg transition-all duration-300 text-left group transform hover:-translate-y-1 active:scale-95`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="pr-4 duo:pr-2">
                          {/* Re-reading a saved story: mark what was picked last time. */}
                          {segment.chosenIndex === idx && (
                            <p className="flex items-center gap-1 mb-1 text-[11px] bk:text-xs uppercase tracking-widest font-bold text-indigo-500 dark:text-indigo-300">
                              <CheckCircle className="w-3.5 h-3.5" />
                              Valgt sist
                            </p>
                          )}
                          <span className="font-bold text-gray-700 group-hover:text-indigo-800 dark:text-gray-100 dark:group-hover:text-white text-lg bk:text-xl duo:text-base duo:leading-snug font-serif">
                            {choice.text}
                          </span>
                        </div>
                        <div className={`${picked === idx ? 'bg-indigo-600' : 'bg-indigo-100 group-hover:bg-indigo-200'} rounded-full p-2 duo:p-1.5 transition-colors shrink-0`}>
                          {picked === idx ? (
                            <CheckCircle className="w-5 h-5 bk:w-6 bk:h-6 duo:w-4 duo:h-4 text-white" />
                          ) : (
                            <ArrowRight className="w-5 h-5 bk:w-6 bk:h-6 duo:w-4 duo:h-4 text-indigo-600 group-hover:translate-x-1 transition-transform" />
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                  </div>
                  {/* Room for the lifted corner, «Bla om» (below). */}
                  {picked !== null && <div aria-hidden="true" className="hidden duo:block h-12" />}
                  {onWrapUp && picked === null && (
                    <div className="pt-4 duo:pt-1 flex justify-center">
                      <button
                        onClick={onWrapUp}
                        className="text-xs bk:text-sm text-gray-400 hover:text-indigo-600 underline decoration-dotted underline-offset-4 transition-colors"
                        title="For voksne: hopp rett til slutten på neste side"
                      >
                        Avslutt historien på neste side
                      </button>
                    </div>
                  )}
                </div>
                )
              )}
            </div>

            {/* Desktop: the choices are further down this page. Point the way
                until they have scrolled into view. */}
            {isDesktop && choicesShown && !choicesInView && (
              <div className="sticky bottom-2 z-10 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={scrollToChoices}
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-3 text-base font-bold text-white shadow-xl ring-4 ring-[#fdfbf7] dark:ring-gray-800 hover:bg-indigo-700 transition-colors"
                >
                  {pageNumber === 1 ? 'Velg lenger ned' : 'Valgene er lenger ned'}
                  <ArrowDown
                    className="hint-nudge w-5 h-5"
                    style={{ animation: 'nudgeDown 1.1s ease-in-out infinite' }}
                  />
                </button>
              </div>
            )}
          </div>
          )}

          {/* The open book on an iPhone Duo: a choice is picked, and the
              corner of the page lifts. Tapped, the page turns. */}
          {picked !== null && onTurn && choicesShown && (
            <button type="button" onClick={onTurn} className="duo-corner hidden duo:flex">
              <span className="duo-corner-say">
                <span className="flex items-center justify-end gap-1 font-bold text-[15px] text-indigo-700">
                  Bla om
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </span>
                {turnHint && (
                  <span className="block text-[11px] italic text-[#8a7d62]">eller lukk og åpne mobilen</span>
                )}
              </span>
              <span className="duo-ear" aria-hidden="true" />
            </button>
          )}

          {/* Progress Bar at the very bottom */}
          {totalPages && totalPages > 0 && (
             <div className="absolute bottom-0 left-0 w-full h-1.5 bg-gray-100 dark:bg-gray-700 duo:hidden">
                <div 
                  className="h-full bg-gradient-to-r from-indigo-400 to-purple-400 transition-all duration-500 ease-out"
                  style={{ width: `${progress}%` }}
                ></div>
             </div>
          )}
        </div>

    </div>
    </div>
  );
};

const pageKeyOf = (props: BookPageProps): string => `${props.pageNumber}|${props.segment.text}`;

// ---------------------------------------------------------------------------
// Turning to the next page.
//
// React changes the page in one go. Just before it does, a copy is taken of
// the page as it looks (getSnapshotBeforeUpdate); just after, and before the
// browser has drawn anything, that copy is laid on top of the new page and
// animated away (componentDidUpdate). The new page is therefore never seen
// before the old one has left, and nothing waits on timers or frames.
//
// Wide screens (the book lies open): the old right-hand page is lifted
// around the spine and lands as the new left-hand page.
// Phones (everything is stacked): the old page slides out to the left and
// the new one comes in from the right, like swiping between pages.
// ---------------------------------------------------------------------------

const WIDE = '(min-width: 1024px)';
const mediaMatches = (query: string): boolean =>
  typeof window !== 'undefined' && window.matchMedia(query).matches;
// The book lies open: a wide screen, or an iPhone Duo opened and held wide.
const liesOpen = (): boolean => mediaMatches(WIDE) || currentDuo() === 'open';

// A copy of an element as it looks right now. Scrolled content keeps its
// place: the position is noted on the copy and put back by `settle` once the
// copy is in the document.
const copyOf = (el: HTMLElement): HTMLElement => {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = el.querySelectorAll<HTMLElement>('*');
  const to = copy.querySelectorAll<HTMLElement>('*');
  from.forEach((node, i) => {
    if (node.scrollTop > 0 && to[i]) to[i].dataset.turnScroll = String(node.scrollTop);
  });
  // A copy must never be mistaken for the page itself.
  copy.removeAttribute('data-book');
  copy.removeAttribute('data-book-left');
  copy.removeAttribute('data-book-right');
  copy.querySelectorAll('[data-turn-layer]').forEach(layer => layer.remove());
  // Decode copied pictures before they are drawn, so none of them blinks.
  copy.querySelectorAll('img').forEach(img => {
    img.decoding = 'sync';
  });
  Object.assign(copy.style, { width: '100%', height: '100%', margin: '0', transition: 'none', flex: 'none' });
  return copy;
};

const settle = (root: HTMLElement): void => {
  root.querySelectorAll<HTMLElement>('[data-turn-scroll]').forEach(el => {
    const wanted = Number(el.dataset.turnScroll);
    el.scrollTop = wanted;
    // Should the copy be too short to scroll that far, it is made longer:
    // the text must lie exactly where it lay on the page.
    const short = wanted - el.scrollTop;
    if (short > 0.5) {
      const more = document.createElement('div');
      more.style.cssText = `height:${short}px;flex:none`;
      el.append(more);
      el.scrollTop = wanted;
    }
  });
};

const piece = (className: string, ...children: HTMLElement[]): HTMLElement => {
  const el = document.createElement('div');
  el.className = className;
  el.append(...children);
  return el;
};

// The pace of the turning page, the same curve as --turn-ease in index.html:
// how far the page has come (0-1) when `time` (0-1) of the turn has passed.
const turnProgress = (time: number): number => {
  const [x1, y1, x2, y2] = [0.42, 0, 0.3, 1];
  const curve = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (curve(x1, x2, mid) < time) low = mid;
    else high = mid;
  }
  return curve(y1, y2, (low + high) / 2);
};

type Snapshot =
  | { kind: 'book'; left: HTMLElement; right: HTMLElement }
  | { kind: 'slide'; page: HTMLElement; box: DOMRect }
  | null;

const STARS = 14;
const SLIDE = { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' };

export class BookPage extends React.Component<BookPageProps> {
  // (The project has no React typings, so the props are declared here.)
  declare readonly props: BookPageProps;
  private host = React.createRef<HTMLDivElement>();
  // Ends the turn on screen, if there is one.
  private endTurn: (() => void) | null = null;

  private part(name: string): HTMLElement | null {
    return this.host.current?.querySelector<HTMLElement>(`[data-${name}]`) ?? null;
  }

  getSnapshotBeforeUpdate(prev: BookPageProps): Snapshot {
    if (pageKeyOf(prev) === pageKeyOf(this.props)) return null;
    // A new page while the last turn is still running: that turn is over.
    this.endTurn?.();
    if (mediaMatches('(prefers-reduced-motion: reduce)')) return null;
    if (liesOpen()) {
      const left = this.part('book-left');
      const right = this.part('book-right');
      return left && right ? { kind: 'book', left: copyOf(left), right: copyOf(right) } : null;
    }
    const book = this.part('book');
    return book ? { kind: 'slide', page: copyOf(book), box: book.getBoundingClientRect() } : null;
  }

  componentDidUpdate(_prev: BookPageProps, _state: unknown, snapshot: Snapshot) {
    if (!snapshot) return;
    if (snapshot.kind === 'book') this.turnBook(snapshot.left, snapshot.right);
    else this.slide(snapshot.page, snapshot.box);
  }

  componentWillUnmount() {
    this.endTurn?.();
  }

  // Wide screens: lift the old right-hand page over to the left.
  private turnBook(oldLeft: HTMLElement, oldRight: HTMLElement) {
    const layer = this.part('turn-layer');
    const left = this.part('book-left');
    const right = this.part('book-right');
    if (!layer || !left || !right) return;
    const frame = layer.getBoundingClientRect();
    const leftBox = left.getBoundingClientRect();
    const rightBox = right.getBoundingClientRect();
    const over = (el: HTMLElement, box: DOMRect) => {
      Object.assign(el.style, {
        left: `${box.left - frame.left}px`,
        top: `${box.top - frame.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      });
      return el;
    };

    // The old picture stays on the left until the turning page covers it.
    const under = over(piece('turn-under', oldLeft), leftBox);
    const shadow = over(piece('turn-shadow'), rightBox);
    // The turning page: the old text on its front, the new picture page on
    // its back.
    const sheet = over(
      piece(
        'turn-sheet',
        piece('turn-face turn-front', oldRight),
        piece('turn-face turn-back', copyOf(left)),
        piece('turn-edge')
      ),
      rightBox
    );
    // Stardust: each star appears where the edge of the page is at that
    // moment, then drifts down and fades.
    const spine = rightBox.left - frame.left;
    const depth = 3000;
    const stars = Array.from({ length: STARS }, (_, i) => {
      const time = 0.12 + 0.72 * ((i + Math.random()) / STARS);
      const angle = Math.PI * turnProgress(time);
      const near = depth / (depth - rightBox.width * Math.sin(angle));
      const star = piece('turn-star');
      const size = 8 + Math.random() * 10;
      Object.assign(star.style, {
        left: `${spine + rightBox.width * Math.cos(angle) * near + (Math.random() - 0.5) * 20}px`,
        top: `${rightBox.top - frame.top + rightBox.height * (0.5 + (Math.random() - 0.5) * 0.9 * near)}px`,
        width: `${size}px`,
        height: `${size}px`,
        animationDelay: `calc(var(--turn) * ${time.toFixed(3)})`,
      });
      star.style.setProperty('--fall', `${30 + Math.random() * 60}px`);
      star.style.setProperty('--drift', `${(Math.random() - 0.5) * 40}px`);
      return star;
    });
    // The lifted page gets its depth from the stage; the flat pieces lie
    // outside it, so they can never be sorted in front of the page.
    const root = piece('turn', under, shadow, piece('turn-stage', sheet), ...stars);
    layer.replaceChildren(root);
    settle(root);

    let timer = 0;
    const end = () => {
      window.clearTimeout(timer);
      root.remove();
      if (this.endTurn === end) this.endTurn = null;
    };
    this.endTurn = end;
    // Landed: the copy fades into the real page (whose picture may have
    // arrived meanwhile), then everything is cleared away.
    sheet.addEventListener('animationend', event => {
      if (event.target !== sheet) return;
      root.classList.add('turn-done');
      window.clearTimeout(timer);
      timer = window.setTimeout(end, 300);
    });
    // Safety net, should the animation never report back.
    timer = window.setTimeout(end, 3000);
  }

  // Phones: the old page slides out to the left, the new one in from the right.
  private slide(oldPage: HTMLElement, box: DOMRect) {
    const host = this.host.current;
    const book = this.part('book');
    if (!host || !book || typeof book.animate !== 'function') return;

    // The old page stays where it was on screen, in a window that keeps
    // still while the document jumps to the top of the new page.
    const frame = piece('');
    Object.assign(frame.style, {
      position: 'fixed',
      zIndex: '40',
      left: `${box.left}px`,
      width: `${box.width}px`,
      top: '0',
      bottom: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
    });
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(oldPage.style, {
      position: 'absolute',
      left: '0',
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    frame.append(oldPage);
    document.body.append(frame);
    settle(frame);
    window.scrollTo({ top: 0, behavior: 'instant' });

    const clipped = host.style.overflow;
    host.style.overflow = 'hidden';
    const out = oldPage.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }],
      { ...SLIDE, fill: 'forwards' }
    );
    const into = book.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], SLIDE);

    let timer = 0;
    const end = () => {
      window.clearTimeout(timer);
      out.cancel();
      into.cancel();
      frame.remove();
      host.style.overflow = clipped;
      if (this.endTurn === end) this.endTurn = null;
    };
    this.endTurn = end;
    into.onfinish = end;
    timer = window.setTimeout(end, SLIDE.duration + 400);
  }

  render() {
    return <BookPageView {...this.props} hostRef={this.host} />;
  }
}
