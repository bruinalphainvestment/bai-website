'use client';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';

import { analyticsUrl } from '@/lib/portal/analytics';

function beforeSend<Event extends { url: string }>(event: Event): Event | null {
  const url = analyticsUrl(event.url);
  return url === null ? null : { ...event, url };
}

/** Page views and speed, without anything about applicants. */
export function SiteAnalytics() {
  return (
    <>
      <Analytics beforeSend={beforeSend} />
      <SpeedInsights beforeSend={beforeSend} />
    </>
  );
}
