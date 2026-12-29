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
