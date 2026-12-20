import React from 'react';
import { Star } from 'lucide-react';

// Watercolor "being drawn" placeholder.
//
// Gemini's image API doesn't stream partial renders, so we can't show the real
// drawing in progress. Soft watercolor washes bloom across the page instead,
// so it reads as "the illustrator is at work" rather than "asset missing", and
// a reader can move on to the next page without waiting for the image.
//
// With a hero, the hero is shown in the middle with a 1-2-3 under it. The
// steps follow what has really happened, never a clock, so they can't run
// ahead of the picture: 1 the story is written (always, once the page is
// shown), 2 the hero's character sheet is done, 3 the picture itself.
// Without a hero, a pencil traces faint sketch strokes.

export interface LoaderHero {
  // The hero in the story's drawing style (components/StoryMagic.tsx heroPicture).
  picture?: string;
  // What a child calls the hero: "Nils".
  name: string;
  // The character sheet is done (or failed): step 2.
  ready: boolean;
}

const HeroSteps: React.FC<{ hero: LoaderHero }> = ({ hero }) => {
  const steps = [
    { label: 'Historien er klar', done: true },
    { label: hero.ready ? `${hero.name} er klar` : `${hero.name} gjør seg klar`, done: hero.ready },
    { label: 'Bildet males', done: false },
  ];
  const current = steps.findIndex(s => !s.done);
  return (
    <div className="relative z-10 flex flex-col items-center gap-4 bk:gap-6 w-full max-h-full px-4 py-3">
      <div className="magiboka-float w-[52%] bk:w-[44%] max-w-[13rem] aspect-square rounded-3xl overflow-hidden bg-white shadow-lg ring-4 ring-white">
        {hero.picture && (
          <img src={hero.picture} alt={hero.name} className="w-full h-full object-contain" />
        )}
      </div>
      <ol
        className="flex items-start justify-center gap-2 w-full max-w-xs"
        aria-live="polite"
        aria-label={`Steg ${current + 1} av ${steps.length}: ${steps[current].label}`}
      >
        {steps.map((s, i) => (
          <li key={s.label} className="flex-1 min-w-0 flex flex-col items-center gap-1.5 text-center">
            <span
              className={`relative w-10 h-10 bk:w-12 bk:h-12 rounded-full flex items-center justify-center font-serif font-bold text-lg bk:text-xl transition-colors duration-500 ${
                s.done
                  ? 'bg-amber-400 text-white shadow-md'
                  : i === current
                    ? 'bg-white text-indigo-600 ring-[3px] ring-indigo-400'
                    : 'bg-white/70 text-indigo-300 ring-2 ring-indigo-100'
              }`}
            >
              {i === current && (
                <span className="magiboka-ring absolute inset-0 rounded-full ring-[3px] ring-indigo-300" aria-hidden="true" />
              )}
              {s.done ? <Star className="w-5 h-5 bk:w-6 bk:h-6 fill-white" aria-hidden="true" /> : i + 1}
            </span>
            <span
              className={`text-xs bk:text-sm leading-tight font-semibold ${
                s.done ? 'text-amber-700' : i === current ? 'text-indigo-700' : 'text-indigo-300'
              }`}
            >
              {s.label}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};

const Sketch: React.FC = () => (
  <>
    {/* Sketch strokes — each stroke "draws" then fades, in sequence */}
    <svg
      viewBox="0 0 200 200"
      className="relative w-4/5 h-4/5"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <g stroke="#8a7968" strokeWidth="1.4" fill="none" strokeLinecap="round">
        <path d="M 50 120 C 60 90, 90 75, 120 85" className="magiboka-stroke" style={{ animationDelay: '0s' }} />
        <path d="M 70 110 Q 100 70, 140 95" className="magiboka-stroke" style={{ animationDelay: '0.6s' }} />
        <path d="M 55 135 C 80 150, 120 150, 150 130" className="magiboka-stroke" style={{ animationDelay: '1.2s' }} />
        <path d="M 90 95 Q 110 110, 125 100" className="magiboka-stroke" style={{ animationDelay: '1.8s' }} />
        <path d="M 60 145 L 140 145" className="magiboka-stroke" style={{ animationDelay: '2.4s' }} />
      </g>
      {/* Pencil cursor roaming the page */}
      <g className="magiboka-pencil" style={{ transformOrigin: 'center' }}>
        <g transform="translate(0,0) rotate(0)">
          <line x1="0" y1="0" x2="10" y2="10" stroke="#5b4a3f" strokeWidth="2" strokeLinecap="round" />
          <circle cx="10" cy="10" r="1.4" fill="#5b4a3f" />
        </g>
      </g>
    </svg>

    {/* Caption */}
    <div className="absolute bottom-5 left-0 right-0 text-center pointer-events-none">
      <p className="text-sm text-indigo-500/80 font-serif italic magiboka-pulse">
        Tegner bildet…
      </p>
    </div>
  </>
);

export const IllustrationLoader: React.FC<{ hero?: LoaderHero }> = ({ hero }) => (
  <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-[#fdfbf7]">
    <style>{`
      @keyframes magiboka-bloom {
        0%, 100% { transform: scale(0.6); opacity: 0; }
        20% { opacity: 0.55; }
        50% { transform: scale(1.15); opacity: 0.75; }
        80% { opacity: 0.35; }
      }
      @keyframes magiboka-stroke {
        0% { stroke-dashoffset: 220; opacity: 0; }
        15% { opacity: 0.85; }
        70% { stroke-dashoffset: 0; opacity: 0.85; }
        90% { opacity: 0.0; }
        100% { stroke-dashoffset: 0; opacity: 0; }
      }
      @keyframes magiboka-pencil {
        0%   { transform: translate(20%, 30%) rotate(-20deg); }
        25%  { transform: translate(60%, 20%) rotate(10deg); }
        50%  { transform: translate(75%, 55%) rotate(-5deg); }
        75%  { transform: translate(35%, 70%) rotate(15deg); }
        100% { transform: translate(20%, 30%) rotate(-20deg); }
      }
      @keyframes magiboka-pulse {
        0%, 100% { opacity: 0.55; }
        50%      { opacity: 1; }
      }
      @keyframes magiboka-float {
        0%, 100% { transform: translateY(0); }
        50%      { transform: translateY(-6px); }
      }
      @keyframes magiboka-ring {
        0%   { transform: scale(1); opacity: 0.8; }
        100% { transform: scale(1.45); opacity: 0; }
      }
      .magiboka-bloom { animation: magiboka-bloom 4.5s ease-in-out infinite; }
      .magiboka-stroke {
        stroke-dasharray: 220;
        stroke-dashoffset: 220;
        animation: magiboka-stroke 3.8s ease-in-out infinite;
      }
      .magiboka-pencil { animation: magiboka-pencil 8s ease-in-out infinite; }
      .magiboka-pulse  { animation: magiboka-pulse 2.2s ease-in-out infinite; }
      .magiboka-float  { animation: magiboka-float 3s ease-in-out infinite; }
      .magiboka-ring   { animation: magiboka-ring 1.6s ease-out infinite; }
      @media (prefers-reduced-motion: reduce) {
        .magiboka-float, .magiboka-ring { animation: none; }
        .magiboka-ring { display: none; }
      }
    `}</style>

    {/* Soft paper grain */}
    <div
      className="absolute inset-0 opacity-30"
      style={{
        backgroundImage:
          'radial-gradient(circle at 1px 1px, rgba(180,160,130,0.25) 1px, transparent 0)',
        backgroundSize: '18px 18px',
      }}
    />

    {/* Watercolor blooms — staggered so they feel like paint spreading */}
    <div
      className="absolute w-40 h-40 rounded-full blur-3xl magiboka-bloom"
      style={{ top: '18%', left: '22%', background: 'rgba(252,211,170,0.65)', animationDelay: '0s' }}
    />
    <div
      className="absolute w-56 h-56 rounded-full blur-3xl magiboka-bloom"
      style={{ top: '45%', left: '45%', background: 'rgba(249,183,183,0.55)', animationDelay: '1.2s' }}
    />
    <div
      className="absolute w-36 h-36 rounded-full blur-3xl magiboka-bloom"
      style={{ top: '30%', left: '65%', background: 'rgba(190,200,245,0.60)', animationDelay: '2.4s' }}
    />
    <div
      className="absolute w-44 h-44 rounded-full blur-3xl magiboka-bloom"
      style={{ top: '60%', left: '20%', background: 'rgba(200,230,200,0.55)', animationDelay: '3.0s' }}
    />

    {hero ? <HeroSteps hero={hero} /> : <Sketch />}
  </div>
);
