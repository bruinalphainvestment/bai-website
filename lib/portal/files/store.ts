import 'server-only';

import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { del, get, put } from '@vercel/blob';

import { blobToken, isHosted, MissingEnvError } from '../env';

/** Holds bytes under a pathname. Who may read them is decided before it is called. */
export type FileStore = {
  put(pathname: string, bytes: Buffer, contentType: string): Promise<void>;
  /** Null when there is no such file. */
  get(pathname: string): Promise<ReadableStream<Uint8Array> | null>;
  delete(pathnames: string[]): Promise<void>;
};

function blobStore(token: string): FileStore {
  return {
    async put(pathname, bytes, contentType) {
      await put(pathname, bytes, { access: 'private', contentType, token });
    },
    async get(pathname) {
      const result = await get(pathname, { access: 'private', token });
      return result?.stream ?? null;
    },
    async delete(pathnames) {
      if (pathnames.length > 0) await del(pathnames, { token });
    },
  };
}

/** Files under .portal-dev/, for work without a Blob store. */
export function diskStore(root: string): FileStore {
  const resolve = (pathname: string) => {
    const file = path.resolve(root, pathname);
    if (!file.startsWith(path.resolve(root) + path.sep)) {
      throw new Error('pathname leaves the store');
    }
    return file;
  };
  return {
    async put(pathname, bytes) {
      const file = resolve(pathname);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes, { flag: 'wx' });
    },
    async get(pathname) {
      const file = resolve(pathname);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) return null;
      return Readable.toWeb(
        createReadStream(file),
      ) as ReadableStream<Uint8Array>;
    },
    async delete(pathnames) {
      for (const pathname of pathnames) {
        await rm(resolve(pathname), { force: true });
      }
    },
  };
}

export function getStore(): FileStore {
  const token = blobToken();
  if (token) return blobStore(token);
  // A deployment's disk is thrown away, so a missing token there is an error.
  if (isHosted()) throw new MissingEnvError('BLOB_READ_WRITE_TOKEN');
  return diskStore(path.join(process.cwd(), '.portal-dev', 'files'));
}
