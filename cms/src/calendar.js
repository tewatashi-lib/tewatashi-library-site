import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth'
import { auth, usingEmulators } from './firebase'
import { conflictOf, descriptionOf, hiddenDescription, isSeen, readDescription, reopened, seenOf, staleTimes, writtenIn } from './description'
import { isMarked, movedEvent, timeShown, titleOf } from './move'
import { CLOSED, newId, overlapsOf, placeOfEvent, placeText } from './plans'

// 管理画面で直した紹介を、Googleカレンダーの「説明」にも書く。ふだん触るのは「公開：する」の予定の説明だけ
// 「下書きに戻す」「中止する」「公開する」のときは、題名を変えたり、予定を消したり、入れ直したりする。「日にち・時間・名前を直す」では、同じ予定を動かす
const CALENDAR = 'p2oun943nrm6ou4m2naldssl7g@group.calendar.google.com' // tools/update_calendar.py と同じカレンダー
const API = `${usingEmulators ? new URL('../gcal', window.location.href).href : 'https://www.googleapis.com/calendar/v3'}/calendars/${encodeURIComponent(CALENDAR)}/events`
const KEEP = 50 * 60e3 // Googleの許可は1時間で切れる
const SAFE = 'サイトもカレンダーも、まだ変えていません。'
const HOLD = '貸切' // 下書きの会のために、場所をおさえておく予定の題名

// 許可は、この画面を開いているあいだだけ覚えておく。どこにも保存しない
let pass = null
export async function allow() {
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
  if (r.ok) return r.status === 204 ? null : r.json()
  const { missing } = options
  if (missing?.includes(r.status)) return null // なくてもよいものを探すとき
  const reason = JSON.stringify(await r.json().catch(() => ''))
  const refuse = (text) => Object.assign(new Error(text), { refused: true }) // カレンダーは、たしかに変わっていない
  if (r.status === 412) throw Object.assign(refuse('書きこむ直前に、カレンダーが直されました。もう一度押してください。'), { clash: true })
  if (r.status === 401) { pass = null; throw refuse(`Googleの許可が切れました。もう一度押してください。${SAFE}`) }
  if (/SERVICE_DISABLED|accessNotConfigured/.test(reason)) throw refuse(`Google側で、カレンダーを使う設定がまだ終わっていません。${SAFE}`)
  if (/insufficientPermissions|SCOPE_INSUFFICIENT/.test(reason)) { pass = null; throw refuse(`カレンダーを直す許可が入っていません。もう一度押して、確認画面でカレンダーの項目にチェックを入れてください。${SAFE}`) }
  if ([403, 404].includes(r.status) && !/rateLimit/i.test(reason)) throw refuse(NO_RIGHT)
  throw Object.assign(new Error('Googleカレンダーに書きこめませんでした。少し待って、もう一度押してください。'), { refused: r.status < 500 })
}
const NO_RIGHT = `このアカウントでは、図書館のGoogleカレンダーを直せません。カレンダーの持ち主のアカウントでログインするか、持ち主から「予定の変更」の権限で共有してもらってください。${SAFE}`

