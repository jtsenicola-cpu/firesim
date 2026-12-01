import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function copyRuntimeAssetsPlugin() {
  return {
    name: 'copy-runtime-assets',
    closeBundle() {
      const srcDir = path.resolve(process.cwd(), 'assets');
      const dstDir = path.resolve(process.cwd(), 'dist', 'assets');
      if (fs.existsSync(srcDir)) {
        fs.cpSync(srcDir, dstDir, { recursive: true, force: true });
      }
    }
  };
}

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      'three/addons': path.resolve(process.cwd(), 'node_modules/three/examples/jsm')
    }
  },
  plugins: [copyRuntimeAssetsPlugin()],
  build: {
    outDir: 'dist',
    target: 'esnext',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('@dimforge/rapier3d-compat')) return 'rapier';
        }
      }
    }
  },
  server: {
    port: 4173,
    host: true
  },
  preview: {
    port: 4173,
    host: true
  }
});
