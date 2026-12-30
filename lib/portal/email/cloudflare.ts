import 'server-only';

import { z } from 'zod';

import type { emailConfig } from '../env';
import type { RenderedEmail } from './template';

const REPLY_TO = 'info@bruinalphainvestment.com';
const FROM_NAME = 'Bruin Alpha Investment';
const TIMEOUT_MS = 10_000;

export type SendResult =
  | { status: 'sent' }
  | { status: 'failed'; error: string }
  /** Turned away for now, so nothing went out. */
  | { status: 'throttled'; retryAfterMs: number }
  /** No usable answer: it may or may not have gone out. */
  | { status: 'unknown'; error: string };

const responseSchema = z.object({
  success: z.boolean(),
  errors: z.array(z.object({ code: z.number() })).nullish(),
  result: z
    .object({
      permanent_bounces: z.array(z.string()).nullish(),
      suppressed_recipients: z.array(z.string()).nullish(),
    })
    .nullish(),
});

function lists(addresses: string[] | null | undefined, to: string): boolean {
  return (addresses ?? []).some(
    (address) => address.toLowerCase() === to.toLowerCase(),
  );
}

/** Reads the answer. Errors keep the code only: messages can hold an address. */
async function readResponse(
  response: Response,
  to: string,
): Promise<SendResult> {
  const parsed = responseSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success) {
    // A client error was turned away before sending, whatever its body says.
    return response.status >= 400 && response.status < 500
      ? { status: 'failed', error: `http ${response.status}` }
      : { status: 'unknown', error: `http ${response.status}, no usable body` };
  }

  const { success, errors, result } = parsed.data;
  if (!success || !response.ok) {
    const code = errors?.[0]?.code;
    return {
      status: 'failed',
      error: `http ${response.status}${code ? `, code ${code}` : ''}`,
    };
  }
  // The request can succeed for a recipient who will never get it.
  if (lists(result?.permanent_bounces, to)) {
    return { status: 'failed', error: 'the address rejected the email' };
  }
  if (lists(result?.suppressed_recipients, to)) {
    return {
      status: 'failed',
      error: 'the address is blocked by the mail service',
    };
  }
  return { status: 'sent' };
}

export async function sendEmail(
  config: NonNullable<ReturnType<typeof emailConfig>>,
  to: string,
  email: RenderedEmail,
): Promise<SendResult> {
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/email/sending/send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to,
          from: { address: config.from, name: FROM_NAME },
          reply_to: REPLY_TO,
          ...email,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      return {
        status: 'throttled',
        retryAfterMs: seconds > 0 ? seconds * 1000 : 0,
      };
    }
    return await readResponse(response, to);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return {
      status: 'unknown',
      error: timedOut ? 'timed out' : 'connection failed',
    };
  }
}