// その日の予定を読む。くり返しの予定なら、その日の1回だけになる
async function find(token, { uid, day, from }) {
  const next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10)
  const query = new URLSearchParams({ iCalUID: uid, singleEvents: 'true', timeMin: `${day}T00:00:00+09:00`, timeMax: `${next}T00:00:00+09:00` })
  const { accessRole, items = [] } = await ask(token, `?${query}`)
  if (!['owner', 'writer'].includes(accessRole)) throw new Error(NO_RIGHT)
  // くり返しの会で、ほかの日から動かした回と同じ日に重なっていたら、元の日で見分ける
  const item = items.find((e) => items.length > 1 && originOf(e) === (from || day)) || items[0]
  return item && shape(item)
}
const originOf = ({ originalStartTime: t }) => (t ? placeOfEvent(t, t).day : '')
const shape = (item) => ({ id: item.id, etag: item.etag, series: Boolean(item.recurringEventId), origin: originOf(item), updated: Date.parse(item.updated) || 0, source: { summary: item.summary || '', description: item.description || '', start: item.start, end: item.end }, ...readDescription(item.description) })
const JSON_TYPE = { 'Content-Type': 'application/json' }
const change = (token, { id, etag }, body) => ask(token, `/${encodeURIComponent(id)}?sendUpdates=none`, { method: 'PATCH', headers: { ...JSON_TYPE, 'If-Match': etag }, body: JSON.stringify(body) })
// くり返しの会は、1日分を書くと、ほかの日の版の番号も変わることがある。中身が見たときのままなら、新しい番号でもう一度書く
async function steady(token, now, work) {
  try { return await work(now) } catch (e) {
    const item = e.clash && await ask(token, `/${encodeURIComponent(now.id)}`, { missing: [404, 410] }), next = item && item.status !== 'cancelled' && shape(item)
    if (!next || JSON.stringify(next.source) !== JSON.stringify(now.source)) throw e
    return work(next)
  }
}

