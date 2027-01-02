import { draftOf, MAX, newsId } from './content.js'
import { markOf } from './description.js'
import { timeText } from './plans.js'

// 会の日にち・時間が変わったときや、中止にしたときの、てわたし便りの下書き。変えた内容だけから作り、理由やお客さんの名前は書かない
const WEEK = '日月火水木金土'
export const shortDay = (day) => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`
export const fullDay = (day) => `${shortDay(day)}（${WEEK[new Date(day).getUTCDay()]}）`
export const span = ([a, b]) => `${timeText(a)}〜${timeText(b)}`
const same = (a, b) => String(a) === String(b)
const named = (name, room) => `「${name.length > room ? `${name.slice(0, room - 1)}…` : name}」`

/*
 * 文章を作る
 *   kind   'move'（日にち・時間を直した）、'cancel'（中止）、'back'（中止をやめて、開催に戻した）
 *   name   前にお知らせしていた名前。renamed は、名前も変えたときの、新しい名前
 *   days   [{ day, minutes }]  変わる日。前の日にちと時間
 *   now    { day, minutes }    新しい日にちと時間。日にちが変わるのは、1日だけのとき
 */
export function wordsOf({ kind, name, renamed, days, now, first }) {
  const [{ day, minutes }] = days, n = named(name, MAX.title), head = named(name, MAX.title - 20), many = days.length > 1
  const one = `${fullDay(day)}の${n}`, list = days.map((d) => fullDay(d.day)).join('、'), time = now?.minutes ? span(now.minutes) : ''
  if (kind === 'cancel') return {
    title: `${head}中止のお知らせ`, hint: many ? `${days.length}日分が、中止になりました` : `${fullDay(day)}の会です`,
    text: `${many ? `${n}は、つぎの日が中止になりました。\n${list}` : `${one}は、中止になりました。`}${first && first !== day ? `\n前に、${fullDay(first)}とお知らせしていた会です。` : ''}\n\n予定してくださっていた方は、申し訳ありません。`,
  }
  if (kind === 'back') return { title: `${head}は、開催します`, hint: `${fullDay(now.day)}の会です`, text: `${one}は、中止とお知らせしていましたが、${now.day === day ? '' : `${fullDay(now.day)}に`}開催します。${time && `\n時間は、${time}です。`}` }
  const moved = now.day !== day && !many, timed = !same(now.minutes, minutes), bye = '\n\n予定してくださっていた方は、お気をつけください。'
  const before = minutes && days.every((d) => same(d.minutes, minutes)) ? `前にお知らせしていた時間は、${span(minutes)}です。` : '', also = renamed && renamed !== name ? `\n名前も、${named(renamed, MAX.title)}に変わりました。` : ''
  if (moved) return {
    title: `${head}の日にち${timed ? 'と時間' : ''}が変わりました`, hint: `${fullDay(now.day)}に変わりました`,
    text: `${one}は、${fullDay(now.day)}に変わりました。${time && `\n時間は、${time}${timed ? `です。${before}` : 'で、前と同じです。'}`}${also}${bye}`,
  }
  return {
    title: `${head}の時間が変わりました`, hint: `${time}に変わりました`,
    text: `${many ? `${n}の時間が、${time}に変わりました。\n変わる日は、${list}です。` : `${one}は、時間が${time}に変わりました。`}${before && `\n${before}`}${also}${bye}`,
  }
}

// 予定の窓が開くアドレス。くり返しの会で、ほかの日から動かした回は、元の日（from）で見分ける（js/home.js の placeOf）
export const linkOf = ({ key, day, from }) => (key ? `${window.TEWATASHI_POST.HOME}calendar.html#event-${from || day}-${key}` : '')
export const buttonOf = (place) => (linkOf(place) ? { label: `${shortDay(place.day)}の予定を見る`, url: linkOf(place) } : null)

// 便りの形にする。文章の空いた行で、段落に分ける
export function letterOf({ title, text, hint, button, date }, publish = false) {
  const blocks = text.split(/\n{2,}/).map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t.trim(), styles: {} }] })).filter((b) => b.content[0].text)
  return draftOf({ date, title, text: hint, mode: 'article', url: '', cover: '', coverX: 50, coverY: 50 }, [...blocks, ...(button ? [{ type: 'button', props: button }] : [])], publish)
}
// 作ったままか、あとから書き足されたかを見分けるしるし
export const stampOf = (d) => markOf([d.title, d.text, d.url, d.cover, d.bodyJson].join('\n'))

