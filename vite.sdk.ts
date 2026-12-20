import { defineConfig } from 'vite'
export default defineConfig({
  publicDir: false,
  base: './',
  build: {
    outDir: 'sdk',
    emptyOutDir: true,
    lib: {
      entry: 'src/guitar.ts',
      formats: ['es'],
      fileName: () => 'guitar.js',
    },
    rollupOptions: { output: { codeSplitting: false } },
  },
})
