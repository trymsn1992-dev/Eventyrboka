import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Pointer, ScrollText, Sparkles } from 'lucide-react';
import { StoryOptions } from '../types';
import { MORAL_ART } from './SetupScreen';
import { heroPicture, storyMessages } from './StoryMagic';

// The book on an iPhone Duo (services/duo.ts).
//
// Folded, the outer screen is the cover of the book. While the story is
// made, the hero and the moral float in front of it and their stardust goes
// into the book. When the first page is ready they sink into it, and the
// title comes up in gold: the book is ready, and the phone is opened to read.
//
// Opened and held wide, the shut book lies on the right half of the big
// screen. Its cover swings around the fold to the left like the cover of a
// real book, and the first spread lies open underneath. When the phone was
// just unfolded, that happens by itself; when the phone was open already,
// a tap on the book opens it.
//
// Folding the phone after a choice turns the page (App.tsx): the cover says
// what was chosen, and the book opens on the new page.

export type DuoBookStage =
  | 'making' // the story is being made
  | 'ready' // the book is ready, and shut
  | 'unfolded'; // the phone has just been opened: the book opens at once

interface DuoBookProps {
  // The outer screen (folded), or the right half of the big one (opened).
  screen: 'outer' | 'inner';
  stage: DuoBookStage;
  options: StoryOptions | null;
  title: string;
  // The book has been read already; folding the phone shut it again.
  again: boolean;
  // Folding the phone turned the page: the choice, and whether the new page
  // is still being written.
  turned?: { label: string; writing: boolean } | null;
  // The colour of the table the book lies on.
  table: string;
  // «Les her likevel»: read on the folded phone after all.
  onReadHere: () => void;
  // The cover has opened, and the story lies open.
  onOpened: () => void;
}

const OPEN_MS = 1400;
// A moment with the shut book on screen before an unfolded phone opens it.
const PAUSE_MS = 450;

const STARS = [
  { left: '14%', top: '13%', size: 10, delay: '0s' },
  { left: '84%', top: '10%', size: 14, delay: '0.6s' },
  { left: '76%', top: '34%', size: 8, delay: '1.2s' },
  { left: '18%', top: '46%', size: 9, delay: '1.8s' },
  { left: '22%', top: '80%', size: 12, delay: '0.3s' },
  { left: '86%', top: '76%', size: 9, delay: '0.9s' },
];

// Stardust from the hero (side -1) and the moral (side 1) into the book.
const SPARKS = [-1, 1].flatMap(side =>
  Array.from({ length: 6 }, (_, i) => ({
    side,
    delay: 1.2 + i * 0.37 + (side === 1 ? 0.18 : 0),
    size: 7 + ((i * 5) % 7),
    colour: ['#fde68a', '#fbbf24', '#c4b5fd'][i % 3],
  }))
);

