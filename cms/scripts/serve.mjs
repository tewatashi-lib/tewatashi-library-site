// サイトと管理画面を、手元のエミュレーターにつないで出す。ドメイン直下（/）と、サブフォルダ（/tewatashi-library-site/）の両方で見られる
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const cms = join(dirname(fileURLToPath(import.meta.url)), '..'), site = join(cms, '..'), test = Boolean(process.env.CMS_TEST)
const work = join(cms, test ? '.try/test' : '.try'), store = `127.0.0.1:${test ? 8188 : 8187}`
export const OUT = join(work, 'site'), DATA = join(OUT, 'js/cms-data.js')
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const PUBLIC = /^(?:[a-z]+\.html|(?:css|js|assets|admin|news)\/.+)$/

// 本物は1時間ごと。ここでは「カレンダーを読みこむ」のときに書き出す（試験では、サイトを開くたびに）
const run = (host) => promisify(execFile)('python3', [join(site, 'tools/update_cms.py'), '--root', OUT], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: host } })
let last = Promise.resolve() // 同時に動くと、同じファイルを取り合う
export const exportNews = (host = store) => { last = last.catch(() => {}).then(() => run(host)); return last }

// 「カレンダーを読みこむ」の相手。GitHubのかわりに、手元で本物のGoogleカレンダーを読む（サイトのファイルは変えない）
const CALENDAR = join(OUT, 'js/calendar-data.js')
export const readCalendar = () => {
  mkdirSync(dirname(CALENDAR), { recursive: true })
  return promisify(execFile)('python3', ['-c', 'import os, sys, pathlib; sys.path.insert(0, os.environ["TOOLS"]); import update_calendar as u; u.OUT = pathlib.Path(os.environ["TO"]); u.main()'], { env: { ...process.env, TOOLS: join(site, 'tools'), TO: CALENDAR, PYTHONDONTWRITEBYTECODE: '1' } })
}
const runs = []
function github(req, res, update) {
  const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(body && JSON.stringify(body))
  if (req.headers.authorization !== 'Bearer demo') return send(401, {})
  if (req.method !== 'POST') return send(200, { workflow_runs: runs })
  const run = { id: runs.length + 1, status: 'in_progress', conclusion: null }
  runs.unshift(run)
  Promise.resolve().then(update).then(() => 'success', (e) => { console.error(String(e.stderr || e).trim()); return 'failure' }).then((conclusion) => Object.assign(run, { status: 'completed', conclusion }))
  return send(204)
}
// Googleカレンダーのかわり。events は [{ uid, day, description }]。本物のカレンダーには、つながらない
export const gcal = { events: [], role: 'owner', writes: 0 }
function calendar(req, res, url) {
  const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (!/^Bearer .+/.test(req.headers.authorization || '')) return send(401, {})
  const shape = (e) => ({ id: `${e.uid}_${e.day}`, etag: `"${e.edits || 0}"`, description: e.description })
  if (req.method === 'GET') {
    const day = url.searchParams.get('timeMin').slice(0, 10)
    return send(200, { accessRole: gcal.role, items: gcal.events.filter((e) => e.uid === url.searchParams.get('iCalUID') && e.day === day).map(shape) })
  }
  const e = gcal.events.find((x) => shape(x).id === decodeURIComponent(url.pathname.split('/').pop()))
  if (req.method !== 'PATCH' || !e || !['owner', 'writer'].includes(gcal.role)) return send(403, {})
  if (req.headers['if-match'] !== shape(e).etag) return send(412, {})
  let text = ''
  req.on('data', (c) => { text += c }).on('end', () => { const body = JSON.parse(text); if (Object.keys(body).join() !== 'description') return send(400, {}); Object.assign(e, body, { edits: (e.edits || 0) + 1 }); gcal.writes++; return send(200, shape(e)) })
}
export async function addKey(token = 'demo') {
  const r = await fetch(`http://${store}/v1/projects/demo-tewatashi/databases/(default)/documents/settings/update`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { repo: { stringValue: 'demo/demo' }, token: { stringValue: token } } }) })
  if (!r.ok) throw new Error(`鍵を入れられませんでした: ${r.status}`)
}
export async function addEditor(email) {
  const url = `http://${store}/v1/projects/demo-tewatashi/databases/(default)/documents/editors/${email}`
  const r = await fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: '{"fields":{"role":{"stringValue":"editor"}}}' })
  if (!r.ok) throw new Error(`編集者を登録できませんでした: ${r.status}`)
}
// files は、試験のときに中身を差しかえるファイル。update は「カレンダーを読みこむ」でする仕事
export function serve(port = test ? 5191 : 5190, files = {}, update = () => Promise.all([readCalendar(), exportNews()])) {
  mkdirSync(work, { recursive: true })
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/tewatashi-library-site(?=\/)/, '').slice(1)
    if (!path || path.endsWith('/')) path += 'index.html'
    path = normalize(path).split(sep).join('/')
    if (path.startsWith('github/')) return github(req, res, update)
    if (path.startsWith('gcal/')) return calendar(req, res, new URL(req.url, 'http://x'))
    const made = (path === 'js/calendar-data.js' && existsSync(CALENDAR)) || path === 'js/cms-data.js' || /^(news|assets\/news)\//.test(path)
    if (test && made && !files['js/cms-data.js'] && !path.startsWith('assets/') && path !== 'js/calendar-data.js') await exportNews().catch((e) => console.error(String(e.stderr || e).trim()))
    const file = path === 'js/live.js' ? join(work, 'live/live.js') : join(made ? OUT : path.startsWith('admin/') ? work : site, path)
    try {
      if (!PUBLIC.test(path)) throw new Error('not public')
      const body = files[path] ?? readFileSync(file)
      res.writeHead(200, { 'content-type': TYPE[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
    } catch { res.writeHead(404).end('not found') }
  })
  return new Promise((resolve, reject) => server.on('error', reject).listen(port, '127.0.0.1', () => resolve(server)))
}
