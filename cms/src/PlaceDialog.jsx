import { useEffect, useRef, useState } from 'react'
import { messageOf } from './cms'
import Dialog from './Dialog'
import { clockOf, lastDay, minutesOf, nameOf, nearby, newId, wrongPlace } from './plans'

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)

/*
 * 新しい会を下書きで作る窓。event があれば、その下書きの日にち・時間・名前を直す窓
 *   around   { calendar, rows }  お休み・ほかの予約と、いま一覧にある会（時間の重なりを知らせるため）
 *   hintOf   (名前) => その名前にしたとき、紹介がどうなるか
 *   onSave   (form, agree) => 進めたら true。agree は、お休みや重なりを見せて、進めてよいかを聞く仕事
 */
export default function PlaceDialog({ event, around, names, hintOf, onSave, onCancel }) {
  const [form, setForm] = useState(() => ({ id: newId(), name: event?.name || '', day: event?.day || '', from: event?.minutes ? clockOf(event.minutes[0]) : '', to: event?.minutes ? clockOf(Math.min(event.minutes[1], 1439)) : '', held: event ? event.notice.held : true }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState(null)
  const on = useRef(true)
  useEffect(() => { on.current = true; return () => { on.current = false } }, [])
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError('') }
  const near = form.day && !wrongPlace({ ...form, name: '会' }, today()) ? nearby(form, around.calendar, event?.uid) : []
  // カレンダーに入れていない下書きは、予約の一覧に出てこないので、ここでくらべる
  const others = around.rows.filter((r) => r.day === form.day && (!event || r.id !== event.notice.id))
  others.forEach((r) => {
    if (r.state === 'draft' && !r.held && r.minutes && form.from && form.to && minutesOf(form.from) < r.minutes[1] && r.minutes[0] < minutesOf(form.to)) near.push(`下書きの「${r.heading}」と、時間が重なっています。`)
  })
  if (/さま|様(?!々)/.test(form.name)) near.push('お客さんの名前が入っていませんか？ 会の名前は、公開するとサイトに出ます。')
  const tried = useRef(false) // 場所をおさえようとして、できたかわからない
  const hint = form.name.trim() && hintOf(nameOf(form.name), form.day)
  const go = async (sure) => {
    const next = { ...form, name: nameOf(form.name) }, wrong = wrongPlace(next, today())
    if (wrong) return setError(wrong)
    setBusy(true); setError(''); setWarnings(null)
    try { await onSave({ ...next, tried: tried.current }, (list) => { if (!sure) setWarnings(list); return sure }) } catch (e) { if (next.held) tried.current = true; if (on.current) setError(messageOf(e)) } finally { if (on.current) setBusy(false) }
    return undefined
  }
  const cancel = () => !busy && onCancel()
  const button = event ? '直す' : '下書きを作る'
  if (warnings) return <Dialog title="このまま進めますか？" onCancel={() => setWarnings(null)}>
    {warnings.map((w) => <p key={w} className="ad-warn">{w}</p>)}
    <p>まだ何も変えていません。わかっていれば、このまま進められます。</p>
    <button type="button" className="ad-wide" onClick={() => setWarnings(null)}>もどって、直す</button>
    <button type="button" className="ad-wide ad-go" onClick={() => go(true)}>このまま{button}</button>
  </Dialog>
  return <Dialog title={event ? '日にち・時間・名前を直す' : '会を足す'} onCancel={cancel}>
    <p>{event ? 'まだサイトには出ていない会です。直しても、サイトには出ません。' : '下書きとして作ります。公開するまで、サイトには出ません。つぎの画面で、紹介を書いたり、リンクで見せたりできます。'}</p>
    <form onSubmit={(e) => { e.preventDefault(); go(false) }} noValidate>
      <label className="ad-field">会の名前<input value={form.name} maxLength={80} list="ad-names" placeholder="大人の部活" autoComplete="off" disabled={busy} onChange={(e) => set({ name: e.target.value })} /></label>
      {hint && <p className="ad-hint">{hint}</p>}
      <label className="ad-field">日にち<input type="date" value={form.day} min={today()} max={lastDay(today())} disabled={busy} onChange={(e) => set({ day: e.target.value })} /></label>
      <div className="ad-times"><label className="ad-field">始まり<input type="time" value={form.from} disabled={busy} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="ad-field">終わり<input type="time" value={form.to} disabled={busy} onChange={(e) => set({ to: e.target.value })} /></label></div>
      {near.map((w) => <p key={w} className="ad-warn">{w}</p>)}
      <div className="ad-field"><span>場所</span><div className="ad-seg" role="group" aria-label="場所">{[['おさえておく', true], ['おさえない', false]].map(([label, held]) => <button key={label} type="button" disabled={busy} aria-pressed={form.held === held} onClick={() => set({ held })}>{label}</button>)}</div></div>
      <p className="ad-hint">{form.held ? 'Googleカレンダーには「貸切」とだけ入り、会の名前は出ません。Googleの確認画面が出たら、いまログインしているアカウントを選んで、許可してください。'
        : `Googleカレンダーには、何も入れません。${event?.notice.held ? 'おさえてある場所は、あきます。' : ''}公開するまでに、ほかの予約が入ることがあります。`}</p>
      {error && <p className="ad-warn" role="alert">{error}</p>}
      <button className="ad-wide ad-go" disabled={busy}>{busy ? (event ? '直しています' : '作っています') : button}</button>
      <button type="button" className="ad-wide ad-quiet" disabled={busy} onClick={cancel}>やめておく</button>
      <datalist id="ad-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </form>
  </Dialog>
}
