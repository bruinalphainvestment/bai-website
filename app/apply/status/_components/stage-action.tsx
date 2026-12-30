import type { StageCopy } from '@/lib/portal/types';

import { ArrowIcon } from '../../_components/icons';

/** The button an officer added to this stage, if there is one. */
export function StageAction({ copy }: { copy: StageCopy }) {
  if (!copy.ctaLabel || !copy.ctaUrl) return null;
  return (
    <a
      href={copy.ctaUrl}
      target="_blank"
      rel="noopener"
      className="ap-button mt-8 max-[26rem]:w-full"
    >
      {copy.ctaLabel}
      <span className="sr-only"> (opens in a new tab)</span>
      <ArrowIcon />
    </a>
  );
}
