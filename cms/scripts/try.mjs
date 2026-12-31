// npm run try：手元で、ログインから公開までを試す。終わると、書いたものは消える
import { rmSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { addEditor, addKey, gcal, OUT, readCalendar, serve } from './serve.mjs'

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  if (await fetch('http://127.0.0.1:5190/admin/').then(() => true, () => false)) {
    console.log('\n  もう動いています。 http://127.0.0.1:5190/admin/ を開いてください。\n  はじめからやり直すときは、先に動かしたターミナルで control + C を押してから、もう一度動かしてください。\n')
    process.exit(0)
  }
  const run = (...args) => { const { status } = spawnSync(args[0], args.slice(1), { stdio: 'inherit' }); if (status) process.exit(status) }
  run('npx', 'vite', 'build', '--mode', 'emulator', '--outDir', '.try/admin', '--logLevel', 'warn')
  run('npx', 'vite', 'build', '-c', 'vite.live.config.js', '--mode', 'emulator', '--outDir', '.try/live', '--logLevel', 'warn')
  run('node', 'scripts/with-emulators.mjs', 'node', 'scripts/try.mjs')
} else {
  rmSync(OUT, { recursive: true, force: true })
  await addEditor('editor@example.com')
  await addKey()
  // いまの本物の予定を読み、書きこみは、手元の写しにだけする
  await readCalendar()
  const days = JSON.parse(readFileSync(`${OUT}/js/calendar-data.js`, 'utf8').match(/=\s*(\{[\s\S]*\})/)[1])
  gcal.events = Object.entries(days).flatMap(([day, d]) => (d.events || []).filter((e) => e.managed).map((e) => ({ uid: e.uid, day, description: ['公開：する', `空き：${e.status || 'あり'}`, e.today && `この日のお知らせ：${e.today}`, e.note && `\n${e.note}`].filter(Boolean).join('\n') })))
  await serve()
  console.log(`
  サイト    http://127.0.0.1:5190/
  管理画面  http://127.0.0.1:5190/admin/
  （サブフォルダの下でも見られます  http://127.0.0.1:5190/tewatashi-library-site/ ）

  ログインの画面で「Add new account」を押し、editor@example.com と入れてください。
  ほかのアドレスを入れると、編集できない人の動きを試せます。
  公開した内容は、サイトを開き直すとすぐ出ます（本物と同じ）。「カレンダーを読みこむ」は、本物のGoogleカレンダーを読みます。
  管理画面からカレンダーへの書きこみは、手元の写しにだけ入ります。本物は変わりません。
  終わるときは control + C。書いたものは消えます。
`)
}
