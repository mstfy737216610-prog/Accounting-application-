import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isApk = process.env.BUILD_APK === '1';

/**
 * Ensures index.html works 100% offline over file:///android_asset/www/index.html
 * without ES-module CORS blocks on any Android WebView version:
 * - Removes `type="module"` and `crossorigin` attributes from built scripts/links
 * - Uses `defer` so the DOM <div id="root"></div> exists before the IIFE script executes
 * - Makes external Google Fonts link non-blocking so offline startup is instantaneous
 */
function offlineFileProtocolPlugin(): Plugin {
  return {
    name: 'offline-file-protocol',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      if (!isApk) return html;
      return html
        .replace(
          /<script\s+type="module"(?:\s+crossorigin)?\s+src="([^"]+)"><\/script>/g,
          '<script defer src="$1"></script>'
        )
        .replace(/<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/g, '<link rel="stylesheet" href="$1">')
        .replace(
          /rel="stylesheet"\s*\n?\s*\/>/g,
          'rel="stylesheet" media="print" onload="this.media=\'all\'" />'
        );
    },
  };
}

export default defineConfig({
  base: isApk ? './' : '/',
  plugins: [react(), tailwindcss(), offlineFileProtocolPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 8192,
    rollupOptions: isApk
      ? {
          output: {
            format: 'iife',
            entryFileNames: 'assets/app.js',
            chunkFileNames: 'assets/[name].js',
            assetFileNames: (assetInfo) => {
              if (assetInfo.name && assetInfo.name.endsWith('.css')) {
                return 'assets/style.css';
              }
              return 'assets/[name]-[hash][extname]';
            },
          },
        }
      : undefined,
  },
});