// 前の予定を書きかえるときの日時。終日だった予定を時間つきに変えられるように、使わないほうを空にする
const timeFor = (t) => (t.date ? { date: t.date, dateTime: null } : { date: null, dateTime: t.dateTime, ...(t.timeZone && { timeZone: t.timeZone }) })
const isHold = (found) => found.source.summary === HOLD
// 下げた予定の、いまのカレンダー。だれかが先に「公開：する」にしていれば、その内容を使う。そうでなければ、下げる前の内容に戻す
async function standing(token, plan) {
  const source = JSON.parse(plan.sourceJson), { made } = JSON.parse(plan.viewJson)
  const item = await ask(token, `/${encodeURIComponent(plan.gid)}`, { missing: [404, 410] })
  const found = item && item.status !== 'cancelled' ? shape(item) : null
  // 別の予約に書きかえられていたら、さわらない
  if (found && !found.public && ![HOLD, source.summary].includes(found.source.summary)) throw new Error(`この会のためにおさえてあった予定が、カレンダーで別の名前に直されています。ほかの予約に変わっているかもしれないので、何もしていません。${made ? '「日にち・時間・名前を直す」を押すと、新しく場所をおさえ直せます。' : 'Googleカレンダーを確かめて、この会は、新しい予定として入れてください。'}${SAFE}`)
  // おさえていないはずなのに残っている「貸切」。途中で切れたときのもの。この会の日時に動かして使う
  const stray = Boolean(found && !plan.slot && isHold(found) && plan.state === 'draft')
  const { start, end } = (!stray && found?.source) || source
  const place = placeOfEvent(start, end), moved = found && isHold(found) && !stray && plan.slot && String([place.day, place.time]) !== String([plan.slot.day, plan.slot.time])
  // 画面を開いたあとに、別の日に動かされていた。「空き」とお知らせは前の日のものなので、読みこんでからにする
  if (moved && place.day !== plan.slot.day) throw new Error(`カレンダーで、この会の予定が ${placeText(place)} に動かされています。一覧の「カレンダーを読みこむ」を押して、開き直してください。${SAFE}`)
  if (place.day < new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) throw new Error(`日にちが過ぎているので、公開できません。${made ? '「日にち・時間・名前を直す」で、新しい日にすると公開できます。' : found ? 'Googleカレンダーで、新しい日に動かすと公開できます。' : '「＋ 会を足す」で、同じ名前の新しい会を作ってください。紹介は引きつがれます。'}`)
  const items = await others(token, place.day, plan.gid)
  // 名前が「貸切」のままなら、「公開：する」でも、会の名前と紹介は元のものに戻す。だれかが紹介を書いていたら、そちらを使い、見ていた内容とくらべる
  const ours = found && (!found.public || found.source.summary === HOLD), opened = Boolean(found) && (!ours || writtenIn(found))
  const base = found && !ours ? found.source : { ...source, description: found ? reopened(source.description, found) : source.description }
  const now = readDescription(base.description)
  // 予定の時間だけが動いて、説明の時間が前のままのとき
  const stale = ours && String(place.time) !== String(placeOfEvent(source.start, source.end).time) ? staleTimes(base.description).filter((l) => source.description.includes(l)) : []
  return {
    ...now, opened, day: place.day,
    warnings: [...(moved ? [`カレンダーで、時間が ${placeText(place, place.day)} に変わっています。公開すると、その時間で出ます。`] : []), ...overlapsOf(place, items), ...(stale.length ? [`予定の時間が変わりましたが、説明の「${stale.join('」「')}」は前のままです。公開したあと、Googleカレンダーで直してください。`] : [])],
    // 新しい予定の番号を返す
    put: async (description) => {
      const body = { summary: base.summary, description: description ?? base.description }
      if (found) { await change(token, found, { ...body, ...(stray && { start: timeFor(start), end: timeFor(end) }) }); return { gid: found.id } }
      return insert(token, plan, { ...body, start: source.start, end: source.end })
    },
  }
}
// 同じ日の、ほかの予定
async function others(token, day, gid) {
  const next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10)
  const { accessRole, items = [] } = await ask(token, `?${new URLSearchParams({ singleEvents: 'true', timeMin: `${day}T00:00:00+09:00`, timeMax: `${next}T00:00:00+09:00` })}`)
  if (!['owner', 'writer'].includes(accessRole)) throw new Error(NO_RIGHT)
  return items.filter((e) => e.id !== gid && e.status !== 'cancelled')
}
const MINE = /^t[0-9a-f]{20}$/ // 管理画面で決めた、予定の番号
// 予定を入れる。前に消したものがあれば、それを元に戻す
async function insert(token, plan, whole) {
  const headers = JSON_TYPE, id = MINE.test(plan.gid) ? plan.gid : `t${plan.id}`, again = JSON.stringify({ ...whole, start: timeFor(whole.start), end: timeFor(whole.end), status: 'confirmed' })
  const back = await ask(token, `/${encodeURIComponent(plan.gid)}?sendUpdates=none`, { method: 'PATCH', headers, body: again, missing: [400, 403, 404, 409, 410] })
  if (back && back.status !== 'cancelled') return { gid: back.id }
  // 元に戻せないときは、入れ直す。番号を決めておくと、途中で切れて押し直しても、予定は1つだけになる
  const made = await ask(token, '?sendUpdates=none', { method: 'POST', headers, body: JSON.stringify({ ...whole, id }), missing: [409] })
    || await ask(token, `/${id}?sendUpdates=none`, { method: 'PATCH', headers, body: again, missing: [403, 404, 410] })
    || await ask(token, '?sendUpdates=none', { method: 'POST', headers, body: JSON.stringify({ ...whole, id: `t${newId()}` }) }) // カレンダーのゴミ箱からも消されていたとき
  return { gid: made.id, uid: made.iCalUID, series: false }
}
// 下書きの会のために、場所をおさえる準備。もうおさえてあれば、日にちと時間を動かす。plan は planOfDraft の形に id と slot を足したもの
// spare は、前の予定がほかの予約に変わっていたときに使う、新しい番号
export async function prepareHold(plan, spare) {
  const token = await allow(), { start, end } = JSON.parse(plan.sourceJson)
  const [item, items] = await Promise.all([ask(token, `/${encodeURIComponent(plan.gid)}`, { missing: [404, 410] }), others(token, plan.day, plan.gid)])
  const found = item && item.status !== 'cancelled' ? shape(item) : null
  const whole = { summary: HOLD, description: '公開：しない', start, end }, next = placeOfEvent(start, end), now = found && placeOfEvent(found.source.start, found.source.end)
  if (found && !isHold(found)) return {
    warnings: [`おさえてあった予定は、カレンダーで別の名前に直されています。その予定（${placeText(now)}）はそのままにして、新しく場所をおさえます。`, ...overlapsOf(next, [...items, ...(now.day === next.day ? [item] : [])])],
    write: () => insert(token, { ...plan, gid: spare }, whole),
  }
  const moved = found && plan.slot && ![plan.slot, next].some((at) => String([at.day, at.time]) === String([now.day, now.time]))
  return {
    warnings: [...(moved ? [`カレンダーで、この会の予定が ${placeText(now)} に動かされています。進めると、${placeText(next)} に変わります。`] : []), ...overlapsOf(next, items)],
    // 「公開：しない」の行が消されていたら、もう一度入れる
    write: async () => (found ? (await change(token, found, { start: timeFor(start), end: timeFor(end), ...(!found.hidden && !found.public && { description: whole.description }) }), {}) : insert(token, plan, whole)),
  }
}

