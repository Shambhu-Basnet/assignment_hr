import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Same origin in development and in Docker (nginx), so no CORS setup is needed.
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
