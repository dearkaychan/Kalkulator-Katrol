import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

function offlinePwaStub(): Plugin {
  const virtualId = 'virtual:pwa-register';
  const resolvedId = '\0' + virtualId;
  return {
    name: 'offline-pwa-stub',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      return null;
    },
    load(id) {
      if (id === resolvedId) {
        return 'export function registerSW() { return () => {}; }';
      }
      return null;
    },
  };
}

function githubPagesHtmlTransform(): Plugin {
  return {
    name: 'github-pages-html-transform',
    transformIndexHtml(html) {
      const updatedIcons = html
        .replace('./apple-touch-icon.png', './icon.png')
        .replace('type="image/svg+xml" href="./icon.svg"', 'type="image/png" href="./icon.png"');

      const headInjection = [
        '    <link rel="manifest" href="./manifest.json" />',
        '    <script>',
        '      // Konfigurasi Google Drive untuk GitHub Pages:',
        '      // Ganti teks di bawah dengan Client ID Web OAuth Anda dari Google Cloud Console',
        '      const GOOGLE_CLIENT_ID = "MASUKKAN_CLIENT_ID_DISINI";',
        '      window.FAIRGRADE_GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID;',
        '    </script>',
      ].join('\n');

      const swRegistration = [
        '    <script>',
        "      if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {",
        "        window.addEventListener('load', function () {",
        "          navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});",
        '        });',
        '      }',
        '    </script>',
      ].join('\n');

      return updatedIcons
        .replace('<meta name="viewport" content="width=device-width, initial-scale=1.0" />', `<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${headInjection}`)
        .replace('</body>', `${swRegistration}\n  </body>`);
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    offlinePwaStub(),
    githubPagesHtmlTransform(),
    viteSingleFile({
      removeViteModuleLoader: true,
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  build: {
    outDir: 'dist-ghpages',
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
  },
});
