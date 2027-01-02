import { secondsOf } from './content.js'

// 下書きに戻した会・中止の会（Firestoreの plans）を、予定の一覧に重ねる形にする。ここには、画面も通信もない（test/ で確かめている）
const LATE = 3 * 3600 // カレンダーの取りこみ（1時間ごと）が、もう済んでいるはずの時間（秒）
const JST = 9 * 3600e3

// Googleカレンダーの start と end を、日本時間の日にちと、0時からの分の数にする
export function placeOfEvent(start, end) {
  if (start.date) return { day: start.date, time: [0, 1440] }
  const from = Date.parse(start.dateTime) + JST, to = Date.parse(end.dateTime) + JST
  const day = new Date(from).toISOString().slice(0, 10), zero = Date.parse(day)
  return { day, time: [(from - zero) / 60e3, Math.min(1440, (to - zero) / 60e3)] }
}
const clock = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
export const spanOf = ([a, b]) => `${clock(a)}〜${clock(b)}`
// 「1月20日 10:00〜12:00」。day と同じ日なら、時間だけ
export const placeText = (at, day = '') => `${at.day === day ? '' : `${Number(at.day.slice(5, 7))}月${Number(at.day.slice(8))}日 `}${spanOf(at.time)}`

// 公開する前に知らせること。お休みの日と、時間の重なり。印の言葉は tools/update_calendar.py と同じ
export const CLOSED = /お休み|休館|閉館/, NO_PLACE = /open ?day|[解開]放|不在/i
export function overlapsOf({ day, time }, items) {
  const out = []
  items.forEach((e) => {
    const title = e.summary || '予定', at = placeOfEvent(e.start, e.end)
    if (CLOSED.test(title)) return out.push('この日は、図書館のお休みの日です。')
    if (NO_PLACE.test(title)) return undefined
    const from = at.day < day ? 0 : at.time[0], whole = Boolean(e.start.date)
    return from < time[1] && time[0] < at.time[1] && out.push(`「${title}」${whole ? '（時間は確認中）' : `（${spanOf(at.time)}）`}と、時間が重なっています。`)
  })
  return [...new Set(out)]
}

// サイトが読むしるし。下書きの会は、番号と日にちだけ。名前は、中止のときだけ入れる
export function noticeOfPlan({ uid, day, series, state, quiet, held, n }, view) {
  const shown = state === 'cancelled' && !quiet
  const [from, to] = (shown && view.time) || [-1, -1]
  return { uid, day, series, held, n, state: shown ? 'cancelled' : 'hidden', title: shown ? view.title : '', from, to }
}

/*
 * 一覧に重ねる形（js/post.js の withNotices）。calendar は js/calendar-data.js の内容、now はいまの時刻（ミリ秒）
 *   state  'draft'（下書き）、'cancelled'（中止）、''（サイトに出ている予定に、知らせだけを付けるとき）
 *   知らせ  moved カレンダーで日時が変わった、lost カレンダーから消えた、asked カレンダーで「公開：する」になった、
 *          stuck 途中で止まった、waiting 公開したが、まだ読みこまれていない
 */
