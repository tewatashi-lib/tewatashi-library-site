import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

// サイトで使う js/live.js を作る。公開した内容を、Firebaseから直接受け取る部分（cms/src/live.js）
const people = readdirSync('../assets/images').map((f) => /^person-([a-z0-9-]+)\.webp$/.exec(f)?.[1]).filter(Boolean)
export default defineConfig({
  define: { __PEOPLE__: JSON.stringify(people) },
  build: {
    outDir: '../js', emptyOutDir: false, copyPublicDir: false, target: 'es2022',
    lib: { entry: 'src/live.js', formats: ['iife'], name: 'TEWATASHI_LIVE_FILE', fileName: () => 'live.js' },
  },
})