/*
 * 前の便りも見て、どう出すかを決める
 *   change  wordsOf にわたすもの。place は、ボタンで開く予定（なければ、ボタンを付けない）
 *   before  前に作った便りの記録 { id, mark, was, kind, name, days, under, prev }（plans の viewJson.letter）。なければ undefined
 *           mark は、作ったままの文のしるし。was は、上書きする前の文のしるし（途中で切れて、下書きが前の文のままのとき）。prev は、その前の便り
 *   items   便りの一覧
 * 返すもの：{ fresh, take, old, drop, kept, stale, record }
 *   fresh   新しい文。知らせなくてよければ null
 *   take    作ったままの下書き。新しい文で上書きする
 *   old     前の便り { item, posted, edited, words, record }。書きかえるか、新しく出すかを聞く。words と record は、書きかえるときのもの
 *   drop    もういらなくなった下書き。kept は、いらなくなったが、書き足してあるので残すとき
 *   stale   何日分かをまとめた前の下書きに、この日が入ったままになっている
 *   record  つぎのために残す記録
 */
export function planLetter(change, place, before, items, date) {
  // 消した便りと、作らなかった便りは、とばす
  const alive = flat(before).map((rec) => ({ rec, item: items.find((i) => i.id === rec.id) })).filter(({ item }) => item)
  const stale = alive.some(({ rec, item }) => !item.live && !fits(rec, change) && holds(rec, change))
  return { ...decide(change, place, before, alive, date), ...(stale && { stale }) }
}
function decide(asked, place, before, alive, date) {
  const back = asked.kind === 'back', told = back ? alive.find(({ rec, item }) => item.live && (rec.days.length === 1 || holds(rec, asked))) : null
  // 中止をやめたときは、いちばん新しく出した便りが「中止」のときだけ、開催することを知らせる
  const again = told?.rec.kind === 'cancel'
  const change = again ? { ...asked, days: [told.rec.days.find((d) => d.day === asked.days[0].day) || told.rec.days[0]] } : asked
  const chain = alive.filter(({ rec }) => fits(rec, change)), edited = ({ rec, item }) => ![rec.mark, rec.was].includes(stampOf(item))
  const draft = chain.find(({ rec, item }) => !item.live && !(back && rec.kind === 'move')), posted = back ? chain.find((c) => c === told) : chain.find(({ item }) => item.live)
  const button = place ? buttonOf(place) : null, make = (c) => ({ ...wordsOf(c), button, date })
  const others = (id) => nest(alive.map(({ rec }) => rec).filter((rec) => rec.id !== id).slice(0, KEEP))
  const record = (c, { id = newsId(date), ...more } = {}) => { const prev = others(id); return { id, mark: stampOf(letterOf(make(c))), kind: c.kind, name: c.name, days: c.days, ...more, ...(prev && { prev }) } }
  // 読む人が知っているのは、前の便りを作ったときの日にちと時間
  const since = (rec, c = change) => (rec.kind === 'move' && c.kind === 'move' ? { ...c, name: rec.name, renamed: c.renamed || c.name, days: rec.days } : c)
  const still = (c) => c.kind === 'move' && c.days.every((d) => c.now.day === (c.days.length > 1 ? c.now.day : d.day) && same(d.minutes, c.now.minutes)) // 前と同じに戻った
  const old = posted && (() => {
    const c = since(posted.rec), now = still(c) ? change : c
    return { item: posted.item, posted: true, edited: edited(posted), words: make(now), record: record(now, { id: posted.item.id }) }
  })()
  if (draft) {
    const { rec, item } = draft, wrote = edited(draft), under = again ? undefined : rec.kind === 'move' && change.kind === 'cancel' ? { kind: rec.kind, name: rec.name, days: rec.days } : rec.under
    // 中止をやめたら、その前に作ってあった「日にちが変わりました」に戻す
    const c = again ? change : back ? under && since(under, { ...change, kind: 'move' }) : change.kind === 'cancel' && under ? { ...change, first: under.days[0].day } : since(rec)
    if (!c || still(c)) return wrote ? { fresh: null, kept: true, record: before } : { fresh: null, drop: item, record: others(item.id) || null }
    const next = record(c, { id: item.id, ...(!wrote && { was: stampOf(item) }), ...(change.kind === 'cancel' && under && { under }) })
    return wrote ? { fresh: make(c), old: { item, posted: false, edited: true }, record: next } : { fresh: make(c), take: item, old, record: next }
  }
  if (back && !again) return { fresh: null, record: before || null } // 中止を知らせていないので、いらない
  return { fresh: make(change), old, record: record(change) }
}
const KEEP = 3 // 前の便りを、いくつまで覚えておくか
const flat = (rec) => (rec ? [rec, ...flat(rec.prev)] : [])
const nest = (list) => list.reduceRight((prev, { prev: older, under, was, ...rec }) => ({ ...rec, ...(was && { was }), ...(prev && { prev }) }), undefined)
// 前の便りと、同じ日についてのものか。何日分もまとめた便りを、1日分の文で上書きしない
const holds = (rec, { days }) => days.some((d) => rec.days.some((r) => r.day === d.day))
const fits = (rec, { days }) => rec.days.length === days.length && (days.length === 1 || days.every((d) => rec.days.some((r) => r.day === d.day)))
