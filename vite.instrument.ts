import { defineConfig } from 'vite'
// Optional entry for apps with their own Three.js renderer. Never bundle a
// second copy of the host's scene classes or TSL node registry.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'sdk',
    emptyOutDir: false,
    lib: {
      entry: 'src/instrument.ts',
      formats: ['es'],
      fileName: () => 'instrument.js',
    },
    rollupOptions: {
      // No comments with the place of every module on this machine.
      experimental: { attachDebugInfo: 'none' },

      external: (id) => /^three(\/|$)/.test(id),
      output: { codeSplitting: false },
    },
  },
})