/*
 * 書きかえる準備をする。ここでは、まだ何も変えない
 *   target { uid, day, date, known, next }  直している予定。next は { status, today, body }、known は、ここで見ていた内容の一覧
 *   others [{ uid, day, date, known }]      同じ会のほかの日。紹介文だけを同じにする
 *   plan   下書き・中止の予定を公開するとき。write(made) の made は、予定がカレンダーに入ったらすぐ呼ぶ
 * 返すもの：conflicts は、見ていた内容とちがう予定。live は、ほかの日のいまの内容。warnings は、予定の重なりなど。write() で書く
 */
export async function prepare(target, others, plan) {
  if (!plan && !target.uid) throw new Error('この予定は、まだカレンダーとつながっていません。一覧の「カレンダーを読みこむ」を押して、開き直してください。')
  const token = await allow() // 押した直後に開かないと、ブラウザが確認画面を止める
  const [mine, ...rest] = await Promise.all([target, ...others.filter((o) => o.uid)].map(async (e) => ({ ...e, now: plan && e === target ? await standing(token, plan) : await find(token, e) })))
  if (plan && !mine.now.opened) mine.known = [seenOf({ status: mine.now.status, today: mine.now.today, note: mine.now.body })] // ここで下げた内容なので、くらべなくてよい
  if (!mine.next) mine.next = { status: mine.now.status, today: mine.now.today, body: mine.now.body } // 前からの書き方の予定は、説明を変えない
  if (!mine.now) throw new Error(`カレンダーに、${mine.date}のこの予定が見つかりません。日にちが変わったか、消されています。一覧の「カレンダーを読みこむ」を押して、確かめてください。`)
  if (!plan && !mine.now.public) throw new Error('この予定は、カレンダーで「公開：する」ではなくなっています。一覧の「カレンダーを読みこむ」を押して、確かめてください。')
  // ほかの日は、紹介文だけを同じにする。「空き」とお知らせは、いまのまま。紹介が空のときは、ほかの日の文章を消さない
  const jobs = [mine, ...rest.filter((o) => o.now?.public).map((o) => {
    const { status, today, body } = o.now
    return { ...o, known: o.known.map((k) => ({ ...k, status, today })), next: { status, today, body: mine.next.body || body } }
  })]
  return {
    conflicts: jobs.filter((e) => conflictOf(e.now, e.known, e.next)),
    live: jobs.slice(1).map(({ day, now }) => ({ day, status: now.status, today: now.today })),
    warnings: mine.now.warnings || [],
    write: async (made) => {
      for (const { now, next } of jobs) {
        const description = descriptionOf(now, next)
        if (now.put) { await made({ ...await now.put(description), day: now.day }); continue }
        if (description === null) continue // もう同じ内容
        await change(token, now, { description })
      }
    },
  }
}