export function noticesOf(plans, calendar, now) {
  const today = new Date(now + JST).toISOString().slice(0, 10), name = window.TEWATASHI_POST.plainName
  return plans.flatMap((p) => {
    const view = JSON.parse(p.viewJson), source = JSON.parse(p.sourceJson), at = secondsOf(p.updatedAt), late = now / 1000 - at > LATE
    const look = (kind) => Object.entries(calendar).flatMap(([day, d]) => (d[kind] || []).filter((e) => e.uid === p.uid && (!p.series || (view.origin ? (e.from || day) === view.origin : day === p.day || e.from === p.day))).map((e) => ({ day, e })))[0]
    const shown = look('events'), base = { id: p.id, uid: p.uid, day: p.day, series: p.series, held: p.held, n: p.n, at, past: p.day < today }
    const renewed = shown && shown.e.edited > at + 60 // 下げたあとに、カレンダーで直された
    if (p.step === 'doing' && shown) return [{ ...base, day: shown.day, held: true, state: '', event: shown.e, stuck: p.state }]
    if (p.state === 'live' && p.step === 'doing') return base.past ? [] : [{ ...base, held: true, state: '', event: view, stuck: p.state }]
    if (p.state === 'live') {
      // 日にち・時間・名前を直したあと、サイトの読みこみが前のままのあいだは、直した内容を出しておく
      if (view.moved && !late && !base.past && shown && shown.e.edited < view.edited) return [{ ...base, held: true, state: '', event: { ...shown.e, ...view }, waiting: true, ...(p.series && { was: shown.day }) }]
      const here = shown || (calendar[p.day]?.events || []).some((e) => name(e.title) === name(view.title))
      return here || late || base.past ? [] : [{ ...base, held: true, state: '', event: view, waiting: true }]
    }
    if (p.state === 'cancelled') return renewed || (base.past && !p.quiet) ? [] : [{ ...base, state: 'cancelled', event: view, quiet: p.quiet, ...(p.step === 'doing' && { stuck: p.state }) }]
    if (renewed) return [{ ...base, day: shown.day, past: shown.day < today, state: 'draft', event: shown.e, asked: true }]
    // known は、ここに記録するより前からの予定。読みこみが古いだけなので、「動いた」とは見ない
    const kept = look('kept'), known = kept && kept.e.edited <= at, draft = { ...base, held: p.held || Boolean(kept && !known), made: Boolean(view.made), half: Boolean(view.half), state: 'draft', event: view, ...(p.step === 'doing' && { stuck: p.state }) }
    if (!draft.held) return [draft]
    // slot は、カレンダーのどこにおさえてあると思っているか。公開の前に、いまのカレンダーとくらべる
    const was = placeOfEvent(source.start, source.end); draft.slot = was
    if (!kept) return [{ ...draft, lost: late && !base.past && !shown }]
    if (known || (kept.day === was.day && String(kept.e.time) === String(was.time))) return [{ ...draft, ...(kept.e.asked && { asked: true }) }]
    // イベントの時間が、予定の枠と同じだったときだけ、いっしょに変える
    const time = String(view.time) === String(was.time) ? kept.e.time : view.time
    return [{ ...draft, ...(kept.e.asked && { asked: true }), slot: { day: kept.day, time: kept.e.time }, day: kept.day, past: kept.day < today, event: { ...view, time }, moved: placeText({ day: kept.day, time: kept.e.time }, was.day) }]
  })
}