const STYLES = `
  .duo-cover {
    position: absolute;
    inset: 0;
    container-type: size;
    display: flex;
    flex-direction: column;
    align-items: center;
    overflow: hidden;
    text-align: center;
    padding: 6cqmin 6cqmin 5cqmin 8cqmin;
    color: #fef3c7;
    background:
      radial-gradient(120% 80% at 50% 0%, #1b2a6b 0%, rgba(27,42,107,0) 60%),
      linear-gradient(160deg, #06154a 0%, #000c31 55%, #00081f 100%);
  }
  /* The spine, and the gold frame pressed into the cover. */
  .duo-spine {
    position: absolute;
    inset-block: 0;
    left: 0;
    width: 6cqmin;
    background: linear-gradient(to right, rgba(0,0,0,0.55), rgba(0,0,0,0.12) 60%, rgba(0,0,0,0));
  }
  .duo-frame {
    position: absolute;
    inset: 3.5cqmin 3.5cqmin 3.5cqmin 7cqmin;
    border: 2px solid rgba(252,211,77,0.7);
    border-radius: 3cqmin;
    pointer-events: none;
  }
  .duo-frame-inner {
    inset: 5.5cqmin 5.5cqmin 5.5cqmin 9cqmin;
    border-width: 1px;
    border-color: rgba(252,211,77,0.3);
    border-radius: 2cqmin;
  }
  .duo-star {
    position: absolute;
    background: #fde68a;
    clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
    animation: duo-twinkle 2.4s ease-in-out infinite;
  }
  @keyframes duo-twinkle {
    0%, 100% { opacity: 0.25; transform: scale(0.7); }
    50% { opacity: 1; transform: scale(1); }
  }
  .duo-brand {
    position: relative;
    margin-top: 3cqmin;
    font-family: 'Lora', serif;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.35em;
    font-size: clamp(11px, 3.4cqmin, 15px);
    color: rgba(252,211,77,0.8);
  }

  /* Where the hero and the moral float, and where the title comes up. */
  .duo-middle {
    position: relative;
    flex: 1;
    width: 100%;
    min-height: 0;
    --ring-y: 27%;
    --title-y: 60%;
    --hero-x: calc(50% - 21cqmin);
    --moral-x: calc(50% + 21cqmin);
  }
  /* A cover lying on its side: the two float on either side of the title. */
  @container (min-aspect-ratio: 5/4) {
    .duo-middle { --ring-y: 50%; --title-y: 50%; --hero-x: 17%; --moral-x: 83%; }
  }
  .duo-title {
    position: absolute;
    left: 0;
    right: 0;
    top: var(--title-y);
    transform: translateY(-50%);
    padding: 0 6cqmin;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .duo-title h1 {
    font-family: 'Lora', serif;
    font-weight: 700;
    line-height: 1.15;
    font-size: clamp(22px, 8.5cqmin, 40px);
    color: #fef3c7;
    text-shadow: 0 0 18px rgba(251,191,36,0.35);
    text-wrap: balance;
  }
  .duo-title-star { width: 7cqmin; height: 7cqmin; color: #fcd34d; margin-bottom: 3cqmin; }
  .duo-rule { width: 22cqmin; height: 1px; margin-top: 4cqmin; background: rgba(252,211,77,0.6); }
  .is-making .duo-title { opacity: 0; }
  .made-here.is-ready .duo-title { animation: duo-title-in 0.9s ease-out 0.55s both; }
  @keyframes duo-title-in {
    from { opacity: 0; transform: translateY(-50%) scale(0.92); filter: blur(4px); }
    to { opacity: 1; transform: translateY(-50%); filter: none; }
  }

  /* The light in the book while the story is written into it. */
  .duo-glow {
    position: absolute;
    left: 50%;
    top: var(--title-y);
    width: 50cqmin;
    height: 50cqmin;
    margin: -25cqmin 0 0 -25cqmin;
    border-radius: 9999px;
    background: radial-gradient(circle, rgba(253,230,138,0.6) 0%, rgba(251,191,36,0.22) 40%, rgba(251,191,36,0) 70%);
    opacity: 0;
    pointer-events: none;
  }
  .is-making .duo-glow, .is-writing .duo-glow { animation: duo-pulse 2.4s ease-in-out infinite; }
  .made-here.is-ready .duo-glow { animation: duo-flash 1.3s ease-out both; }
  @keyframes duo-pulse {
    0%, 100% { opacity: 0.5; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1.08); }
  }
  @keyframes duo-flash {
    0% { opacity: 1; transform: scale(0.9); }
    40% { opacity: 1; transform: scale(1.5); }
    100% { opacity: 0; transform: scale(1.9); }
  }

  /* The hero and the moral, each in a glowing ring. */
  .duo-who {
    position: absolute;
    top: var(--ring-y);
    width: 32cqmin;
    display: flex;
    flex-direction: column;
    align-items: center;
    transform: translate(-50%, -50%);
    animation: duo-arrive 0.9s cubic-bezier(0.2, 0.9, 0.3, 1.25) both;
  }
  .duo-hero { left: var(--hero-x); --from: -70%; animation-delay: 0.15s; }
  .duo-moral { left: var(--moral-x); --from: 70%; animation-delay: 0.5s; }
  @keyframes duo-arrive {
    from { opacity: 0; transform: translate(calc(-50% + var(--from)), -30%) scale(0.3) rotate(-12deg); }
  }
  /* Ready: they sink into the book. */
  .is-ready .duo-who { animation: duo-gather 0.75s cubic-bezier(0.5, 0, 0.75, 0) forwards; }
  .is-ready .duo-moral { animation-delay: 0.08s; }
  @keyframes duo-gather {
    to { left: 50%; top: var(--title-y); transform: translate(-50%, -50%) scale(0.12); opacity: 0; }
  }
  .duo-float {
    position: relative;
    width: 24cqmin;
    aspect-ratio: 1;
    animation: duo-bob 4.5s ease-in-out infinite;
  }
  .duo-moral .duo-float { animation-delay: -2.2s; }
  @keyframes duo-bob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-7%); }
  }
  .duo-ring {
    position: absolute;
    inset: 0;
    border-radius: 9999px;
    background: conic-gradient(from 0deg, #fbbf24, #f472b6, #818cf8, #34d399, #fbbf24);
    box-shadow: 0 0 22px rgba(251,191,36,0.55), 0 0 50px rgba(167,139,250,0.45);
    animation: duo-spin 9s linear infinite;
  }
  @keyframes duo-spin { to { transform: rotate(360deg); } }
  .duo-face {
    position: absolute;
    inset: 4px;
    border-radius: 9999px;
    overflow: hidden;
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .duo-face img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .duo-label {
    margin-top: 2cqmin;
    max-width: 100%;
    font-size: clamp(11px, 3.4cqmin, 14px);
    line-height: 1.2;
    color: #fef3c7;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* Stardust: from the two into the book. */
  .duo-spark {
    position: absolute;
    left: var(--x);
    top: var(--ring-y);
    opacity: 0;
    clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
    animation: duo-spark 2.2s cubic-bezier(0.5, 0, 0.8, 0.6) infinite;
  }
  @keyframes duo-spark {
    0% { left: var(--x); top: var(--ring-y); opacity: 0; transform: scale(1) rotate(0deg); }
    15%, 80% { opacity: 1; }
    100% { left: 50%; top: var(--title-y); opacity: 0; transform: scale(0.4) rotate(220deg); }
  }
  .is-ready .duo-spark { display: none; }

  /* Below the title: what is going on, and what to do. */
  .duo-hint {
    position: relative;
    min-height: 24cqmin;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2.2cqmin;
    padding-bottom: 2cqmin;
  }
  .duo-hint h2 {
    font-family: 'Lora', serif;
    font-weight: 700;
    font-size: clamp(18px, 6.2cqmin, 28px);
    color: #fde68a;
  }
  .duo-message { min-height: 1.4em; font-size: clamp(12px, 3.8cqmin, 16px); color: #c7d2fe; animation: duo-message 0.5s ease-out both; }
  @keyframes duo-message { from { opacity: 0; transform: translateY(6px); } }
  .made-here .duo-later { animation: duo-message 0.6s ease-out 1.1s both; }
  .duo-do {
    display: flex;
    align-items: center;
    gap: 2cqmin;
    font-weight: 700;
    font-size: clamp(15px, 4.8cqmin, 20px);
    color: #fef3c7;
  }
  .duo-do svg { width: 1.3em; height: 1.3em; color: #fcd34d; animation: duo-hop 1.8s ease-in-out infinite; }
  @keyframes duo-hop {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-4px); }
  }
  .duo-read-here {
    font-size: clamp(12px, 3.6cqmin, 14px);
    color: rgba(199,210,254,0.75);
    text-decoration: underline dotted;
    text-underline-offset: 4px;
  }

  /* Opened: the cover swings around the fold. */
  .duo-stage { perspective: 2600px; }
  .duo-sheet {
    transform-origin: left center;
    transform-style: preserve-3d;
    will-change: transform;
  }
  .duo-sheet[role='button'] { cursor: pointer; }
  /* Where the open book will lie (BookPage): 6px in from the edges. */
  .duo-sheet .duo-side { border-radius: 0 6px 6px 0; }
  .duo-sheet .duo-side:first-child { box-shadow: 0 12px 32px rgba(0,0,0,0.45); }
  .duo-nudge { animation: duo-nudge 3.4s ease-in-out 1.2s infinite; }
  @keyframes duo-nudge {
    0%, 72%, 100% { transform: rotateY(0deg); }
    82% { transform: rotateY(-14deg); }
    90% { transform: rotateY(-3deg); }
  }
  .duo-swinging { animation: duo-swing ${OPEN_MS}ms cubic-bezier(0.42, 0, 0.3, 1) forwards; }
  @keyframes duo-swing {
    from { transform: rotateY(0deg); }
    to { transform: rotateY(-180deg); }
  }
  .duo-side {
    position: absolute;
    inset: 0;
    overflow: hidden;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
  }
  /* The inside of the cover: the patterned paper glued to it. */
  .duo-inside {
    transform: rotateY(180deg);
    background-color: #f3ead7;
    background-image:
      radial-gradient(circle at 12px 12px, rgba(180,140,60,0.28) 2px, transparent 2.5px),
      linear-gradient(to left, rgba(0,0,0,0.22), rgba(0,0,0,0) 18%);
    background-size: 24px 24px, 100% 100%;
  }
  .duo-book { transition: opacity 320ms ease-out; }
  .duo-landed { opacity: 0; }

  @media (prefers-reduced-motion: reduce) {
    .duo-book *, .duo-book *::before, .duo-book *::after { animation: none !important; }
    .is-ready .duo-who { display: none; }
  }
`;

