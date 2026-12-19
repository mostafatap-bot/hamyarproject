import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        allowedHosts: true,
        hmr: false,
        ws: false,
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        }
      },
      plugins: [react()],
      resolve: {
        dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'recharts'],
        alias: {
          '@': path.resolve(__dirname, '.'),
          'react': path.resolve(__dirname, 'node_modules/react'),
          'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
        }
      },
      build: {
        chunkSizeWarningLimit: 1200,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes('node_modules')) return;
              if (
                id.includes('/react/') ||
                id.includes('/react-dom/') ||
                id.includes('/react-router-dom/') ||
                id.includes('/scheduler/')
              ) {
                return 'vendor-react';
              }
              if (id.includes('/recharts/') || id.includes('/d3-')) {
                return 'vendor-charts';
              }
              if (id.includes('/framer-motion/') || id.includes('/motion/')) {
                return 'vendor-motion';
              }
              if (id.includes('/lucide-react/')) {
                return 'vendor-icons';
              }
              if (
                id.includes('/jspdf/') ||
                id.includes('/html2canvas/') ||
                id.includes('/canvg/') ||
                id.includes('/fflate/') ||
                id.includes('/dompurify/')
              ) {
                return 'vendor-pdf';
              }
              if (id.includes('/xlsx/')) {
                return 'vendor-xlsx';
              }
              if (id.includes('/react-hook-form/') || id.includes('/sonner/')) {
                return 'vendor-forms';
              }
            },
          },
        },
      },
      optimizeDeps: {
        entries: ['index.html'],
        holdUntilCrawlEnd: false,
        include: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'react-router-dom',
          'recharts',
          'framer-motion',
          'lucide-react',
          'react-hook-form',
          'sonner',
          'clsx',
          'tailwind-merge',
          'jalaali-js',
          'xlsx',
          'html2canvas',
          'jspdf',
          '@google/genai',
        ],
      }
    };
});
