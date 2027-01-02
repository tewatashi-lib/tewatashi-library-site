// サイトと管理画面を、手元のエミュレーターにつないで出す。ドメイン直下（/）と、サブフォルダ（/tewatashi-library-site/）の両方で見られる
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

// CMS_TEST は試験の番号。0は npm run try、1と2は npm test（同時に動かすので、場所も番号も分ける）
const cms = join(dirname(fileURLToPath(import.meta.url)), '..'), site = join(cms, '..'), test = Number(process.env.CMS_TEST || 0)
const work = join(cms, test ? '.try/test' : '.try'), store = `127.0.0.1:${8187 + test}`
export const OUT = join(work, test > 1 ? `site${test}` : 'site'), DATA = join(OUT, 'js/cms-data.js')
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const PUBLIC = /^(?:[a-z]+\.html|(?:css|js|assets|admin|news)\/.+)$/

// 本物は1時間ごと。ここでは「カレンダーを読みこむ」のときに書き出す（試験では、サイトを開くたびに）
const run = (host) => promisify(execFile)('python3', [join(site, 'tools/update_cms.py'), '--root', OUT], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: host } })
let last = Promise.resolve() // 同時に動くと、同じファイルを取り合う
export const exportNews = (host = store) => { last = last.catch(() => {}).then(() => run(host)); return last }

