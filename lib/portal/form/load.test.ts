import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LANDING } from './defaults';
import { loadCycle, loadPortal } from './load';

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock('@/sanity/lib/client', () => ({
  client: { withConfig: () => ({ fetch }) },
}));

// Braces matter: Vitest would call a returned function as cleanup.
beforeEach(() => {
  fetch.mockReset();
});

describe('loadPortal', () => {
  it('returns the landing copy and the complete current cycle', async () => {
    fetch.mockResolvedValue({
      heading: 'Join us',
      currentCycle: { _id: 'c', title: 'Winter' },
    });
    const { landing, cycle } = await loadPortal();
    expect(landing.heading).toBe('Join us');
    expect(cycle).toMatchObject({ id: 'c', title: 'Winter' });
    expect(cycle?.emails.received.subject).toBeTruthy();
  });

  it('has no cycle when none is chosen or nothing is published yet', async () => {
    fetch.mockResolvedValueOnce({ heading: 'Join us', currentCycle: null });
    expect((await loadPortal()).cycle).toBeNull();
    fetch.mockResolvedValueOnce(null);
    expect(await loadPortal()).toEqual({
      landing: DEFAULT_LANDING,
      cycle: null,
    });
  });

  it('throws when Sanity is down', async () => {
    fetch.mockRejectedValue(new Error('down'));
    await expect(loadPortal()).rejects.toThrow('down');
    await expect(loadCycle('c')).rejects.toThrow('down');
  });
});

describe('loadCycle', () => {
  it('asks for one id, tagged and refreshed every minute', async () => {
    fetch.mockResolvedValue(null);
    expect(await loadCycle('missing')).toBeNull();
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      { id: 'missing' },
      {
        next: {
          revalidate: 60,
          tags: ['applicationPortal', 'applicationCycle'],
        },
      },
    );
  });

  it('skips the cache when asked to', async () => {
    fetch.mockResolvedValue(null);
    await loadCycle('c', { fresh: true });
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      { id: 'c' },
      { cache: 'no-store' },
    );
  });
});

describe('a shared fresh read', () => {
  const shared = (id: string) => loadCycle(id, { fresh: 'shared' });

  beforeEach(() => {
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  it('is one read for 15 seconds, also while it is under way', async () => {
    let answer: (cycle: object) => void = () => {};
    fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const both = Promise.all([shared('s1'), shared('s1')]);
    await vi.advanceTimersByTimeAsync(5_000);
    answer({ _id: 's1', title: 'First' });
    expect((await both).map((cycle) => cycle?.title)).toEqual([
      'First',
      'First',
    ]);
    // Counted from the question, not from the answer.
    await vi.advanceTimersByTimeAsync(9_999);
    expect((await shared('s1'))?.title).toBe('First');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      { id: 's1' },
      { cache: 'no-store' },
    );

    fetch.mockResolvedValue({ _id: 's1', title: 'Second' });
    await vi.advanceTimersByTimeAsync(1);
    expect((await shared('s1'))?.title).toBe('Second');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps no failure', async () => {
    fetch.mockRejectedValueOnce(new Error('down'));
    const results = await Promise.allSettled([shared('s2'), shared('s2')]);
    expect(results.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
    fetch.mockResolvedValue({ _id: 's2' });
    expect((await shared('s2'))?.id).toBe('s2');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('is apart for each cycle, and from reads that must be fresh', async () => {
    fetch.mockImplementation(async (_query, { id }) => ({ _id: id }));
    expect((await shared('s3'))?.id).toBe('s3');
    expect((await shared('s4'))?.id).toBe('s4');
    await loadCycle('s3', { fresh: true });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