// 下書きの会のためにおさえてあった場所をあける。消すのは、ここで「貸切」にした予定だけ。ほかの予約に変わっていたら、さわらずに false を返す
export async function release(plan) {
  const token = await allow()
  const item = await ask(token, `/${encodeURIComponent(plan.gid)}`, { missing: [404, 410] })
  if (!item || item.status === 'cancelled') return true
  const found = shape(item)
  if (!isHold(found) || writtenIn(found)) return false
  await ask(token, `/${encodeURIComponent(item.id)}?sendUpdates=none`, { method: 'DELETE', headers: { 'If-Match': item.etag }, missing: [404, 410] })
  return true
}

/*
 * 下書きに戻す・中止する準備。ここでは、まだ何も変えない
 *   targets [{ uid, day, date, plan }]  下げる予定。plan は、前に途中で止まったときの記録
 *   rest    [{ uid, day, calendar }]    残る日
 * 返すもの：targets のそれぞれに、いまの内容 now（もうカレンダーに書けていたら null）と、書く仕事 write(held)。copy() は、残る日へ紹介を写す
 */
export async function prepareLower(targets, rest) {
  if (targets.some((t) => !t.uid)) throw new Error('この予定は、まだカレンダーとつながっていません。一覧の「カレンダーを読みこむ」を押して、開き直してください。')
  const token = await allow()
  const ready = await Promise.all(targets.map(async (t) => {
    const now = await find(token, t)
    const done = !now || now.hidden // もう下がっている
    if (done && (t.plan?.step !== 'doing' || t.plan.state === 'live')) throw new Error(now ? `${t.date}の予定は、カレンダーで「公開：しない」になっています。一覧の「カレンダーを読みこむ」を押して、確かめてください。` : `カレンダーに、${t.date}のこの予定が見つかりません。日にちが変わったか、消されています。一覧の「カレンダーを読みこむ」を押して、確かめてください。`)
    return {
      ...t, now: done ? null : now,
      write: (held) => steady(token, now, (now) => (held
        ? change(token, now, { summary: HOLD, description: hiddenDescription(now) }) // だれでも見られるので、会の名前と紹介は残さない
        : ask(token, `/${encodeURIComponent(now.id)}?sendUpdates=none`, { method: 'DELETE', headers: { 'If-Match': now.etag }, missing: [404, 410] }))),
    }
  }))
  return { targets: ready, copy: await heirsOf(token, ready, rest) }
}
// 説明が空の日は、ほかの日の紹介を引きついでいる。その日を下げたり、名前を変えたりする前に、残る日へ写す仕事。いちばん早い日に写すと、そのあとの日にも出る
async function heirsOf(token, leaving, rest) {
  const texts = new Set(leaving.map((t) => t.now?.body).filter(Boolean)), heirs = []
  for (const r of rest.filter((o) => o.uid && texts.has(o.calendar.note)).sort((a, b) => a.day.localeCompare(b.day))) {
    if (!texts.has(r.calendar.note)) continue
    const now = await find(token, r)
    if (now?.body) { if (now.body === r.calendar.note) texts.delete(now.body); continue }
    if (now && !now.hidden) { heirs.push({ now, body: r.calendar.note }); texts.delete(r.calendar.note) }
  }
  return async () => { for (const { now, body } of heirs) await change(token, now, { description: descriptionOf(now, { status: now.status, today: now.today, body }) }) }
}

/*
 * サイトに出ている会の、日にち・時間・名前を直す準備。ここでは、まだ何も変えない
 *   targets [{ uid, day, from, date, name, minutes, managed, known, text, plan }]  直す予定。known は、ここで見ていた内容の一覧
 *           text は、いまサイトに出ている内容 { status, today, body }（説明に書いてあるものとちがうときだけ）。カレンダーの内容がそのまま出ているなら { inherit }（説明が空のときに出ている紹介）。plan は、前に直したときの記録
 *   rest    残る日。名前を変えるときに、紹介を写す
 *   next    { day, time, name, body }  変えないものは入れない。body は、直した先の名前に、もうある紹介
 * 返すもの：targets のそれぞれに、いまの内容 now・was（日時と名前）、新しい日時 place、画面を開いたあとに直されていたか changed、書く仕事 write()。warnings は、お休みや重なり
 */
