import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Two builds from one codebase:
//   vite build                  -> ../internal/webui/dist, embedded in the Go executable
//   vite build --mode artifact  -> dist-artifact/index.html, one self-contained file
//                                  that runs on the in-memory demo host

// Libraries carry the replacement character U+FFFD as a literal in their code
// (markdown-it uses it for NUL). A host that checks uploads for broken text
// reads that as damage, so it is written as an escape instead.
const escapeReplacementChar: Plugin = {
  name: 'okf-escape-replacement-char',
  enforce: 'post',
  // After minification and inlining, so nothing turns the escape back.
  writeBundle(options, bundle) {
    for (const name of Object.keys(bundle)) {
      if (!/\.(html|js)$/.test(name)) continue;
      const file = join(options.dir ?? '.', name);
      const text = readFileSync(file, 'utf8');
      if (text.includes('\uFFFD')) writeFileSync(file, text.replaceAll('\uFFFD', '\\uFFFD'));
    }
  },
};

export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact';
  return {
    base: './',
    plugins: [react(), escapeReplacementChar, ...(artifact ? [viteSingleFile()] : [])],
    build: {
      outDir: artifact ? 'dist-artifact' : '../internal/webui/dist',
      emptyOutDir: true,
      assetsInlineLimit: artifact ? 100_000_000 : 4096,
      chunkSizeWarningLimit: 4000,
    },
    server: {
      port: 5173,
      proxy: { '/api': 'http://127.0.0.1:7411' },
    },
  };
});
