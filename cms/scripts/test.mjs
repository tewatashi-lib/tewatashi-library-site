// npm test：全部の試験を、同時にできるものは同時に流す。1つでも失敗したら、その記録を出して終わる
//   node scripts/test.mjs plans rules   のように名前を書くと、それだけを流す
import { spawn } from 'node:child_process'
const run = (name, command, env = {}) => new Promise((resolve) => {
  const started = Date.now(), child = spawn('sh', ['-c', command], { env: { ...process.env, ...env } }); let log = ''
  for (const from of [child.stdout, child.stderr]) from.on('data', (d) => { log += d })
  child.on('close', (code) => { console.log(`${code ? '✖' : '✔'} ${name}（${Math.round((Date.now() - started) / 1000)}秒）`); if (code) console.log(log); else console.log(log.split('\n').filter((l) => /^(OK |ℹ (tests|pass|fail))/.test(l)).join('\n')); resolve(!code) })
})
const only = process.argv.slice(2), wanted = (name) => !only.length || only.some((o) => name.startsWith(o))
const emulated = (name, n, command) => () => (wanted(name) || null) && run(name, `node scripts/with-emulators.mjs ${command}`, { CMS_TEST: n })
const content = (wanted('content') || null) && run('content', 'node --test test/content.test.mjs')
const built = await Promise.all([
  run('build 管理画面', 'vite build --mode emulator --outDir .try/test/admin --logLevel warn'),
  run('build サイトの読みこみ', 'vite build -c vite.live.config.js --mode emulator --outDir .try/test/live --logLevel warn'),
])
if (!built.every(Boolean)) process.exit(1)
const jobs = [emulated('browser', 1, 'node test/browser.mjs'), emulated('plans2', 3, 'node test/plans.mjs 2'), emulated('plans3', 4, 'node test/plans.mjs 3'), emulated('plans1', 2, 'node test/plans.mjs 1'), emulated('plans4', 6, 'node test/plans.mjs 4'), emulated('plans5', 7, 'node test/plans.mjs 5'), emulated('plans6', 8, 'node test/plans.mjs 6'), emulated('plans7', 9, 'node test/plans.mjs 7'), emulated('plans8', 10, 'node test/plans.mjs 8'), emulated('plans9', 11, 'node test/plans.mjs 9'), emulated('plansA', 12, 'node test/plans.mjs A'), emulated('plansB', 13, 'node test/plans.mjs B'), emulated('plansC', 14, 'node test/plans.mjs C'), emulated('plansD', 15, 'node test/plans.mjs D'), emulated('plansE', 16, 'node test/plans.mjs E'), emulated('plansF', 17, 'node test/plans.mjs F'), emulated('rules', 5, 'node --test test/rules.test.mjs')]
const done = [content]
// 重くなりすぎないように、2つずつ（1つで、ブラウザとエミュレーターが動く）。パソコンが混んでいるときは ONE=1 を付けると、1つずつ
await Promise.all((process.env.ONE ? [1] : [1, 2]).map(async () => { for (let job; (job = jobs.shift());) done.push(await job()) }))
process.exit((await Promise.all(done)).every((ok) => ok !== false) ? 0 : 1)
