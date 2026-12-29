import { UPLOAD_TYPES } from '../types';

export type UploadKind = keyof typeof UPLOAD_TYPES;

function hasBytes(bytes: Buffer, text: string): boolean {
  return bytes.includes(text, 0, 'latin1');
}

/**
 * What the bytes are. A .docx is a zip, so its entry names are looked for too:
 * zips store those uncompressed. The main part is usually word/document.xml, but
 * Word Online writes word/document2.xml. One with macros is refused.
 */
function kindFromBytes(bytes: Buffer): UploadKind | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  const isZip = bytes
    .subarray(0, 4)
    .equals(Buffer.from('PK\x03\x04', 'latin1'));
  const isWord =
    isZip &&
    hasBytes(bytes, '[Content_Types].xml') &&
    /word\/document\d*\.xml/.test(bytes.toString('latin1')) &&
    !hasBytes(bytes, 'vbaProject.bin');
  return isWord ? 'docx' : null;
}

/** The kind when the contents AND the extension agree; the browser's type is ignored. */
export function inspectUpload(
  filename: string,
  bytes: Buffer,
): UploadKind | null {
  const kind = kindFromBytes(bytes);
  return kind && filename.trim().toLowerCase().endsWith(`.${kind}`)
    ? kind
    : null;
}

const MAX_NAME_LENGTH = 100;

/** A name that is safe to show, store and put in a header. */
export function cleanFilename(filename: string, kind: UploadKind): string {
  const base = (filename.split(/[/\\]/).pop() ?? '')
    .trim()
    .slice(0, -(kind.length + 1))
    .normalize('NFC')
    // Control and invisible characters, including ones that flip text direction.
    .replace(/[\p{Cc}\p{Cf}\p{Surrogate}]/gu, '')
    .replace(/["<>:|?*%;]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '');
  const short = [...base].slice(0, MAX_NAME_LENGTH).join('').trim();
  return `${short || 'file'}.${kind}`;
}

/** A PDF may open in the page; anything else always downloads. */
export function contentDisposition(filename: string, inline: boolean): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
