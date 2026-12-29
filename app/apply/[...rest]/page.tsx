import { notFound } from 'next/navigation';

/** Any other address on the portal, so it gets the portal's own 404 page. */
export default function UnknownPage(): never {
  notFound();
}
