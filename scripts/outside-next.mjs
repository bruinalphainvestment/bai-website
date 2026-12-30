/**
 * Load with `bun --preload` to run the portal's server code outside Next, which
 * is what provides `server-only`. It is not an installed package.
 */
Bun.plugin({
  name: 'server-only',
  setup(build) {
    build.module('server-only', () => ({ exports: {}, loader: 'object' }));
  },
});
