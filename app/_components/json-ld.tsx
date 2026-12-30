/**
 * Structured data for search engines. The one place that may set HTML directly:
 * the text comes from the Studio, and an unescaped `<` could close the tag and
 * start a script of its own.
 */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, '\\u003c'),
      }}
    />
  );
}
