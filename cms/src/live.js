import { siteItem } from './content.js'
import { merge } from './merge.js'

// サイトを開いたときに、公開した内容をFirebaseから直接受け取る。1時間ごとの書き出し（js/cms-data.js）より後に変わった分だけを読む
// 読めないときは、書き出しずみの内容をそのまま使う
const LOCAL = import.meta.env.MODE === 'emulator'
const ROOT = LOCAL
  ? `http://127.0.0.1:${window.location.port === '5191' ? 8188 : 8187}/v1/projects/demo-tewatashi/databases/(default)/documents`
  : 'https://firestore.googleapis.com/v1/projects/tewatashi-c9f83/databases/(default)/documents'
const WAIT = 8000
const cms = window.TEWATASHI_CMS || {}
const signal = AbortSignal.timeout(WAIT)

// ---- 読む
const fieldsOf = (d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, valueOf(v)]))
const valueOf = (v) => ('arrayValue' in v ? (v.arrayValue.values || []).map(valueOf) : 'integerValue' in v ? Number(v.integerValue) : Object.values(v)[0])
async function ask(collection, field, ...limits) {
  const filters = limits.filter(([, at]) => at).map(([op, at]) => ({ fieldFilter: { field: { fieldPath: field }, op, value: { timestampValue: at } } }))
  const where = filters.length ? { where: { compositeFilter: { op: 'AND', filters } } } : {}
  const r = await fetch(`${ROOT}:runQuery`, { method: 'POST', signal, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], ...where } }) })
  if (!r.ok) throw new Error(`Firestore ${r.status}`)
  const rows = await r.json()
  return {
    now: rows[0]?.readTime, // サーバーの時計。見る人の時計がずれていても、出す日時を正しく数えられる
    docs: rows.filter((row) => row.document).map(({ document: d }) => ({ id: d.name.split('/').pop(), ...fieldsOf(d) })),
  }
}

async function read() {
  // 公開をやめたものを先に読み、そのときのサーバーの時刻までに出してよいものを読む
  const gone = await ask('gone', 'at', ['GREATER_THAN', cms.seen])
  const live = await ask('published', 'showAt', ['GREATER_THAN', cms.seen], ['LESS_THAN_OR_EQUAL', gone.now])
  if (!gone.docs.length && !live.docs.length) return false
  window.TEWATASHI_CMS = merge(cms, gone.docs, live.docs)
  return true
}

// 書き出す前の写真は、まだファイルがない。そのときだけ、Firebaseから受け取る
const photos = new Map()
const photo = (id) => {
  if (!photos.has(id)) photos.set(id, fetch(`${ROOT}/images/${id}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => `data:image/jpeg;base64,${d.fields.data.stringValue}`))
  return photos.get(id)
}
document.addEventListener('error', (e) => {
  const id = e.target instanceof HTMLImageElement && /\/assets\/news\/(\w{20})\.jpg$/.exec(e.target.src)?.[1]
  if (id) photo(id).then((url) => { e.target.src = url }, () => {})
}, true)

// 公開前の確認用のページ（news.html?preview=番号）。止めたリンクは null
window.TEWATASHI_PREVIEW = async (token) => {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null
  const r = await fetch(`${ROOT}/previews/${token}`, { signal })
  if ([403, 404].includes(r.status)) return null
  if (!r.ok) throw new Error(`Firestore ${r.status}`)
  return siteItem({ ...fieldsOf(await r.json()), id: 'preview' })
}

// 新しい内容があったら true。js/home.js と js/news.js が、書き出しずみの内容を先に出しておき、true のときだけ出し直す
window.TEWATASHI_LIVE = read().catch(() => false)
