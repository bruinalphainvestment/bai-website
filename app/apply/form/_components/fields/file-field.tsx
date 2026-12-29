'use client';

import { useState } from 'react';

import type { FileInfo } from '@/lib/portal/data/shared';
import { UPLOAD_TYPES } from '@/lib/portal/types';

import { fileSize } from '../../../_components/format';
import { FileIcon } from '../../../_components/icons';
import type { DraftStore, Upload } from '../../_lib/draft-store';
import { describedBy, fieldId, SingleField, type FieldProps } from './shell';

const ACCEPT = ['.pdf', '.docx', ...Object.values(UPLOAD_TYPES)].join(',');

export function FileField({
  store,
  file,
  upload,
  ...props
}: FieldProps<string> & {
  store: DraftStore;
  /** The file that answers this question now. */
  file: FileInfo | undefined;
  upload: Upload | undefined;
}) {
  const { question } = props;
  const { key } = question;
  const isSending = upload !== undefined && upload.progress !== null;
  const error = upload?.error ?? props.error;
  // Nobody is focused on this field when an upload fails, so say it.
  const announceError = props.announceError || Boolean(upload?.error);

  return (
    <SingleField question={question} error={error} announceError={announceError}>
      {isSending ? (
        <Sending
          id={fieldId(key)}
          upload={upload}
          onCancel={() => store.cancelUpload(key)}
        />
      ) : file ? (
        <Chosen
          inputProps={{
            id: fieldId(key),
            'aria-describedby': describedBy({ question, error }),
          }}
          file={file}
          onReplace={(next) => void store.upload(key, next)}
          onRemove={() => {
            store.removeFile(key);
            // The button that had focus is gone with the file.
            requestAnimationFrame(() =>
              document.getElementById(fieldId(key))?.focus(),
            );
          }}
        />
      ) : (
        <Dropzone
          inputProps={{
            id: fieldId(key),
            required: question.required,
            'aria-invalid': error ? true : undefined,
            'aria-describedby': describedBy(
              { question, error },
              `${fieldId(key)}-rules`,
            ),
          }}
          rulesId={`${fieldId(key)}-rules`}
          isInvalid={Boolean(error)}
          onChoose={(next) => void store.upload(key, next)}
        />
      )}
      <p role="status" className="sr-only">
        {isSending
          ? `Uploading ${upload.name}`
          : file
            ? `${file.filename} uploaded`
            : ''}
      </p>
    </SingleField>
  );
}

type InputProps = React.ComponentProps<'input'>;

function FileInput({
  onChoose,
  ...props
}: InputProps & { onChoose: (file: File) => void }) {
  return (
    <input
      {...props}
      type="file"
      accept={ACCEPT}
      onChange={(event) => {
        const file = event.target.files?.[0];
        // So that choosing the same file again still counts as a change.
        event.target.value = '';
        if (file) onChoose(file);
      }}
    />
  );
}

function Dropzone({
  inputProps,
  rulesId,
  isInvalid,
  onChoose,
}: {
  inputProps: InputProps;
  rulesId: string;
  isInvalid: boolean;
  onChoose: (file: File) => void;
}) {
  const [isOver, setIsOver] = useState(false);
  return (
    <div
      className="ap-drop"
      data-over={isOver}
      data-invalid={isInvalid}
      onDragEnter={() => setIsOver(true)}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onChoose(file);
      }}
      onDragOver={(event) => event.preventDefault()}
    >
      <p aria-hidden="true">
        <span className="font-semibold underline decoration-gold-start decoration-2 underline-offset-[0.3em]">
          Choose a file
        </span>
        <span className="hidden [@media(hover:hover)]:inline">
          {' '}
          or drop it here
        </span>
      </p>
      <p id={rulesId} className="ap-muted mt-2 text-[0.9375rem]">
        PDF or Word (.docx), up to 4 MB
      </p>
      <FileInput {...inputProps} onChoose={onChoose} />
    </div>
  );
}

function Sending({
  id,
  upload,
  onCancel,
}: {
  id: string;
  upload: Upload;
  onCancel: () => void;
}) {
  const percent = Math.round((upload.progress ?? 0) * 100);
  return (
    <div className="ap-file px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="min-w-0 break-all">{upload.name}</p>
        <button
          id={id}
          type="button"
          className="ap-text-button"
          onClick={onCancel}
        >
          Cancel upload
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={`Uploading ${upload.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="ap-meter mt-3"
      >
        <div
          className="ap-meter-fill"
          style={{ transform: `scaleX(${percent / 100})` }}
        />
      </div>
      <p aria-hidden="true" className="ap-muted mt-2 text-[0.9375rem]">
        {/* All sent, but the server is still checking and storing it. */}
        {percent === 100 ? 'Finishing' : `${percent}% uploaded`}
      </p>
    </div>
  );
}

function Chosen({
  inputProps,
  file,
  onReplace,
  onRemove,
}: {
  inputProps: InputProps;
  file: FileInfo;
  onReplace: (file: File) => void;
  onRemove: () => void;
}) {
  return (
    <div
      className="ap-file px-5 py-4"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const next = event.dataTransfer.files[0];
        if (next) onReplace(next);
      }}
    >
      <div className="flex gap-3">
        <span className="mt-0.5 text-[var(--ap-gold-ink)]">
          <FileIcon />
        </span>
        <p className="min-w-0">
          <span className="block font-semibold break-all">{file.filename}</span>
          <span className="ap-muted block text-[0.9375rem]">
            {fileSize(file.size)}, uploaded
          </span>
        </p>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6">
        <a
          href={`/api/portal/files/${file.id}`}
          target="_blank"
          rel="noopener"
          className="ap-text-button"
        >
          Open<span className="sr-only"> {file.filename}, in a new tab</span>
        </a>
        <span className="ap-text-button relative">
          <span aria-hidden="true">Replace</span>
          <FileInput
            {...inputProps}
            aria-label={`Replace ${file.filename}`}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
            onChoose={onReplace}
          />
        </span>
        <button type="button" className="ap-text-button" onClick={onRemove}>
          Remove<span className="sr-only"> {file.filename}</span>
        </button>
      </div>
    </div>
  );
}
