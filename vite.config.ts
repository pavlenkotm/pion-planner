import { defineConfig } from 'vite';

// Относительный base, чтобы сборка работала и локально, и на GitHub Pages
// (project-страница вида user.github.io/pion-planner/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
});
