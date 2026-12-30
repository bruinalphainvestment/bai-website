import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const fromRoot = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Next resolves `server-only` itself; it is not an installed package.
      {
        find: /^server-only$/,
        replacement: fromRoot(
          './node_modules/next/dist/compiled/server-only/empty.js',
        ),
      },
      { find: /^@\//, replacement: fromRoot('./') },
    ],
  },
  test: {
    environment: 'node',
    // Playwright owns tests/.
    include: ['lib/**/*.test.ts', 'app/**/*.test.ts'],
    // `sanity` imports a .css file, which Node cannot load by itself.
    server: { deps: { inline: ['sanity'] } },
  },
});