// The hero and the moral in front of the cover, and their stardust.
const Makers: React.FC<{ options: StoryOptions }> = ({ options }) => {
  const hero = heroPicture(options);
  const moral = MORAL_ART[options.metaphor];
  return (
    <>
      <div className="duo-who duo-hero">
        <div className="duo-float">
          <span className="duo-ring" aria-hidden="true" />
          <span className="duo-face">
            {hero ? <img src={hero} alt="" /> : <Sparkles className="w-1/2 h-1/2 text-amber-400" aria-hidden="true" />}
          </span>
        </div>
        <p className="duo-label font-bold">{options.character}</p>
      </div>
      <div className="duo-who duo-moral">
        <div className="duo-float">
          <span className="duo-ring" aria-hidden="true" />
          <span className="duo-face">
            {moral ? <img src={moral} alt="" /> : <ScrollText className="w-1/2 h-1/2 text-indigo-500" aria-hidden="true" />}
          </span>
        </div>
        <p className="duo-label font-serif italic">«{options.metaphor}»</p>
      </div>
      {SPARKS.map((spark, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="duo-spark"
          style={
            {
              '--x': spark.side === -1 ? 'var(--hero-x)' : 'var(--moral-x)',
              width: spark.size,
              height: spark.size,
              margin: `${-spark.size / 2}px 0 0 ${-spark.size / 2}px`,
              background: spark.colour,
              animationDelay: `${spark.delay}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </>
  );
};

export const DuoBook: React.FC<DuoBookProps> = ({
  screen,
  stage,
  options,
  title,
  again,
  turned = null,
  table,
  onReadHere,
  onOpened,
}) => {
  // Made while on screen: the hero and the moral are in front of the book,
  // and sink into it when it is ready. After that the book just lies there,
  // also when it moves from the outer screen to the big one.
  const [madeHere, setMadeHere] = useState(stage === 'making');
  useEffect(() => {
    if (stage === 'making' || !madeHere) return;
    const timer = window.setTimeout(() => setMadeHere(false), 1900);
    return () => window.clearTimeout(timer);
  }, [stage, madeHere]);
  // The cover: shut, swinging over, or landed on the left (and fading into
  // the page beneath).
  const [swing, setSwing] = useState<'shut' | 'opening' | 'landed'>('shut');

  // What is said while the story is made.
  const messages = useMemo(() => storyMessages(options?.character ?? 'Helten'), [options?.character]);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (stage !== 'making') return;
    const timer = window.setInterval(() => setStep(s => s + 1), 3200);
    return () => window.clearInterval(timer);
  }, [stage]);

  const open = () => {
    if (swing !== 'shut') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onOpened();
      return;
    }
    setSwing('opening');
  };

  // Folded again while the cover was swinging: it is shut.
  useEffect(() => {
    if (screen === 'outer') setSwing('shut');
  }, [screen]);

  // The phone was just unfolded: that is the opening of the book.
  useEffect(() => {
    if (screen !== 'inner' || stage !== 'unfolded' || swing !== 'shut') return;
    const timer = window.setTimeout(open, PAUSE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, stage, swing]);

  // Over: the cover lands, fades into the page beneath, and is gone. (One
  // step at a time, so landing does not call off the last step.)
  useEffect(() => {
    if (swing === 'shut') return;
    const timer =
      swing === 'opening'
        ? window.setTimeout(() => setSwing('landed'), OPEN_MS)
        : window.setTimeout(onOpened, 330);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swing]);

  let hint: React.ReactNode = null;
  if (stage === 'making') {
    hint = (
      <>
        <h2>Eventyret blir til</h2>
        <p key={step} className="duo-message">
          {messages[step % messages.length]}
        </p>
      </>
    );
  } else if (stage === 'ready' && screen === 'outer' && turned?.writing) {
    hint = (
      <>
        <h2>Neste side blir til</h2>
        <p className="duo-message">Du valgte: {turned.label}</p>
      </>
    );
  } else if (stage === 'ready' && screen === 'outer' && turned) {
    hint = (
      <div className="duo-later flex flex-col items-center gap-[2.2cqmin]">
        <p className="duo-message">Du valgte: {turned.label}</p>
        <h2>Neste side er klar!</h2>
        <p className="duo-do">
          <BookOpen aria-hidden="true" />
          Åpne mobilen for å lese videre
        </p>
        <button type="button" onClick={onReadHere} className="duo-read-here mt-[1cqmin]">
          Les her likevel
        </button>
      </div>
    );
  } else if (stage === 'ready' && screen === 'outer') {
    hint = (
      <div className="duo-later flex flex-col items-center gap-[2.2cqmin]">
        {!again && <h2>Boka er klar!</h2>}
        <p className="duo-do">
          <BookOpen aria-hidden="true" />
          {again ? 'Åpne mobilen for å lese videre' : 'Åpne mobilen for å lese'}
        </p>
        <button type="button" onClick={onReadHere} className="duo-read-here mt-[1cqmin]">
          Les her likevel
        </button>
      </div>
    );
  } else if (stage === 'ready') {
    hint = (
      <div className="duo-later flex flex-col items-center gap-[2.2cqmin]">
        {!again && <h2>Boka er klar!</h2>}
        <p className="duo-do">
          <Pointer aria-hidden="true" />
          Trykk på boka for å åpne
        </p>
      </div>
    );
  }

  const face = (
    <div
      className={`duo-cover ${stage === 'making' ? 'is-making' : 'is-ready'} ${madeHere ? 'made-here' : ''} ${
        turned?.writing ? 'is-writing' : ''
      }`}
    >
      <div className="duo-spine" aria-hidden="true" />
      <div className="duo-frame" aria-hidden="true" />
      <div className="duo-frame duo-frame-inner" aria-hidden="true" />
      {STARS.map((star, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="duo-star"
          style={{ left: star.left, top: star.top, width: star.size, height: star.size, animationDelay: star.delay }}
        />
      ))}
      <p className="duo-brand">Magiboka</p>
      <div className="duo-middle">
        <div className="duo-glow" aria-hidden="true" />
        {madeHere && options && <Makers options={options} />}
        <div className="duo-title">
          <Sparkles aria-hidden="true" className="duo-title-star" />
          <h1>{title}</h1>
          <div className="duo-rule" aria-hidden="true" />
        </div>
      </div>
      <div className="duo-hint" aria-live="polite">
        {hint}
      </div>
    </div>
  );

  // Folded: the cover is the whole outer screen.
  if (screen === 'outer') {
    return (
      <div
        className="duo-book fixed inset-0 z-50 bg-[#00081f]"
        role={stage === 'making' ? 'status' : 'dialog'}
        aria-label={stage === 'making' ? 'Eventyret blir til' : 'Boka er klar'}
      >
        <style>{STYLES}</style>
        {face}
      </div>
    );
  }

  // Opened: the shut book lies on the right half, and its cover swings over
  // to the left. The left half is the table until the cover has landed.
  const tappable = stage === 'ready' && swing === 'shut';
  return (
    <div className={`duo-book fixed inset-0 z-50 ${swing === 'landed' ? 'duo-landed' : ''}`}>
      <style>{STYLES}</style>
      <div
        className={`absolute inset-y-0 left-0 ${stage === 'making' ? 'w-full' : 'w-1/2'}`}
        style={{ background: table }}
      />
      <div className="duo-stage absolute inset-0">
        <div
          className={`duo-sheet absolute top-[6px] bottom-[6px] left-1/2 right-[6px] ${
            swing !== 'shut' ? 'duo-swinging' : tappable ? 'duo-nudge' : ''
          }`}
          role={tappable ? 'button' : undefined}
          tabIndex={tappable ? 0 : undefined}
          aria-label={tappable ? 'Åpne boka' : undefined}
          onClick={tappable ? open : undefined}
          onKeyDown={
            tappable
              ? event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    open();
                  }
                }
              : undefined
          }
        >
          <div className="duo-side">{face}</div>
          <div className="duo-side duo-inside" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
};