export async function prepareMove(targets, rest, next) {
  if (targets.some((t) => !t.uid)) throw new Error('この予定は、まだカレンダーとつながっていません。一覧の「カレンダーを読みこむ」を押して、開き直してください。')
  const token = await allow(), warnings = []
  const ready = await Promise.all(targets.map(async (t) => {
    // 前に直した予定は、番号で探す。サイトの読みこみが古くても、途中で止まっていても、動いた先で見つかる
    const item = t.plan?.state === 'live' && t.plan.gid && await ask(token, `/${encodeURIComponent(t.plan.gid)}`, { missing: [404, 410] })
    const now = item && item.status !== 'cancelled' ? shape(item) : await find(token, t), half = t.plan?.state === 'live' && t.plan.step === 'doing'
    const ours = t.plan?.state === 'live' && t.plan.step === 'done' && JSON.parse(t.plan.viewJson).edited === Math.floor(now?.updated / 1000) // さいごに直したのは、この管理画面
    if (!now) throw new Error(`カレンダーに、${t.date}のこの予定が見つかりません。日にちが変わったか、消されています。一覧の「カレンダーを読みこむ」を押して、確かめてください。${SAFE}`)
    if (now.hidden || (t.managed && !now.public)) throw new Error(`${t.date}の予定は、カレンダーで「公開：する」ではなくなっています。一覧の「カレンダーを読みこむ」を押して、確かめてください。${SAFE}`)
    const was = placeOfEvent(now.source.start, now.source.end), name = titleOf(now.source.summary), minutes = timeShown(now.source, now, now.public), day = next.day || was.day
    const changed = !half && !ours && (was.day !== t.day || String(minutes) !== String(t.minutes) || name !== t.name || (now.public && !t.known.some((k) => isSeen(now, k))))
    const items = await others(token, day, now.id)
    // 前からの書き方の予定は、図書館の日で、知っている名前のときだけサイトに出る。そこから外れるなら、「公開：する」を書き足す
    const open = !now.public && !isMarked(now.source.summary) && (Boolean(next.name) || !items.some((e) => CLOSED.test(e.summary) || /open ?day|[解開]放/i.test(e.summary)))
    if (open && now.body) throw new Error(`この会は、前からの書き方で、カレンダーの説明に「公開：する」がありません。説明の文章を出してよいかわからないので、何も変えていません。Googleカレンダーの説明のいちばん上に「公開：する」と書くと、ここで直せるようになります。`)
    const shown = t.text && 'inherit' in t.text ? { status: now.status, today: now.today, body: now.body || t.text.inherit } : t.text
    const text = open ? { status: shown?.status || '', today: shown?.today || '', body: '' } : now.public && !changed ? shown : null, body = now.public || open ? next.body : ''
    const patch = movedEvent(now, now.public, { ...next, open, ...((text || body) && { text: { ...(text || now), ...(body && { body }) } }) })
    const source = { ...now.source, ...patch }, place = placeOfEvent(source.start, source.end)
    if (patch.start) overlapsOf(place, items).forEach((w) => warnings.push(targets.length > 1 ? `${t.date.split('（')[0]}：${w}` : w))
    const later = readDescription(source.description)
    return {
      ...t, now, changed, was: { day: was.day, minutes, name }, place: { day, minutes: timeShown(source, later, now.public || open), name: next.name || name }, source, shown: { managed: now.public || open, status: later.status, today: later.today, note: later.body },
      write: async () => (Object.keys(patch).length ? Date.parse((await steady(token, now, (now) => change(token, now, { ...patch, ...(patch.start && { start: timeFor(patch.start), end: timeFor(patch.end) }) }))).updated) : now.updated || Date.now()),
    }
  }))
  return { targets: ready, warnings: [...new Set(warnings)], copy: next.name ? await heirsOf(token, ready, rest) : async () => {} }
}
