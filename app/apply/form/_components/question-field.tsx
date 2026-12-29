'use client';

import type { AnswerValue, Question } from '@/lib/portal/types';

import type { DraftState, DraftStore } from '../_lib/draft-store';
import {
  ConfirmField,
  DropdownField,
  MultiChoiceField,
  SingleChoiceField,
} from './fields/choice-field';
import { FileField } from './fields/file-field';
import { RankingField } from './fields/ranking-field';
import { ScaleField } from './fields/scale-field';
import type { FieldProps } from './fields/shell';
import { TextField } from './fields/text-field';

function asText(value: AnswerValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asList(value: AnswerValue | undefined): string[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

/** The control for one question, whatever its type. */
export function QuestionField({
  question,
  state,
  store,
  error,
  announceError,
  onBlur,
}: {
  question: Question;
  state: DraftState;
  store: DraftStore;
  error: string | null;
  announceError: boolean;
  onBlur: () => void;
}) {
  const value = state.answers[question.key];
  const props: Omit<FieldProps, 'value'> = {
    question,
    error,
    announceError,
    onBlur,
    onChange: (next) => store.set(question.key, next),
  };

  switch (question.type) {
    case 'singleChoice':
      return <SingleChoiceField {...props} value={asText(value)} />;
    case 'dropdown':
      return <DropdownField {...props} value={asText(value)} />;
    case 'multiChoice':
      return <MultiChoiceField {...props} value={asList(value)} />;
    case 'ranking':
      return <RankingField {...props} value={asList(value)} />;
    case 'scale':
      return <ScaleField {...props} value={asText(value)} />;
    case 'confirm':
      return <ConfirmField {...props} value={value === true} />;
    case 'file':
      return (
        <FileField
          {...props}
          value={asText(value)}
          store={store}
          file={state.files[asText(value) ?? '']}
          upload={state.uploads[question.key]}
        />
      );
    case 'shortText':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
    case 'number':
      return <TextField {...props} value={asText(value)} />;
  }
}
