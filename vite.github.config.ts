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

      const headInjection = '    <link rel="manifest" href="./manifest.json" />';

      const swRegistration = [
        '    <script>',
        '      window.addEventListener("error", function (ev) {',
        '        var root = document.getElementById("root");',
        '        if (root && root.textContent && root.textContent.indexOf("Memuat FairGrade") !== -1) {',
        '          root.innerHTML = "<div style=\\"max-width:460px;margin:60px auto;padding:20px;border:1px solid #fecaca;border-radius:12px;background:#fff;font-family:system-ui,sans-serif;color:#1e293b\\"><h2 style=\\"margin:0 0 8px;font-size:16px;color:#b91c1c\\">Aplikasi Gagal Dimuat</h2><p style=\\"margin:0;font-size:13px;line-height:1.5\\">" + (ev.message || "Terjadi kesalahan skrip. Coba tekan Ctrl+Shift+R atau hapus cache browser.") + "</p></div>";',
        '        }',
        '      });',
        "      if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {",
        "        window.addEventListener('load', function () {",
        "          navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function (reg) { reg.update(); }).catch(function () {});",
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
