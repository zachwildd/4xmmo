import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    // Ship source maps with the built client, so dev tools show the TypeScript and can step through it.
    sourcemap: true,
  },
});
