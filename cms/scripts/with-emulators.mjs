// 手元のエミュレーターを動かし、そのあいだだけ、うしろに書いたコマンドを実行する。本番にはつながらない
import { spawnSync } from 'node:child_process'
// npm test は、npm run try と同時に動かせるように、別の番号を使う
const config = process.env.CMS_TEST ? '../firebase.test.json' : '../firebase.json'
const command = process.argv.slice(2).map((a) => JSON.stringify(a)).join(' ')
const { status } = spawnSync('firebase', ['emulators:exec', '--config', config, '--project', 'demo-tewatashi', command], { stdio: 'inherit' })
process.exit(status ?? 1)
