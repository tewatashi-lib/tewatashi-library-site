import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// イベントの絵に選べる切り絵（assets/images/person-○○.webp）
const people = readdirSync('../assets/images').map((f) => /^person-([a-z0-9-]+)\.webp$/.exec(f)?.[1]).filter(Boolean)

export default defineConfig({
  plugins: [react()],
  base: './', // どのアドレスの下に置いても動くようにする
  define: { __PEOPLE__: JSON.stringify(people) },
  build: { outDir: '../admin', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  // エディタの部品が二重に入ると、動かなくなる
  resolve: { dedupe: ['react', 'react-dom', '@tiptap/core', '@tiptap/pm', 'prosemirror-model', 'prosemirror-state', 'prosemirror-view', 'prosemirror-transform'] },
})
