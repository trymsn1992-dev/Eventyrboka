import React, { useEffect, useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { Fold } from '../services/fold';

// The cover of the book, on a phone that folds (services/fold.ts).
//
// Folded: the cover fills the outer screen, and the story waits behind it.
// Opened: the cover lies on the right half for a moment, then swings around
// the fold to the left like the cover of a real book, and the first spread
// lies open underneath.

interface FoldCoverProps {
  fold: Fold;
  title: string;
  // "Les her likevel": read on the folded phone after all.
  onReadClosed: () => void;
}

const OPEN_MS = 1400;

const STARS = [
  { left: '14%', top: '16%', size: 10, delay: '0s' },
  { left: '82%', top: '12%', size: 14, delay: '0.6s' },
  { left: '72%', top: '30%', size: 8, delay: '1.2s' },
  { left: '20%', top: '72%', size: 12, delay: '0.3s' },
  { left: '86%', top: '78%', size: 9, delay: '0.9s' },
  { left: '50%', top: '88%', size: 7, delay: '1.5s' },
];

const Cover: React.FC<{ title: string; hint?: React.ReactNode }> = ({ title, hint }) => (
  <div className="fold-cover-face absolute inset-0 flex flex-col items-center justify-between overflow-hidden px-8 py-10 text-center">
    {/* The spine, and the gold frame pressed into the cover. */}
    <div className="absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-black/50 via-black/10 to-transparent" />
    <div className="absolute inset-4 left-7 rounded-xl border-2 border-amber-300/70" />
    <div className="absolute inset-6 left-9 rounded-lg border border-amber-300/30" />
    {STARS.map((star, i) => (
      <span
        key={i}
        aria-hidden="true"
        className="fold-cover-star absolute bg-amber-200"
        style={{ left: star.left, top: star.top, width: star.size, height: star.size, animationDelay: star.delay }}
      />
    ))}
    <p className="relative mt-8 font-serif text-sm font-bold uppercase tracking-[0.35em] text-amber-300/80">
      Magiboka
    </p>
    <div className="relative px-4">
      <Sparkles aria-hidden="true" className="mx-auto mb-4 h-8 w-8 text-amber-300" />
      <h1 className="font-serif text-3xl font-bold leading-tight text-amber-100">{title}</h1>
      <div className="mx-auto mt-5 h-px w-24 bg-amber-300/60" />
    </div>
    <div className="relative min-h-[5.5rem]">{hint}</div>
  </div>
);

export const FoldCover: React.FC<FoldCoverProps> = ({ fold, title, onReadClosed }) => {
  // 'cover': the book is shut. 'opening': the cover is swinging. 'landed': it
  // lies on the left and fades into the page beneath. 'open': gone.
  const [phase, setPhase] = useState<'cover' | 'opening' | 'landed' | 'open'>('cover');

  useEffect(() => {
    if (fold !== 'open') {
      setPhase('cover');
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPhase('open');
      return;
    }
    // A moment with the shut book on the right half, then it opens.
    const lift = window.setTimeout(() => setPhase('opening'), 450);
    const land = window.setTimeout(() => setPhase('landed'), 450 + OPEN_MS);
    const done = window.setTimeout(() => setPhase('open'), 450 + OPEN_MS + 350);
    return () => {
      window.clearTimeout(lift);
      window.clearTimeout(land);
      window.clearTimeout(done);
    };
  }, [fold]);

  if (phase === 'open' || fold === 'none') return null;

  const styles = (
    <style>{`
      .fold-cover-face {
        background:
          radial-gradient(120% 80% at 50% 0%, #1b2a6b 0%, rgba(27,42,107,0) 60%),
          linear-gradient(160deg, #06154a 0%, #000c31 55%, #00081f 100%);
      }
      .fold-cover-star {
        clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
        animation: foldTwinkle 2.4s ease-in-out infinite;
      }
      @keyframes foldTwinkle {
        0%, 100% { opacity: 0.25; transform: scale(0.7); }
        50% { opacity: 1; transform: scale(1); }
      }
      @keyframes foldHint {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-4px); }
      }
      .fold-stage { perspective: 2600px; }
      .fold-sheet {
        transform-origin: left center;
        transform-style: preserve-3d;
        will-change: transform;
      }
      .fold-sheet-opening { animation: foldSwing ${OPEN_MS}ms cubic-bezier(0.42, 0, 0.3, 1) forwards; }
      @keyframes foldSwing {
        from { transform: rotateY(0deg); }
        to   { transform: rotateY(-180deg); }
      }
      .fold-side {
        position: absolute;
        inset: 0;
        overflow: hidden;
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
      }
      /* The inside of the cover: the patterned paper glued to it. */
      .fold-inside {
        transform: rotateY(180deg);
        background-color: #f3ead7;
        background-image:
          radial-gradient(circle at 12px 12px, rgba(180,140,60,0.28) 2px, transparent 2.5px),
          linear-gradient(to left, rgba(0,0,0,0.22), rgba(0,0,0,0) 18%);
        background-size: 24px 24px, 100% 100%;
      }
      html.dark .fold-inside { background-color: #2a3350; }
      .fold-opened { transition: opacity 300ms ease-out; }
      .fold-landed { opacity: 0; }
      @media (prefers-reduced-motion: reduce) {
        .fold-cover-star { animation: none; }
      }
    `}</style>
  );

  // Folded: the cover fills the screen.
  if (fold === 'closed') {
    return (
      <div className="fixed inset-0 z-30 bg-[#00081f]" role="dialog" aria-label="Boka er klar">
        {styles}
        <Cover
          title={title}
          hint={
            <>
              <p
                className="flex items-center justify-center gap-2 text-lg font-bold text-amber-100"
                style={{ animation: 'foldHint 1.8s ease-in-out infinite' }}
              >
                <BookOpen aria-hidden="true" className="h-6 w-6 text-amber-300" />
                Åpne mobilen for å lese
              </p>
              <button
                type="button"
                onClick={onReadClosed}
                className="mt-4 text-sm text-indigo-200/70 underline decoration-dotted underline-offset-4"
              >
                Les her likevel
              </button>
            </>
          }
        />
      </div>
    );
  }

  // Opened: the shut book lies on the right half, and its cover swings over
  // to the left. The left half stays covered until the cover has landed.
  const opening = phase !== 'cover';
  return (
    <div
      className={`fold-opened fixed inset-0 z-30 pointer-events-none ${phase === 'landed' ? 'fold-landed' : ''}`}
      aria-hidden="true"
    >
      {styles}
      <div className="absolute inset-y-0 left-0 w-1/2 bg-[#e8e6e1] dark:bg-[#15161a]" />
      <div className="fold-stage absolute inset-0">
        <div className={`fold-sheet absolute inset-y-0 left-1/2 w-1/2 ${opening ? 'fold-sheet-opening' : ''}`}>
          <div className="fold-side">
            <Cover title={title} />
          </div>
          <div className="fold-side fold-inside" />
        </div>
      </div>
    </div>
  );
};
