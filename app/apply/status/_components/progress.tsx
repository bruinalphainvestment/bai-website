export type ProgressStep = {
  key: string;
  title: string;
  state: 'done' | 'current' | 'upcoming';
};

const STATE_TEXT: Record<ProgressStep['state'], string> = {
  done: 'Completed',
  current: 'Current stage',
  upcoming: 'Upcoming',
};

/** Where an application is: a row, or one line for each stage on a phone. */
export function Progress({ steps }: { steps: ProgressStep[] }) {
  return (
    <ol role="list" className="ap-progress">
      {steps.map(({ key, title, state }) => (
        <li
          key={key}
          className="ap-progress-step"
          data-state={state}
          aria-current={state === 'current' ? 'step' : undefined}
        >
          <span className="ap-progress-title">{title}</span>{' '}
          <span className="ap-muted text-[0.9375rem]">{STATE_TEXT[state]}</span>
        </li>
      ))}
    </ol>
  );
}