// 「カレンダーを読みこむ」の相手。GitHubのかわりに、下の gcal（手元の写し）を、本物と同じ tools/update_calendar.py で読む（サイトのファイルは変えない）
export const CALENDAR = join(OUT, 'js/calendar-data.js')
const python = (code, ...args) => promisify(execFile)('python3', ['-c', `import sys, json, pathlib; sys.path.insert(0, sys.argv.pop(1)); import update_calendar as u; ${code}`, join(site, 'tools'), ...args], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, maxBuffer: 2 ** 26 })
// 本物のGoogleカレンダーの、これからの予定を1回ずつに分けて、手元の写しにする。本物には書かない
export async function copyCalendar() {
  const { stdout } = await python('note = u.read_note; u.read_note = lambda text: {**note(text), "raw": text}; r = u.urllib.request.urlopen(u.URL, timeout=30).read().decode(); t = u.datetime.now(u.JST).date(); print(json.dumps([{"uid": e["uid"], "summary": e["title"], "edited": e["edited"], "series": bool(e["rrule"] or e["replaces"]), "description": e["raw"], "allDay": e["all_day"], "start": e["start"].isoformat(), "end": e["end"].isoformat()} for e in u.expand(list(u.read_events(r)), t - u.timedelta(days=400), t + u.timedelta(days=u.DAYS))]))')
  gcal.events = JSON.parse(stdout).map(({ allDay, start, end, ...e }) => ({ ...e, day: start.slice(0, 10), ...(allDay ? { start: { date: start.slice(0, 10) }, end: { date: end.slice(0, 10) } } : { start: { dateTime: `${start}+09:00` }, end: { dateTime: `${end}+09:00` } }) }))
}
export async function readCalendar() {
  mkdirSync(dirname(CALENDAR), { recursive: true })
  const ics = join(OUT, 'calendar.ics'), line = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'), at = (t) => (t.date ? `;VALUE=DATE:${t.date.replaceAll('-', '')}` : `:${new Date(t.dateTime).toISOString().replace(/[-:]|\.\d+/g, '')}`)
  writeFileSync(ics, gcal.events.map(shape).filter((e) => e.status !== 'cancelled').map((e) => `BEGIN:VEVENT\r\nUID:${e.iCalUID}\r\nDTSTART${at(e.start)}\r\nDTEND${at(e.end)}\r\n${e.originalStartTime ? `RECURRENCE-ID${at(e.originalStartTime)}\r\n` : ''}SUMMARY:${line(e.summary)}\r\nDESCRIPTION:${line(e.description)}\r\nLAST-MODIFIED:${new Date(Date.parse(e.updated)).toISOString().replace(/[-:]|\.\d+/g, '')}\r\nEND:VEVENT\r\n`).join(''))
  await python('u.OUT = pathlib.Path(sys.argv.pop(2)); u.main()', ics, CALENDAR)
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
// Googleカレンダーのかわり。events は [{ uid, day, description, summary, start, end, series, edited（秒） }]。本物のカレンダーには、つながらない
// writes は書きこんだ数。broken に 'PATCH' などを入れると、その書きこみだけ失敗する。purged なら、消した予定を元に戻せない
export const gcal = { events: [], role: 'owner', writes: 0, broken: '', purged: false, turns: {} }
const now = () => Math.floor(Date.now() / 1000)
const dayOf = (t) => t.date || new Date(Date.parse(t.dateTime) + 9 * 3600e3).toISOString().slice(0, 10)
function shape(e) {
  e.id ||= `${e.uid}_${e.day}`
  return {
    id: e.id, iCalUID: e.uid, etag: `"${e.edits || 0}-${gcal.turns[e.series && e.uid] || 0}"`, status: e.status || 'confirmed', summary: e.summary || '予定', description: e.description || '',
    start: e.start || { dateTime: `${e.day}T10:00:00+09:00` }, end: e.end || { dateTime: `${e.day}T12:00:00+09:00` }, updated: new Date((e.edited || now()) * 1000).toISOString(),
    ...(e.series && { recurringEventId: e.uid, originalStartTime: (e.origin ||= e.start || { dateTime: `${e.day}T10:00:00+09:00` }) }),
  }
}
const spanOf = (e) => { const { start, end } = shape(e), ms = (t) => Date.parse(t.dateTime || `${t.date}T00:00:00+09:00`); return [ms(start), ms(end)] }
function calendar(req, res, url) {
  const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(status === 204 ? undefined : JSON.stringify(body))
  if (!/^Bearer .+/.test(req.headers.authorization || '')) return send(401, {})
  const id = decodeURIComponent(url.pathname.split('/events')[1] || '').slice(1), e = id && gcal.events.find((x) => shape(x).id === id), gone = e?.status === 'cancelled'
  if (req.method === 'GET' && id) return e ? send(200, shape(e)) : send(404, {})
  if (req.method === 'GET') {
    const uid = url.searchParams.get('iCalUID'), from = Date.parse(url.searchParams.get('timeMin')), to = Date.parse(url.searchParams.get('timeMax'))
    return send(200, { accessRole: gcal.role, items: gcal.events.filter((x) => (!uid || x.uid === uid) && x.status !== 'cancelled' && spanOf(x)[1] > from && spanOf(x)[0] < to).map(shape) })
  }
  let text = ''
  return req.on('data', (c) => { text += c }).on('end', () => {
    const body = text && JSON.parse(text), known = ['summary', 'description', 'start', 'end', 'status', 'id']
    if (gcal.broken === req.method) return send(500, {})
    if (!['owner', 'writer'].includes(gcal.role)) return send(403, {})
    if (body && Object.keys(body).some((k) => !known.includes(k))) return send(400, {})
    if (req.method === 'POST') {
      if (body.id && !/^[a-v0-9]{5,1024}$/.test(body.id)) return send(400, {})
      if (gcal.events.some((x) => shape(x).id === body.id)) return send(409, {})
      const made = { uid: `${body.id || `made-${gcal.events.length}`}@google.com`, day: dayOf(body.start), ...body, edited: now() }
      gcal.events.push(made); gcal.writes++
      return send(200, shape(made))
    }
    if (!e || (gone && (gcal.purged || body?.status !== 'confirmed'))) return send(req.method === 'DELETE' ? 410 : 404, {})
    if (req.headers['if-match'] && req.headers['if-match'] !== shape(e).etag) return send(412, {})
    Object.assign(e, req.method === 'DELETE' ? { status: 'cancelled' } : body, { edits: (e.edits || 0) + 1, edited: now() }); gcal.writes++
    if (e.series) gcal.turns[e.uid] = (gcal.turns[e.uid] || 0) + 1 // くり返しの予定は、1日分を書くと、ほかの日の版の番号も変わる
    if (body?.start) e.day = dayOf(body.start)
    return req.method === 'DELETE' ? send(204) : send(200, shape(e))
  })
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
export function serve(port = 5190 + test, files = {}, update = () => Promise.all([readCalendar(), exportNews()])) {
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
