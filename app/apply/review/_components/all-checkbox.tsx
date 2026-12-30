import { useEffect, useRef } from 'react';

/** The box above a list of boxes: ticked when all of them are, and half when some are. */
export function AllCheckbox({
  ticked,
  total,
  onTick,
  'aria-label': label,
}: {
  ticked: number;
  total: number;
  onTick: (isTicked: boolean) => void;
  'aria-label'?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const isSome = ticked > 0 && ticked < total;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = isSome;
  }, [isSome]);

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={total > 0 && ticked === total}
      disabled={total === 0}
      onChange={(event) => onTick(event.target.checked)}
    />
  );
}