// ---- 管理画面で作る、新しい会。まだ一度もサイトに出ていない
export const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('') // 会の番号
export const MADE = 99 // その日の何番目か、の代わり。いちばん後ろに置くので、前に送ったアドレスの番号がずれない
const AHEAD = 128 // 何日先まで作れるか。サイトに並ぶ長さ（js/home.js）と同じ
export const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)
export const lastDay = (today) => addDays(today, AHEAD)
export const minutesOf = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
export const timeText = (m) => `${Math.floor(m / 60)}時${m % 60 ? `${m % 60}分` : ''}`
export const timeOf = ({ from, to }) => `${timeText(minutesOf(from))}〜${timeText(minutesOf(to))}` // サイトでの時間の書き方（js/home.js の span と同じ）
// 会の名前を、サイトに出る形にそろえる。余分な空白や、からのカッコは取る（tools/update_calendar.py の public_title と同じ）
export const nameOf = (name) => name.replace(/[(（]\s*[)）]/g, '').replace(/\s+/g, ' ').replace(/^[ 　・、]+|[ 　・、]+$/g, '')
export const clockOf = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
// 会の名前に使えない言葉。サイトの読みこみ（tools/update_calendar.py）が、お休みの日・貸切・場所の予約でないもの・お客さんの名前・時間として読む
const WORDS = [
  [/お休み|休館|閉館/, '「お休み」「休館」「閉館」が入っていると、図書館のお休みの日になってしまいます。別の言葉にしてください。'],
  [/open ?day|[解開]放|不在/i, '「open day」「開放」「不在」が入っていると、会として出せません。別の言葉にしてください。'],
  [/仮[)）]|[(（]仮|仮予約|^\s*(?:個人)?(?:貸切|貸し切り|貸出)\s*$/, '「貸切」「仮予約」などは、会の名前にできません。会の名前を入れてください。'],
  [/[(（][^()（）]*(?:さま|様|さん)[^()（）]*[)）]/, 'カッコの中に、人の名前を入れないでください。サイトに出ることがあります。'],
  [/\d{1,2}[:：]\d{2}|\d{1,2}時(?:\d{1,2}分|半)?\s*(?:から|[-〜~ー–]|スタート|開始)|イベント時間|^\s*\d{1,2}\s*-\s*\d{1,2}時|(?:午前中|午後)$/, '時間は、下の欄に入れてください。'],
  [/^\s*[【[［]\s*イベント/, '「【イベント】」は、付けなくて大丈夫です。'],
]
// だめなら、その理由。よければ空
export function wrongPlace({ name, day, from, to }, today) {
  if (!name.trim()) return '会の名前を入れてください。'
  if (name.trim().length > 60) return '会の名前は、60文字までにしてください。'
  const word = WORDS.find(([pattern]) => pattern.test(name.trim()) || pattern.test(name.normalize('NFKC').trim()))
  if (word) return word[1]
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return '日にちを選んでください。'
  if (day < today) return '過ぎた日は選べません。'
  if (day > lastDay(today)) return '4か月より先の日は、まだ選べません。'
  if (!/^\d\d:\d\d$/.test(from) || !/^\d\d:\d\d$/.test(to)) return '始まりと終わりの時間を入れてください。'
  return minutesOf(to) <= minutesOf(from) ? '終わりの時間は、始まりより後にしてください。' : ''
}
// いまサイトに出ている予定（1時間ごとの読みこみ）とくらべて、知らせること。mine は、この会のためにおさえてある予定の番号
export function nearby({ day, from, to }, calendar, mine = '') {
  const d = calendar[day] || {}, out = d.closed ? ['この日は、図書館のお休みの日です。'] : []
  // サイトに出ている会は、自分の予約をのぞいてくらべる
  const mineAt = (d.events || []).findIndex((e) => mine && e.uid === mine), busy = mineAt >= 0 && d.uses ? d.uses.filter((u) => u.event !== mineAt).map((u) => u.time) : d.busy
  const own = (d.kept || []).filter((e) => e.uid === mine).map((e) => String(e.time))
  const over = (list, label) => (list || []).filter((t) => !own.includes(String(t)) && minutesOf(from) < t[1] && t[0] < minutesOf(to)).forEach((t) => out.push(`${label}（${spanOf(t)}）と、時間が重なっています。`))
  if (from && to) { over(busy, 'ほかの予約'); over(d.hold, '仮の予約') }
  return out
}
// 記録の形。old があれば、その会の日にち・時間・名前を直したもの
// note は、前からカレンダーに書いてある、同じ会の紹介
export function planOfDraft({ id, name, day, from, to, note = '' }, old) {
  const gid = old?.gid || `t${id}`, at = (clock) => ({ dateTime: `${day}T${clock}:00+09:00`, timeZone: 'Asia/Tokyo' })
  return {
    uid: old?.uid || `${gid}@google.com`, day, series: false, state: 'draft', quiet: false, held: false, gid, n: MADE,
    sourceJson: JSON.stringify({ summary: name.trim(), description: '公開：する\n空き：あり', start: at(from), end: at(to) }),
    // edited が0なので、前からある同じ名前の会の紹介を、そのまま引きつぐ
    viewJson: JSON.stringify({ title: name.trim(), time: [minutesOf(from), minutesOf(to)], managed: true, edited: 0, status: '', today: '', note, made: true }),
  }
}
