import type { FileInfo } from '@/lib/portal/data/shared';
import { formatSize } from '@/lib/portal/format';
import { UPLOAD_TYPES } from '@/lib/portal/types';

/** Browsers show a PDF; a Word file can only be downloaded. */
export function isPdf(file: FileInfo): boolean {
  return file.contentType === UPLOAD_TYPES.pdf;
}

export function fileUrl(file: FileInfo): string {
  return `/api/portal/files/${file.id}`;
}

export function FileLink({ file }: { file: FileInfo }) {
  const pdf = isPdf(file);
  return (
    <>
      <a
        href={fileUrl(file)}
        {...(pdf
          ? { target: '_blank', rel: 'noopener' }
          : { download: file.filename })}
        className="rv-plain"
      >
        {file.filename}
        <span className="sr-only">
          {pdf ? ' (opens in a new tab)' : ' (downloads)'}
        </span>
      </a>{' '}
      <span className="ap-muted whitespace-nowrap">
        {pdf ? 'PDF' : 'Word'}, {formatSize(file.size)}
      </span>
    </>
  );
}
