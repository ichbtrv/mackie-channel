import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // so the build works under any path, such as /mackie-channel/
  plugins: [react(), tailwindcss()],
});
