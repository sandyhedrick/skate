import { defineConfig } from 'vite';
// Relative base so the build works from any GitHub Pages sub-folder.
export default defineConfig({ base: './', worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
