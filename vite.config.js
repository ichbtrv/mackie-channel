import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // so the build works under any path, such as /mackie-channel/
  input: {
    main: resolve(import.meta.dirname, 'index.html'),
    circuits: resolve(import.meta.dirname, 'circuits.html'),
  },
});
