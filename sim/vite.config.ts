import { defineConfig } from 'vite';

// Bundles the simulator into one JavaScript file that Node can run.
export default defineConfig({
  publicDir: false,
  logLevel: 'warn',
  build: { ssr: 'sim/main.ts', outDir: 'node_modules/.sim', emptyOutDir: true },
});
