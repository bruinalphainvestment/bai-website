import type { FileInfo } from '@/lib/portal/data/shared';

import type {
  LatestRequest,
  LatestResponse,
  SaveResponse,
  SubmitResponse,
  WriteRequest,
} from './protocol';

const TIMEOUT_MS = 20_000;
/** Browsers refuse a bigger body on a request that may outlive its page. */
const KEEPALIVE_LIMIT = 60_000;

/** Throws when the server can't be reached or fails; every other answer is a result. */
async function post<T>(path: string, body: object): Promise<T> {
  const text = JSON.stringify(body);
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: text,
    keepalive: new Blob([text]).size < KEEPALIVE_LIMIT,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok && response.status !== 401 && response.status !== 409) {
    throw new Error(`Request failed with ${response.status}`);
  }
  return (await response.json()) as T;
}

export function postSave(body: WriteRequest): Promise<SaveResponse> {
  return post('/form/save', body);
}

export function postSubmit(body: WriteRequest): Promise<SubmitResponse> {
  return post('/form/submit', body);
}

export function postLatest(body: LatestRequest): Promise<LatestResponse> {
  return post('/form/latest', body);
}

export type UploadReply =
  | { ok: true; file: FileInfo }
  | { ok: false; status: number; error: string };

const UNREACHABLE =
  'The upload didn’t go through. Check your connection and try again.';

/** An XMLHttpRequest, because fetch can't report how much has been sent. */
export function postFile(
  input: { account: string; cycleId: string; questionKey: string; file: File },
  onProgress: (fraction: number) => void,
): { reply: Promise<UploadReply>; cancel: () => void } {
  const request = new XMLHttpRequest();
  const reply = new Promise<UploadReply>((resolve) => {
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      const body = parse(request.responseText);
      if (request.status === 201 && body.file) {
        resolve({ ok: true, file: body.file });
      } else {
        resolve({
          ok: false,
          status: request.status,
          error: body.error ?? UNREACHABLE,
        });
      }
    };
    request.onerror = () =>
      resolve({ ok: false, status: 0, error: UNREACHABLE });
    request.onabort = () => resolve({ ok: false, status: -1, error: '' });
  });

  const form = new FormData();
  form.set('file', input.file);
  form.set('account', input.account);
  form.set('cycleId', input.cycleId);
  form.set('questionKey', input.questionKey);
  request.open('POST', '/api/portal/files');
  request.send(form);
  return { reply, cancel: () => request.abort() };
}

function parse(text: string): { file?: FileInfo; error?: string } {
  try {
    return JSON.parse(text) as { file?: FileInfo; error?: string };
  } catch {
    return {};
  }
}
