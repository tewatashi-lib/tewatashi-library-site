import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { deleteItem, messageOf, noteLetter, saveItem } from './cms'
import { draftOf, parseBody, siteBlocks } from './content'
import Dialog from './Dialog'
import { letterOf } from './letter'

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
const KEPT = '便りの下書きは、「てわたし便り」の一覧に残っています'
const STALE = '前に作った、何日分かのお知らせの下書きに、この日が入ったままです。出す前に、「てわたし便り」で直すか、消してください'

// 会を直したり、中止したりしたあとに、便りの下書きを保存する。会はもう直っているので、保存できなくても、先へ進む
//   planned  letter.js の planLetter が決めたもの
// 返すもの：保存した下書き item と、画面に出す言葉 told。unsaved は、保存できなかったとき（item は、前の文のままの下書き）
export async function keepLetter({ fresh, take, old, drop, kept, stale, record }) {
  if (drop) return deleteItem(drop).then(() => ({ told: '（前に作ったお知らせの下書きは、いらなくなったので消しました）' }), () => ({ told: '（前に作ったお知らせの下書きが残っています。いらなければ、「てわたし便り」で消してください）' }))
  if (kept) return { told: '（前に書いたお知らせの下書きが残っています。いらなければ、「てわたし便り」で消してください）' }
  if (!fresh && stale) return { told: `（${STALE}）` }
  if (!fresh || (old && !old.posted)) return { told: '' } // 書き足してある下書きは、選んでもらうまで変えない
  try { return { item: await saveItem(letterOf(fresh), take || null, 'save', record.id), told: '' } } catch { return { item: take, told: '', unsaved: true } }
}
const INTRO = { move: '前の日にちや時間で、予定している人がいるかもしれません。', cancel: '中止を知らずに、来る人がいるかもしれません。', back: '中止のお知らせを見て、来るのをやめた人がいるかもしれません。' }
const textOf = (item) => siteBlocks(parseBody(item.bodyJson)).map((b) => b.text || b.items?.map((i) => [i].flat().join('：')).join('\n')).filter(Boolean).join('\n\n').replaceAll('**', '')
// 前に書いた便りの、予定へのボタンだけを、いまの日にちのものにする
const withButton = (item, button, publish) => draftOf({ ...item, date: today() }, parseBody(item.bodyJson).map((b) => (b.type === 'button' && button && b.props.url.includes('/calendar.html#event-') ? { ...b, props: button } : b)), publish)

/*
 * 会を直したり、中止したりしたあとの窓。便りで伝えなくて大丈夫かを聞く。投稿するまで、だれにも見えない
 *   planned  letter.js の planLetter が決めたもの。item は、保存した下書き（保存できなかったら、ない）
 *   unsaved  下書きを保存できなかった。item があれば、前の文のまま
 *   ids      便りの記録を残してある plans の番号
 *   done     会がどうなったか。warnings は、いっしょに知らせること
 *   onPeek   ボタンで開く予定の窓を、投稿する前に見せる
 */
