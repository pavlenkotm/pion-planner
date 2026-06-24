import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' и сборка в один HTML-файл: dist/index.html открывается двойным щелчком
// без локального сервера (всё встроено внутрь файла).
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 4000,
  },
});
