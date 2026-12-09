import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

function precompressMediapipePlugin(): Plugin {
  return {
    name: 'precompress-mediapipe',
    apply: 'build',
    async closeBundle() {
      const targets = [
        'dist/mediapipe/models/hand_landmarker.task',
        'dist/mediapipe/wasm/vision_wasm_internal.wasm',
        'dist/mediapipe/wasm/vision_wasm_nosimd_internal.wasm',
      ];
      await Promise.all(
        targets.map(async (rel) => {
          const abs = path.resolve(rel);
          try {
            const raw = await fs.readFile(abs);
            const gz = gzipSync(raw, { level: 9 });
            await fs.writeFile(`${abs}.gz`, gz);
          } catch {
            // Skip if file absent
          }
        })
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [precompressMediapipePlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          mediapipe: ['@mediapipe/tasks-vision'],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
});
