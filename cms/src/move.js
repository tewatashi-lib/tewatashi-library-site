import { descriptionOf, readDescription } from './description.js'
import { addDays, nameOf, placeOfEvent, spanOf } from './plans.js'

// サイトに出ている会の、日にち・時間・名前を動かす計算。ここには、画面も通信もない（test/ で、tools/update_calendar.py の読み方とくらべている）
const post = () => globalThis.window.TEWATASHI_POST
const DAY = 864e5, JST = 9 * 3600e3

// ---- 題名と時間の読み方（tools/update_calendar.py の public_title と minutes と同じ）
const MARK = /^\s*[【[［]\s*イベント\s*[】\]］]\s*/
const NAMED = /[(（][^()（）]*(?:さま|様|さん)[^()（）]*[)）]/g
const CLOCK = /(\p{Nd}{1,2}):(\p{Nd}{2})\s*[-〜~]\s*(\p{Nd}{1,2}):(\p{Nd}{2})/gu
const REST = /イベント時間|^\s*\p{Nd}{1,2}\s*-\s*\p{Nd}{1,2}時|午前中$|午後$/gu
export const isMarked = (summary) => MARK.test(summary)
export const titleOf = (summary) => nameOf(summary.replace(MARK, '').replace(NAMED, '').replace(CLOCK, '').replace(REST, ''))
const clockIn = (summary) => { const [m] = summary.matchAll(CLOCK); if (!m) return null; const [a, b, c, d] = m.slice(1).map((n) => Number(n.normalize('NFKC'))); return [a * 60 + b, c * 60 + d] }

const T = String.raw`(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分)?)`, SPAN = String.raw`${T}\s*(?:[-〜~ー–]|から)\s*${T}`
const spansIn = (line) => [...line.matchAll(new RegExp(SPAN, 'g'))].map(([, a, b, c, d, e, f]) => [a * 60 + Number(b || c || 0), d * 60 + Number(e || f || 0)])
const isSpan = ([a, b]) => a < b && b <= 1440
const KINDS = { イベント時間: 'label', 貸出時間: 'lent' }
// 説明に書いた時間。many は、「イベント時間：①… ②…」のように、1日に何回かある会
function timesIn({ settings, body }) {
  const out = { lent: null, label: null, many: false }
  settings.forEach((line) => { const kind = KINDS[post().settingOf(line)], [span] = spansIn(line.normalize('NFKC')); if (kind && span && isSpan(span)) out[kind] = span })
  body.split('\n').forEach((line) => {
    const flat = line.replace(/[\u2460-\u2473]/g, ' ').normalize('NFKC'), spans = spansIn(flat)
    if (/^[ \t・]*イベント時間[ \t:]/.test(flat) && spans.length > 1 && spans.every(isSpan)) { out.label = [Math.min(...spans.map(([a]) => a)), Math.max(...spans.map(([, b]) => b))]; out.many = true }
  })
  return out
}
// 紹介文に、1日に何回かの時間が書いてあるか
export const manyTimes = (note) => timesIn({ settings: [], body: note }).many
// サイトに出る時間。決まっていなければ null。managed は「公開：する」の予定
export function timeShown({ summary, start, end }, now, managed) {
  const { lent, label } = timesIn(now), whole = Boolean(start.date), { time } = placeOfEvent(start, end)
  if (label) return label
  if (managed && (!whole || lent)) return whole ? lent : lent ? [Math.min(time[0], lent[0]), Math.max(time[1], lent[1])] : time
  return clockIn(summary) || (whole ? null : time)
}

// ---- 動かす
const jst = (ms) => ({ dateTime: `${new Date(ms + JST).toISOString().slice(0, 19)}+09:00`, timeZone: 'Asia/Tokyo' })
const shift = (t, days) => (t.date ? { date: addDays(t.date, days) } : days ? jst(Date.parse(t.dateTime) + days * DAY) : t)
const at = (day, minute) => jst(Date.parse(day) - JST + minute * 60e3)
const inDay = ([a, b]) => [Math.max(0, a), Math.min(1440, b)]
const rewrite = (line, span) => `${post().settingOf(line)}：${spanOf(span)}${line.normalize('NFKC').split(new RegExp(SPAN)).at(-1)}`
const same = (a, b) => String(a) === String(b)

/*
 * 予定を、新しい日にち・時間・名前にしたときの中身。変わる項目だけを返す（変えるところがなければ、空）。書きかえられないときは、理由を投げる
 *   now    カレンダーの、いまの内容（readDescription に source を足したもの）。managed は「公開：する」の予定か
 *   next   { day, time, name, text, open }  変えないものは入れない
 *          text は、説明に書く { status, today, body }。open は、「公開：する」の行を足すとき（前からの書き方の予定を、どの日でもサイトに出すため）
 */
