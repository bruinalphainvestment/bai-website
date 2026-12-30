import type { ListItem } from '../_lib/list';
import { AllCheckbox } from './all-checkbox';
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
  return (
    <label className={`rv-select-box ${className}`}>
      <AllCheckbox
        aria-label="Select all shown"
        ticked={shown.filter(({ id }) => isSelected(id)).length}
        total={shown.length}
        onTick={(isTicked) => select(shown, isTicked)}
      />
    </label>
  );
}
