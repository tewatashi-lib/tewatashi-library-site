// 手元のエミュレーターを動かし、そのあいだだけ、うしろに書いたコマンドを実行する。本番にはつながらない
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
// 試験（CMS_TEST=1〜）は、npm run try とも、ほかの試験とも同時に動かせるように、番号をずらした設定を使う
const test = Number(process.env.CMS_TEST || 0)
let config = '../firebase.json'
if (test) {
  const at = `.try/emulators${test}`, all = JSON.parse(readFileSync(config, 'utf8'))
  for (const e of Object.values(all.emulators)) for (const k of ['port', 'websocketPort']) if (e[k]) e[k] += test
  mkdirSync(at, { recursive: true }); copyFileSync('../firestore.rules', `${at}/firestore.rules`); writeFileSync(`${at}/firebase.json`, JSON.stringify(all))
  config = `${at}/firebase.json`
}
const command = process.argv.slice(2).map((a) => JSON.stringify(a)).join(' ')
const { status } = spawnSync('firebase', ['emulators:exec', '--config', config, '--project', 'demo-tewatashi', command], { stdio: 'inherit' })
process.exit(status ?? 1)
