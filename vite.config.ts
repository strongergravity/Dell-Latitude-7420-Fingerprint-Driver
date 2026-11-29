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
        name: 'copy-unbundled-src-assets',
        apply: 'build',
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
        },
      },
      {
        name: 'serve-release-archives',
        configureServer(server) {
          server.middlewares.use('/releases', (req, res, next) => {
            const reqPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (!reqPath || reqPath.includes('..')) {
              next();
              return;
            }
            const filePath = path.resolve(__dirname, 'public/releases', reqPath);
            if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
              next();
              return;
            }
            const fileName = path.basename(filePath);
            if (fileName.endsWith('.tar.gz')) {
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            } else if (fileName.endsWith('.deb')) {
              res.setHeader('Content-Type', 'application/vnd.debian.binary-package');
              res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            } else if (fileName.endsWith('.txt')) {
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            } else {
              res.setHeader('Content-Type', 'application/octet-stream');
            }
            res.setHeader('Cache-Control', 'no-store, no-transform');
            const data = fs.readFileSync(filePath);
            res.setHeader('Content-Length', String(data.length));
            res.end(data);
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use('/releases', (req, res, next) => {
            const reqPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (!reqPath || reqPath.includes('..')) {
              next();
              return;
            }
            const filePath = path.resolve(__dirname, 'public/releases', reqPath);
            if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
              next();
              return;
            }
            const fileName = path.basename(filePath);
            if (fileName.endsWith('.tar.gz')) {
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            } else if (fileName.endsWith('.deb')) {
              res.setHeader('Content-Type', 'application/vnd.debian.binary-package');
              res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            } else if (fileName.endsWith('.txt')) {
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            } else {
              res.setHeader('Content-Type', 'application/octet-stream');
            }
            res.setHeader('Cache-Control', 'no-store, no-transform');
            const data = fs.readFileSync(filePath);
            res.setHeader('Content-Length', String(data.length));
            res.end(data);
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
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
