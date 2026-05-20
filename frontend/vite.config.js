import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vendor-chunk grouping. Splitting the previously-monolithic 793 kB index
// bundle into smaller cacheable chunks: when the user updates only their app
// code, the (much larger) framework + UI vendor chunks stay cached.
function manualChunks(id) {
  if (!id.includes('node_modules')) return undefined;
  if (id.includes('react-router')) return 'vendor-react-router';
  if (
    id.includes('react-dom') ||
    id.includes('/react/') ||
    id.includes('scheduler')
  ) {
    return 'vendor-react';
  }
  if (id.includes('@tanstack/react-query')) return 'vendor-react-query';
  if (id.includes('@tanstack/react-table')) return 'vendor-react-table';
  if (id.includes('@radix-ui')) return 'vendor-radix';
  if (id.includes('cmdk') || id.includes('sonner') || id.includes('vaul')) {
    return 'vendor-cmdk';
  }
  if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
  if (id.includes('react-day-picker') || id.includes('date-fns')) {
    return 'vendor-dates';
  }
  if (id.includes('lucide-react')) return 'vendor-icons';
  if (
    id.includes('react-hook-form') ||
    id.includes('@hookform') ||
    id.includes('zod')
  ) {
    return 'vendor-forms';
  }
  if (
    id.includes('zustand') ||
    id.includes('clsx') ||
    id.includes('tailwind-merge') ||
    id.includes('class-variance-authority') ||
    id.includes('next-themes') ||
    id.includes('dayjs')
  ) {
    return 'vendor-utils';
  }
  // Anything else stays with the entry chunk — returning a generic "vendor"
  // bucket triggered a circular-dep cycle through React's small companion
  // libs (`use-sync-external-store`, `scheduler`, ...).
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: { manualChunks },
    },
  },
});
