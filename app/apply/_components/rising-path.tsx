import type { CSSProperties } from 'react';

export type PathStep = {
  key: string;
  title: string;
  body?: string | null;
  /** Leave it out when the path is not about one application. */
  state?: 'done' | 'current' | 'upcoming';
};

/** How far down the drawing each point sits: a climb that ends at the top. */
function height(index: number, steps: number): number {
  const progress = index / steps;
  return Number((0.92 - 0.82 * progress ** 1.35).toFixed(3));
}

/**
 * A 2px line through the points, at any size: along the top, then back along
 * the bottom.
 */
function line(points: { x: number; y: number }[]): string {
  const edge = (offset: string) =>
    points.map(({ x, y }) => `${x * 100}% calc(${y * 100}% ${offset})`);
  return `polygon(${[...edge('- 1px'), ...edge('+ 1px').reverse()].join(', ')})`;
}

const STATE_TEXT = {
  done: 'Done',
  current: 'You are here',
  upcoming: 'Still to come',
} as const;

/**
 * The process as one rising line, after the arrow in the club's logo. On a
 * phone it is a plain line down the side.
 */
export function RisingPath({ steps }: { steps: PathStep[] }) {
  const total = steps.length;
  const points = [...steps.keys(), total].map((index) => ({
    x: index / total,
    y: height(index, total),
  }));
  const current = steps.findIndex((step) => step.state === 'current');
  const tracksOne = steps.some((step) => step.state !== undefined);
  const reached = !tracksOne || current === -1 ? points : points.slice(0, current + 1);

  return (
    <div
      className="relative"
      style={
        {
          '--ap-steps': total,
          '--ap-rise': 'clamp(8rem, 13vw, 11.5rem)',
          ...(tracksOne ? { '--ap-path-rest': 'rgb(0 33 71 / 0.2)' } : {}),
        } as CSSProperties
      }
    >
      <div aria-hidden="true" className="ap-path-line">
        <span className="bg-navy/20" style={{ clipPath: line(points) }} />
        <span
          className="bg-[var(--ap-gold)]"
          style={{ clipPath: line(reached) }}
        />
      </div>
      <ol className="ap-path">
        {steps.map((step, index) => (
          <li
            key={step.key}
            className="ap-path-step"
            data-state={step.state}
            data-passed={!tracksOne || index < current || current === -1}
            aria-current={step.state === 'current' ? 'step' : undefined}
            style={
              {
                '--ap-x': index / total,
                '--ap-y': height(index, total),
              } as CSSProperties
            }
          >
            <span aria-hidden="true" className="ap-path-drop" />
            <span aria-hidden="true" className="ap-path-node" />
            <h3 className="ap-display ap-subtitle">
              {step.title}
              {step.state ? (
                <span className="sr-only">. {STATE_TEXT[step.state]}</span>
              ) : null}
            </h3>
            {step.body ? (
              <p className="ap-muted ap-prose mt-2 max-w-[34ch]">{step.body}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
