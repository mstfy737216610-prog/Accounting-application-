import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'serve-and-copy-alkahlani-docs',
        configureServer(server) {
          server.middlewares.use('/docs', (req, res, next) => {
            const rawUrl = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
            const filePath = path.resolve(__dirname, 'Al-Kahlani System/public/docs', rawUrl);
            if (filePath.startsWith(path.resolve(__dirname, 'Al-Kahlani System/public/docs')) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              if (filePath.endsWith('.pdf')) res.setHeader('Content-Type', 'application/pdf');
              fs.createReadStream(filePath).pipe(res);
              return;
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const srcDocs = path.resolve(__dirname, 'Al-Kahlani System/public/docs');
          const distDocs = path.resolve(distDir, 'docs');
          if (fs.existsSync(distDir) && fs.existsSync(srcDocs)) {
            fs.cpSync(srcDocs, distDocs, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'Al-Kahlani System'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