export function movedEvent(now, managed, next) {
  const { source } = now, shown = timeShown(source, now, managed), name = titleOf(source.summary)
  const whole = Boolean(source.start.date), place = placeOfEvent(source.start, source.end), day = next.day || place.day, days = (Date.parse(day) - Date.parse(place.day)) / DAY
  const long = whole ? Date.parse(source.end.date) - Date.parse(source.start.date) > DAY : Date.parse(source.end.dateTime) > Date.parse(at(place.day, 1440).dateTime)
  const time = next.time && !same(next.time, shown) ? next.time : null, open = managed || Boolean(next.open)
  const times = timesIn(now), wanted = next.time || shown
  if (time && times.many) throw new Error('1日に何回かある会なので、時間はここでは直せません。Googleカレンダーの説明の「イベント時間」の行を直してください。')
  if (time && long) throw new Error('何日も続く予定なので、時間はここでは直せません。Googleカレンダーで直してください。')

  let { summary } = source, settings = [...now.settings], start = shift(source.start, days), end = shift(source.end, days)
  if (time && clockIn(summary)) summary = summary.replace(CLOCK, '').replace(/\s+/g, ' ').trim() || summary // 題名の中の時間が、前のまま残らないようにする
  if (next.name && next.name !== name) summary = summary.includes(name) ? summary.replace(name, () => next.name) : `${isMarked(summary) ? '【イベント】' : ''}${next.name}`
  if (time) {
    // 準備と片づけの分は、そのまま付けておく
    const [da, db] = shown ? [time[0] - shown[0], time[1] - shown[1]] : [0, 0], move = (span) => { const to = inDay([span[0] + da, span[1] + db]); return isSpan(to) ? to : time }
    settings = settings.map((line) => ({ イベント時間: () => rewrite(line, time), 貸出時間: () => (times.lent ? rewrite(line, move(times.lent)) : line) })[post().settingOf(line)]?.() ?? line)
    if (!whole || !(times.label || times.lent)) { const to = whole ? time : move(place.time); [start, end] = [at(day, to[0]), at(day, to[1])] }
  }
  if (!managed && open) settings = ['公開：する', ...settings.filter((l) => post().settingOf(l) !== '公開')]
  const compose = () => descriptionOf({ ...now, settings }, next.text || now) ?? (settings.join('\n') === now.settings.join('\n') ? source.description : [settings.join('\n'), now.body].filter(Boolean).join('\n\n'))
  let description = compose()
  const read = () => timeShown({ summary, start, end }, readDescription(description), open)
  // サイトに出る時間が、思ったとおりにならないときは、「イベント時間」の行で決める
  if (wanted && !same(read(), wanted)) {
    settings = [...settings.filter((l) => post().settingOf(l) !== 'イベント時間'), `イベント時間：${spanOf(wanted)}`]
    description = compose()
  }
  if (!same(read(), wanted) || titleOf(summary) !== (next.name || name) || placeOfEvent(start, end).day !== day) throw new Error('この予定は、書き方がほかとちがうので、ここでは直せません。Googleカレンダーで直してください。')
  const when = JSON.stringify([start, end].map((t) => t.date || Date.parse(t.dateTime))) !== JSON.stringify([source.start, source.end].map((t) => t.date || Date.parse(t.dateTime)))
  return { ...(summary !== source.summary && { summary }), ...(description !== source.description && { description }), ...(when && { start, end }) }
}

// 紹介の文章の中に残る、前の日にちと時間。文章は勝手に変えないので、知らせるために探す
export function staleIn(text, { day, time }) {
  const flat = text.normalize('NFKC'), found = []
  if (day) { const [m, d] = [Number(day.slice(5, 7)), Number(day.slice(8))]; found.push(...[...flat.matchAll(new RegExp(`(?<!\\d)0?${m}(?:月\\s*0?${d}日|/0?${d}(?![\\d/]))`, 'g'))].map(([t]) => t)) }
  ;(time || []).forEach((minute) => {
    const h = Math.floor(minute / 60), m = minute % 60, two = String(m).padStart(2, '0'), half = m === 30 ? '|半' : ''
    const tail = `(?::${two}(?!\\d)|時(?:${m ? `${m}分${half}` : '(?!\\d|半|間)'}))`
    found.push(...[...flat.matchAll(new RegExp(`(?<![\\d:/])(?:0?${h}${tail}${h > 12 ? `|午後\\s*${h - 12}${tail}` : ''})`, 'g'))].map(([t]) => t))
  })
  return [...new Set(found)]
}
