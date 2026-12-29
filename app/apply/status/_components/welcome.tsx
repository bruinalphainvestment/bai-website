import type { CSSProperties } from 'react';

import type { StageCopy } from '@/lib/portal/types';

import { StageAction } from './stage-action';

/** Fixed, so the server and the browser draw the same ones. */
const FLECKS = Array.from({ length: 26 }, (_, index) => {
  const angle = (index / 26) * Math.PI * 2;
  const reach = 90 + ((index * 53) % 130);
  return {
    dx: Math.round(Math.cos(angle) * reach),
    dy: Math.round(Math.sin(angle) * reach * 0.8 + 70),
    turn: (index * 67) % 300,
    delay: ((index * 29) % 40) / 100,
    long: index % 3 === 0,
  };
});

/** An offer. The line from the club's logo climbs across the page, once. */
export function Welcome({ copy }: { copy: StageCopy }) {
  return (
    <section className="ap-welcome ap-on-navy">
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 460"
        fill="none"
        className="ap-welcome-line"
      >
        <path
          className="ap-draw"
          pathLength="1"
          d="M-10 452 L430 372 L560 412 L1064 116"
          stroke="var(--color-gold-start)"
          strokeWidth="5"
          strokeLinejoin="miter"
        />
        <path
          className="ap-appear"
          d="M1108 90 L1080 148 L1064 117 L1032 107 Z"
          fill="var(--color-gold-start)"
        />
        {FLECKS.map(({ dx, dy, turn, delay, long }) => (
          <rect
            key={`${dx} ${dy}`}
            className="ap-fleck"
            x="1070"
            y="112"
            width={long ? 16 : 8}
            height="3"
            fill={long ? 'var(--color-cream)' : 'var(--color-gold-start)'}
            style={
              {
                '--ap-dx': `${dx}px`,
                '--ap-dy': `${dy}px`,
                '--ap-turn': `${turn}deg`,
                '--ap-delay': `${delay}s`,
              } as CSSProperties
            }
          />
        ))}
      </svg>
      <div className="ap-shell relative pt-14 pb-72 md:pt-24 md:pb-80">
        <h1 className="ap-display max-w-[12ch] text-[clamp(3rem,1.6rem+6vw,6.25rem)]">
          {copy.heading}
        </h1>
        <p className="ap-lead ap-prose mt-6 max-w-[46ch]">{copy.body}</p>
        <StageAction copy={copy} />
      </div>
    </section>
  );
}
