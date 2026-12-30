import { useEffect, useRef } from 'react';

import type { ListItem } from '../_lib/list';
import type { Selection } from './use-selection';

/** The box that selects every applicant on screen, and no one else. */
export function SelectAll({
  shown,
  selection: { isSelected, select },
  className = '',
}: {
  shown: ListItem[];
  selection: Selection;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const ticked = shown.filter(({ id }) => isSelected(id)).length;
  const isAll = ticked > 0 && ticked === shown.length;
  const isSome = ticked > 0 && !isAll;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = isSome;
  }, [isSome]);

  return (
    <label className={`rv-select-box ${className}`}>
      <input
        ref={ref}
        type="checkbox"
        aria-label="Select all shown"
        checked={isAll}
        disabled={shown.length === 0}
        onChange={(event) => select(shown, event.target.checked)}
      />
    </label>
  );
}