export default function LetterDialog({ kind, planned, item, unsaved, ids, done, warnings, place, onPeek, onEdit, onClose }) {
  const { fresh, old, record } = planned
  const draft = useRef(item || null)
  const behind = useRef(Boolean(unsaved)) // 下書きが、まだ前の文のまま
  const lost = useRef(false) // とじるときに、下書きを残せなかった
  const alert = useRef(null)
  const mine = old && !old.posted // 前に作った下書きに、書き足した文があるとき
  const [pick, setPick] = useState(old?.posted && !old.edited ? 'old' : 'new')
  const [texts, setTexts] = useState(() => ({ new: { title: fresh.title, text: fresh.text }, ...(old && { old: mine ? { title: old.item.title, text: textOf(old.item) } : { title: old.words.title, text: old.words.text } }) }))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { alert.current?.scrollIntoView({ block: 'nearest' }) }, [error]) // 失敗したことに、気づけるようにする
  const now = texts[pick], still = mine && pick === 'old', words = pick === 'old' && !mine ? old.words : fresh
  const set = (patch) => { setTexts((t) => ({ ...t, [pick]: { ...t[pick], ...patch } })); setError('') }
  const run = async (name, work) => { setBusy(name); setError(''); try { await work() } catch (e) { setError(`会は、もう直っています。便りだけが、まだです。${messageOf(e)}`); setBusy('') } }
  // いま見えている文を、便りに書く。action は save（下書き）か publish（投稿）
  const write = async (action) => {
    const publish = action === 'publish'
    if (still) return saveItem(withButton(old.item, fresh.button, publish), old.item, action)
    const target = pick === 'old' || mine ? old.item : draft.current
    const saved = await saveItem({ ...letterOf({ ...words, ...now }, publish), ...(target && { cover: target.cover, coverX: target.coverX, coverY: target.coverY, ...(target.coverZoom && { coverZoom: target.coverZoom }) }) }, target, action, record.id)
    if (pick === 'old') {
      // 前の便りのほうを使うので、いま作った下書きはいらない
      if (draft.current) await deleteItem(draft.current).then(() => { draft.current = null }, () => {})
      await noteLetter(ids, old.record).catch(() => {})
    } else if (!mine) { draft.current = saved; behind.current = false }
    return saved
  }
  const post = () => run('post', async () => { await write('publish'); onClose('投稿しました。てわたし便りに出ました') })
  const edit = () => run('edit', async () => { const from = pick === 'old' ? old.item : null, saved = await write('save'); onEdit({ ...(from || { live: false, showAt: 0 }), ...saved, changed: Boolean(from?.live) }) })
  const skip = () => run('skip', async () => { const gone = !draft.current || await deleteItem(draft.current).then(() => true, () => false); onClose(!gone ? 'お知らせは出していません。下書きは消せなかったので、いらなければ「てわたし便り」で消してください' : mine ? 'お知らせは出していません。前に書いた下書きは、残してあります' : 'お知らせは出していません') })
  // とじるだけなら、下書きは残す。書きかえた文があれば、それも残す
  const close = () => {
    if (busy) return undefined
    if (mine) return onClose('前に書いた便りの下書きが、そのまま残っています。日にちを確かめてください')
    const wrote = texts.new.title !== fresh.title || texts.new.text !== fresh.text
    if (draft.current && !wrote && !behind.current) return onClose(KEPT)
    if (lost.current) return onClose(`会は直っています。便りの下書きは、保存できていません${draft.current ? '。「てわたし便り」に、前の文の下書きが残っています' : ''}`)
    return run('close', async () => {
      const saved = await saveItem(letterOf({ ...fresh, ...texts.new }), draft.current, 'save', record.id)
        .catch((e) => { lost.current = true; throw new Error(`${messageOf(e)} もう一度とじると、下書きを残さずにとじます。`) })
      draft.current = saved; onClose(KEPT)
    })
  }
  const choice = (names) => <div className="ad-field"><div className="ad-seg" role="group" aria-label="どちらの便りにするか">{names.map(([key, label]) => <button key={key} type="button" disabled={Boolean(busy)} aria-pressed={pick === key} onClick={() => setPick(key)}>{label}</button>)}</div></div>
  return <Dialog title="てわたし便りで、伝えなくて大丈夫ですか？" onCancel={close}>
    <p className="ad-done" role="status">{done}</p>
    <p>{INTRO[kind]}{!mine && 'お知らせの下書きを作りました。'}</p>
    {[...warnings, ...(planned.stale ? [`${STALE}。`] : [])].map((w) => <p key={w} className="ad-warn">{w}</p>)}
    {old?.posted && <><p className="ad-hint">前に、<b>{old.item.title}</b> という便りを出しています。</p>{choice([['old', '前の便りを書きかえる'], ['new', '新しく出す']])}
      <p className="ad-hint">{pick === 'old' ? '前の便りが、下の文に変わり、今日の日付で上に出ます。' : '前の便りは、そのまま残ります。前の日にちを見て、まちがえる人がいるかもしれません。'}</p>
      {pick === 'old' && old.edited && <p className="ad-warn">前の便りには、あとから書き足したところがあります。書きかえると、その文は消えます。</p>}</>}
    {mine && <><p className="ad-hint">前に作った下書きに、書き足した文があります。まだ何も変えていません。</p>{choice([['new', '新しい文'], ['old', '前に書いた文']])}
      <p className="ad-hint">{still ? '前に書いた文のまま出します。日にちや時間が、前のままになっていないか、確かめてください。' : '新しい文で出すと、前に書いた文は消えます。'}</p></>}
    <Text label="題" rows={1} value={now.title} readOnly={still || Boolean(busy)} max={60} onChange={(title) => set({ title: title.replace(/\n/g, '') })} />
    <Text label="本文" rows={4} value={now.text} readOnly={still || Boolean(busy)} max={2000} onChange={(text) => set({ text })} />
    {words.button && <><div className="ad-field"><span>記事の下のボタン</span><div className="post-foot"><button type="button" className="btn" onClick={() => onPeek(place)}>{words.button.label}</button></div></div>
      <p className="ad-hint">押すと、{{ move: '直したあとの', cancel: 'その日の', back: 'その日の' }[kind]}予定の窓が開きます。ここで押して、確かめられます。投稿するまで、だれにも見えません。</p></>}
    {error && <p ref={alert} className="ad-warn" role="alert">{error}</p>}
    <button type="button" className="ad-wide ad-go ad-stick" disabled={Boolean(busy)} onClick={post}>{busy === 'post' ? '投稿しています' : 'てわたし便りに投稿する'}</button>
    <button type="button" className="ad-wide" disabled={Boolean(busy)} onClick={edit}>便りの画面で、写真なども足す</button>
    <button type="button" className="ad-wide ad-quiet" disabled={Boolean(busy)} onClick={skip}>伝えなくて大丈夫</button>
  </Dialog>
}
// 文の長さに合わせて、高さが変わる欄
function Text({ label, value, rows, readOnly, max, onChange }) {
  const ref = useRef(null)
  const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` }
  useLayoutEffect(fit, [value])
  // 窓が開いたときと、画面の幅が変わったときに、はかり直す
  useEffect(() => { let width = 0; const watch = new ResizeObserver(([e]) => { if (e.contentRect.width !== width) { width = e.contentRect.width; fit() } }); watch.observe(ref.current); return () => watch.disconnect() }, [])
  return <label className="ad-field">{label}<textarea ref={ref} aria-label={label} className="ad-text" rows={rows} maxLength={max} readOnly={readOnly} value={value} onChange={(e) => onChange(e.target.value)} /></label>
}
