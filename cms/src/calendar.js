import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth'
import { auth, usingEmulators } from './firebase'
import { conflictOf, descriptionOf, readDescription } from './description'

// 管理画面で直した紹介を、Googleカレンダーの「説明」にも書く。触るのは「公開：する」の予定の説明だけ
const CALENDAR = 'p2oun943nrm6ou4m2naldssl7g@group.calendar.google.com' // tools/update_calendar.py と同じカレンダー
const API = `${usingEmulators ? new URL('../gcal', window.location.href).href : 'https://www.googleapis.com/calendar/v3'}/calendars/${encodeURIComponent(CALENDAR)}/events`
const KEEP = 50 * 60e3 // Googleの許可は1時間で切れる
const SAFE = 'サイトもカレンダーも、まだ変えていません。'

// 許可は、この画面を開いているあいだだけ覚えておく。どこにも保存しない
let pass = null
async function allow() {
  const user = auth.currentUser
  if (!user) throw new Error('ログインが切れています。もう一度ログインしてください。')
  if (pass?.uid === user.uid && pass.until > Date.now()) return pass.token
  const provider = new GoogleAuthProvider()
  provider.addScope('https://www.googleapis.com/auth/calendar.events')
  provider.setCustomParameters({ login_hint: user.email })
  try {
    const { accessToken } = GoogleAuthProvider.credentialFromResult(await reauthenticateWithPopup(user, provider))
    pass = { uid: user.uid, token: accessToken, until: Date.now() + KEEP }
    return accessToken
  } catch (e) {
    const code = e.code || ''
    if (code.includes('popup-blocked')) throw new Error(`Googleの確認画面が開けませんでした。ポップアップを許可して、もう一度押してください。${SAFE}`)
    if (code.includes('mismatch')) throw new Error(`ログイン中とちがうアカウントが選ばれました。${user.email} を選んでください。${SAFE}`)
    if (code.includes('popup-closed') || code.includes('cancelled-popup')) throw new Error(`Googleの確認画面がとじられました。もう一度押して、許可してください。${SAFE}`)
    throw new Error(`Googleの確認ができませんでした。もう一度押してください。${SAFE}`)
  }
}
async function ask(token, path, options = {}) {
  const r = await fetch(`${API}${path}`, { ...options, cache: 'no-store', headers: { ...options.headers, Authorization: `Bearer ${token}` } })
    .catch(() => { throw new Error('Googleカレンダーと通信できませんでした。書いた内容は、画面に残っています。もう一度押してください。') })
  if (r.ok) return r.json()
  const reason = JSON.stringify(await r.json().catch(() => ''))
  if (r.status === 412) throw new Error('書きこむ直前に、カレンダーが直されました。もう一度押してください。')
  if (r.status === 401) { pass = null; throw new Error(`Googleの許可が切れました。もう一度押してください。${SAFE}`) }
  if (/SERVICE_DISABLED|accessNotConfigured/.test(reason)) throw new Error(`Google側で、カレンダーを使う設定がまだ終わっていません。${SAFE}`)
  if (/insufficientPermissions|SCOPE_INSUFFICIENT/.test(reason)) { pass = null; throw new Error(`カレンダーを直す許可が入っていません。もう一度押して、確認画面でカレンダーの項目にチェックを入れてください。${SAFE}`) }
  if ([403, 404].includes(r.status) && !/rateLimit/i.test(reason)) throw new Error(NO_RIGHT)
  throw new Error('Googleカレンダーに書きこめませんでした。少し待って、もう一度押してください。')
}
const NO_RIGHT = `このアカウントでは、図書館のGoogleカレンダーを直せません。カレンダーの持ち主のアカウントでログインするか、持ち主から「予定の変更」の権限で共有してもらってください。${SAFE}`

// その日の予定を読む。くり返しの予定なら、その日の1回だけになる
async function find(token, { uid, day }) {
  const next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10)
  const query = new URLSearchParams({ iCalUID: uid, singleEvents: 'true', timeMin: `${day}T00:00:00+09:00`, timeMax: `${next}T00:00:00+09:00` })
  const { accessRole, items = [] } = await ask(token, `?${query}`)
  if (!['owner', 'writer'].includes(accessRole)) throw new Error(NO_RIGHT)
  return items[0] && { id: items[0].id, etag: items[0].etag, ...readDescription(items[0].description) }
}

/*
 * 書きかえる準備をする。ここでは、まだ何も変えない
 *   target { uid, day, date, known, next }  直している予定。next は { status, today, body }、known は、ここで見ていた内容の一覧
 *   others [{ uid, day, date, known }]      同じ会のほかの日。紹介文だけを同じにする
 * 返すもの：conflicts は、見ていた内容とちがう予定。live は、ほかの日のいまの内容。write() で書く
 */
export async function prepare(target, others) {
  if (!target.uid) throw new Error('この予定は、まだカレンダーとつながっていません。一覧の「カレンダーを読みこむ」を押して、開き直してください。')
  const token = await allow() // 押した直後に開かないと、ブラウザが確認画面を止める
  const [mine, ...rest] = await Promise.all([target, ...others.filter((o) => o.uid)].map(async (e) => ({ ...e, now: await find(token, e) })))
  if (!mine.now) throw new Error(`カレンダーに、${mine.date}のこの予定が見つかりません。日にちが変わったか、消されています。一覧の「カレンダーを読みこむ」を押して、確かめてください。`)
  if (!mine.now.public) throw new Error('この予定は、カレンダーで「公開：する」ではなくなっています。一覧の「カレンダーを読みこむ」を押して、確かめてください。')
  // ほかの日は、紹介文だけを同じにする。「空き」とお知らせは、いまのまま。紹介が空のときは、ほかの日の文章を消さない
  const jobs = [mine, ...rest.filter((o) => o.now?.public).map((o) => {
    const { status, today, body } = o.now
    return { ...o, known: o.known.map((k) => ({ ...k, status, today })), next: { status, today, body: target.next.body || body } }
  })]
  return {
    conflicts: jobs.filter((e) => conflictOf(e.now, e.known, e.next)),
    live: jobs.slice(1).map(({ day, now }) => ({ day, status: now.status, today: now.today })),
    write: async () => {
      for (const { now, next } of jobs) {
        const description = descriptionOf(now, next)
        if (description === null) continue // もう同じ内容
        await ask(token, `/${encodeURIComponent(now.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': now.etag }, body: JSON.stringify({ description }) })
      }
    },
  }
}
