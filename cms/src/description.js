// Googleカレンダーの「説明」欄の読み書き。読み方は tools/update_calendar.py と同じ（test/ で、ずれがないか確かめている）
// 文章の形（writeNote など）は、サイトと同じ js/post.js のものを使う
const post = () => globalThis.window.TEWATASHI_POST
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, n, x, name) => (n || x ? String.fromCodePoint(parseInt(n || x, n ? 10 : 16)) : NAMED[name.toLowerCase()] ?? all))

// カレンダーの画面で書いた説明には、HTMLの印が付くことがある
function plain(text) {
  if (/<\/?(?:a|b|i|u|p|br|div|span|ul|ol|li|html-blob)\b[^>]*>/i.test(text)) {
    text = decode(text
      .replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
        const url = decode(href), label = inner.replace(/<[^>]+>/g, '').trim(), shown = decode(label)
        return !label || url.includes(shown) || shown.includes(url) ? url : `${label}：${url}`
      })
      .replace(/<li\b[^>]*>/gi, '\n・').replace(/<br\s*\/?>|<\/?(?:p|div|ul|ol)\b[^>]*>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, ''))
  }
  return post().tidy(text.replace(/\r\n?/g, '\n'))
}
const valueOf = (line) => line.slice(line.search(/[:：]/) + 1).trim()

// settings は「公開：する」「貸出時間：…」などの行。書きかえるときも、そのまま残す
export function readDescription(description = '') {
  const settings = [], body = []
  plain(description).split('\n').forEach((line) => (post().settingOf(line) ? settings : body).push(line))
  const find = (name) => { const line = settings.find((l) => post().settingOf(l) === name); return line ? valueOf(line) : '' }
  return {
    settings,
    public: /^(?:する|はい|ok|可)$/i.test(find('公開').normalize('NFKC')),
    hidden: settings.some((l) => post().settingOf(l) === '公開') && !/^(?:する|はい|ok|可)$/i.test(find('公開').normalize('NFKC')), // 「公開：しない」
    status: ['満席', '残りわずか'].find((s) => s === find('空き').normalize('NFKC')) || '',
    today: find('この日のお知らせ'),
    body: post().tidy(body.join('\n')),
  }
}

// 新しい説明。変えるところがなければ null
export function descriptionOf(now, next) {
  if (now.status === next.status && now.today === next.today && now.body === next.body) return null
  const lines = [...now.settings]
  const put = (name, value) => {
    const at = lines.findIndex((l) => post().settingOf(l) === name)
    if (at >= 0) lines.splice(at, 1, ...(value ? [`${name}：${value}`] : []))
    else if (value) lines.push(`${name}：${value}`)
  }
  if (now.status !== next.status) put('空き', next.status || 'あり')
  if (now.today !== next.today) put('この日のお知らせ', next.today)
  return [lines.join('\n'), next.body].filter(Boolean).join('\n\n')
}

// 下書きに戻したときの説明。場所の予約に使う行だけを残す
const PLACE = ['貸出時間', 'お教室'], placeLines = (now) => now.settings.filter((l) => PLACE.includes(post().settingOf(l)))
export const hiddenDescription = (now) => ['公開：しない', ...placeLines(now)].join('\n')
// 公開し直すときの説明。下書きのあいだに、カレンダーで「貸出時間」などの行が直されていたら、そちらを使う
export function shownDescription(source, hidden) {
  const before = readDescription(source)
  if (placeLines(before).join('\n') === placeLines(hidden).join('\n')) return source
  return [[...before.settings.filter((l) => !PLACE.includes(post().settingOf(l))), ...placeLines(hidden)].join('\n'), before.body].filter(Boolean).join('\n\n')
}
// 下げてあった予定に、だれかが紹介や「空き」を書いていたら、それも入れる
export const writtenIn = (found) => Boolean(found.body || found.today || found.status)
export function reopened(source, found) {
  const base = shownDescription(source, found), now = readDescription(base)
  return descriptionOf(now, { status: found.status || now.status, today: found.today || now.today, body: found.body || now.body }) ?? base
}
// 予定の時間だけが動いたとき、前のまま残っている時間の行
export const staleTimes = (description) => readDescription(description).settings.filter((l) => ['イベント時間', '貸出時間'].includes(post().settingOf(l)))

// ---- 見ていた内容と、カレンダーのいまの内容がちがうか。紹介文は、下書きにも残せるように短い番号で比べる
export const markOf = (text) => { let n = 5381; for (const c of post().tidy(text)) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0; return n.toString(36) }
export const seenOf = ({ status, today, note }) => ({ status: status || '', today: post().tidy(today), note: markOf(note) })
export const isSeen = (now, seen) => now.status === seen.status && now.today === seen.today && (!now.body || markOf(now.body) === seen.note) // 説明が空の予定には、前の回の紹介が出ている
export const conflictOf = (now, known, next) => !(now.status === next.status && now.today === next.today && (!now.body || now.body === next.body)) && !known.some((k) => isSeen(now, k))
// 保存した紹介（公開中の写し）を、カレンダーに書いたときの形にする
export const savedOf = (item, day) => {
  const d = item.days[day] || {}
  return { status: d.status || '', today: post().oneLine(d.blocks || []), note: post().writeNote(item.blocks, item.buttons) }
}
