import type { FileInfo } from '@/lib/portal/data/shared';
import { MAX_UPLOAD_BYTES } from '@/lib/portal/types';

import { postFile } from './api';

export type Upload = {
  name: string;
  /** 0 to 1 while sending; null when it failed. */
  progress: number | null;
  error: string | null;
};

export function isSending(
  upload: Upload | undefined,
): upload is Upload & { progress: number } {
  return upload !== undefined && upload.progress !== null;
}

/** For failures that say it is the wrong account or none at all. */
const NEEDS_SIGN_IN =
  'This file was not uploaded. Sign in again, then choose it again.';

/** What the form does about its uploads. */
export type UploadEvents = {
  /** `current` is different. */
  onChange: () => void;
  onDone: (key: string, file: FileInfo) => void;
  /** The server doesn't take anything from this person now. */
  onLockedOut: () => void;
};

/** The files on their way to the server, or that didn't get there: one a question. */
export class Uploads {
  /** By question. A new object after every change. */
  current: Record<string, Upload> = {};
  private cancels = new Map<string, () => void>();

  constructor(
    private readonly to: { account: string; cycleId: string },
    private readonly events: UploadEvents,
  ) {}

  get isBusy(): boolean {
    return Object.values(this.current).some(isSending);
  }

  /** Any earlier upload for this question must have been cancelled. */
  async send(key: string, file: File): Promise<void> {
    const { name } = file;
    this.set(key, { name, progress: 0, error: null });
    const { reply, cancel } = postFile(
      { ...this.to, questionKey: key, file },
      (progress) => this.set(key, { name, progress, error: null }),
    );
    this.cancels.set(key, cancel);
    const result = await reply;
    // Cancelled, or replaced by another file.
    if (this.cancels.get(key) !== cancel) return;
    this.cancels.delete(key);

    if (result.ok) {
      this.set(key, null);
      this.events.onDone(key, result.file);
      return;
    }
    const { status } = result;
    // A 409 is also how it says that there are too many files.
    const needsSignIn =
      status === 401 || (status === 409 && result.error === 'account');
    this.fail(key, name, needsSignIn ? NEEDS_SIGN_IN : result.error);
    if (needsSignIn || status === 403) this.events.onLockedOut();
  }

  fail(key: string, name: string, error: string): void {
    this.set(key, { name, progress: null, error });
  }

  /** Stops an upload, or takes away what one that failed left on the page. */
  cancel(key: string): void {
    const cancel = this.cancels.get(key);
    this.cancels.delete(key);
    cancel?.();
    this.set(key, null);
  }

  /** Stops them all, without a word to a page that is gone. */
  stop(): void {
    for (const cancel of this.cancels.values()) cancel();
    this.cancels.clear();
  }

  private set(key: string, upload: Upload | null): void {
    const uploads = { ...this.current };
    if (upload) uploads[key] = upload;
    else delete uploads[key];
    this.current = uploads;
    this.events.onChange();
  }
}

/** The quick checks. The server also reads the file itself. */
export function refuseFile(file: File): string | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.doc')) {
    return 'Older Word files (.doc) are not accepted. Save it as a PDF or .docx, then upload it.';
  }
  if (!name.endsWith('.pdf') && !name.endsWith('.docx')) {
    return 'Upload a PDF or Word (.docx) file.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'This file is over 4 MB. Upload a smaller file.';
  }
  if (file.size === 0) return 'This file is empty. Choose another file.';
  return null;
}
