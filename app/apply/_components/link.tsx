import NextLink from 'next/link';

/**
 * A link to another portal page. Never prefetched: every page depends on who is
 * asking, so a prefetch costs a database read and brings only a loading state.
 * With Next 16.2, clicking before it arrived also left the page blank at times.
 */
export function Link(
  props: Omit<React.ComponentProps<typeof NextLink>, 'prefetch'>,
) {
  return <NextLink {...props} prefetch={false} />;
}
