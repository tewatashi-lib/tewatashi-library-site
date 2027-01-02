import { useEffect, useRef, useState } from 'react'
import { messageOf } from './cms'
import Dialog from './Dialog'
import { fullDay, shortDay, span } from './letter'
import { manyTimes, staleIn } from './move'
import { OldText } from './parts'
import { clockOf, lastDay, minutesOf, nameOf, nearby, wrongPlace } from './plans'

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
const PASS = 'Googleの確認画面が出たら、いまログインしているアカウントを選んで、許可してください。'

/*
 * サイトに出ている会の、日にち・時間・名前を直す窓
 *   later    この日より先の、同じ名前の会
 *   asked    前に途中で止まった仕事の続きなら、そのとき頼んだ内容 { day, time, name, days, uids }
 *   text     紹介の文章。前の日にちや時間が残っていたら知らせる
 *   hintOf   (名前) => その名前にしたとき、紹介がどうなるか
 *   loses    この日だけの「空き」やお知らせが、紹介の下書きを公開するまで、新しい日に出ない
 *   onSave   (直すところ, { all, form }, agree) => 進めたら true。agree は、先に直されていた日と、お休みや重なりを見せて、進めてよいかを聞く仕事
 */
export default function MoveDialog({ event, later, asked, around, text, hintOf, loses, onSave, onCancel }) {
  const at = event.minutes, [first] = useState(() => ({ name: event.name, day: event.day, from: at ? clockOf(at[0]) : '', to: at ? clockOf(Math.min(at[1], 1439)) : '' }))
  const [form, setForm] = useState(() => ({ ...first, ...(asked?.name && { name: asked.name }), ...(asked?.day && { day: asked.day }), ...(asked?.time && { from: clockOf(asked.time[0]), to: clockOf(Math.min(asked.time[1], 1439)) }) }))
  const [every, setEvery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stop, setStop] = useState(null) // { warnings, changed }  進める前に見せるもの
  const agreed = useRef(new Set()) // 見たうえで、進めると決めたもの
  const on = useRef(true), alert = useRef(null)
  useEffect(() => { on.current = true; return () => { on.current = false } }, [])
  useEffect(() => { alert.current?.scrollIntoView({ block: 'nearest' }) }, [error]) // 失敗したことに、気づけるようにする
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError('') }

  const name = nameOf(form.name), moved = form.day !== first.day, timed = form.from !== first.from || form.to !== first.to, named = name !== first.name
  const wrong = wrongPlace({ name: named ? form.name : '会', day: moved ? form.day : today(), from: timed ? form.from : '10:00', to: timed ? form.to : '11:00' }, today())
    || (moved && around.rows.some((r) => r.uid === event.uid && r.day === form.day) ? 'この日には、同じくり返しの会がもうあるので、動かせません。' : '')
  const time = !wrong && timed ? [form.from === first.from ? at[0] : minutesOf(form.from), form.to === first.to ? at[1] : minutesOf(form.to)] : at
  // 続きのときは、前に頼んだところも、もう一度わたす。元の日時や名前に戻すこともできる
  const next = { ...((moved || asked?.day) && { day: form.day }), ...((timed || asked?.time) && time && { time }), ...((named || asked?.name) && { name }) }
  const all = asked ? asked.days.length > 1 : every && !moved && (timed || named), targets = all ? [event, ...later] : [event]
  const ready = !wrong && Object.keys(next).length > 0
  const notes = [...(event.dates[event.day]?.status ? [`「${event.dates[event.day].status}」の会です。申し込んだ人には、便りとは別に、直接の連絡もお願いします。`] : []), ...(event.day === today() && (moved || timed) ? ['今日の会です。もう、向かっている人がいるかもしれません。'] : [])]
  const near = []
  if (ready && (moved || timed) && time) {
    const clock = { from: clockOf(time[0]), to: clockOf(time[1]) }
    targets.forEach((t) => nearby({ day: moved ? form.day : t.day, ...clock }, around.calendar, t.uid).forEach((w) => near.push(all ? `${shortDay(t.day)}：${w}` : w)))
    // カレンダーに入れていない下書きは、予約の一覧に出てこないので、ここでくらべる
    around.rows.filter((r) => r.state === 'draft' && !r.held && r.minutes && targets.some((t) => r.day === (moved ? form.day : t.day)) && time[0] < r.minutes[1] && r.minutes[0] < time[1]).forEach((r) => near.push(`下書きの「${r.heading}」と、時間が重なっています。`))
  }
  if (named && /さま|様(?!々)/.test(form.name)) near.push('お客さんの名前が入っていませんか？ 会の名前は、サイトに出ます。')
  const left = staleIn(text, { day: moved ? event.day : '', time: timed ? at : null }), many = manyTimes(event.calendar.note)

  const go = async () => {
    setError(''); setStop(null)
    const ask = (warnings, changed = []) => {
      const fresh = warnings.filter((w) => !agreed.current.has(w)), other = changed.filter((t) => !agreed.current.has(t.now.etag))
      if (!fresh.length && !other.length) return true
      setStop({ warnings: fresh, changed: other })
      return false
    }
    if (!ask(moved || timed ? notes : [])) return
    setBusy(true)
    try { await onSave(next, { all, moved, timed, named, left }, (changed, warnings) => ask(warnings, changed)) } catch (e) { if (on.current) setError(messageOf(e)) } finally { if (on.current) setBusy(false) }
  }
  const goOn = () => { stop.warnings.forEach((w) => agreed.current.add(w)); stop.changed.forEach((t) => agreed.current.add(t.now.etag)); go() }
  const cancel = () => !busy && onCancel()
  if (stop) return <Dialog title={stop.changed.length ? 'カレンダーが、先に直されています' : 'このまま進めますか？'} onCancel={() => setStop(null)}>
    {stop.changed.length > 0 && <p>ここを開いたあとに、ミューズかカレンダーで直されたようです。いまの内容は、つぎのとおりです。</p>}
    {stop.changed.map((t) => <div key={t.day}><p><b>「{t.was.name}」{fullDay(t.was.day)}　{t.was.minutes ? span(t.was.minutes) : '時間なし'}</b></p>{t.now.public && <OldText date={fullDay(t.was.day)} now={t.now} />}</div>)}
    {stop.warnings.map((w) => <p key={w} className="ad-warn">{w}</p>)}
    <p>まだ何も変えていません。{stop.changed.length ? `進めると、${[next.day && '日にち', next.time && '時間', next.name && '名前'].filter(Boolean).join('と')}だけを直します。ほかは、この新しい内容のままです。` : 'わかっていれば、このまま進められます。'}</p>
    <button type="button" className="ad-wide" onClick={() => setStop(null)}>もどって、直す</button>
    <button type="button" className="ad-wide ad-go" onClick={goOn}>このまま直す</button>
  </Dialog>
  return <Dialog title="日にち・時間・名前を直す" onCancel={cancel}>
    <p><b>いま　{fullDay(event.day)}　<span className="nb">{event.time}</span></b>{event.dates[event.day]?.status && `　${event.dates[event.day].status}`}</p>
    {asked && <p className="ad-warn">前に直そうとして、途中で止まっています。前に頼んだ内容を、下に入れておきました。押すと、続きからできます。</p>}
    <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) go() }} noValidate>
      <label className="ad-field">会の名前<input value={form.name} maxLength={80} autoComplete="off" disabled={busy} onChange={(e) => set({ name: e.target.value })} /></label>
      {named && name && <p className="ad-hint">{hintOf(name)}</p>}
      <label className="ad-field">日にち<input type="date" value={form.day} min={today()} max={lastDay(today())} disabled={busy || (asked && asked.days.length > 1)} onChange={(e) => set({ day: e.target.value })} /></label>
      <div className="ad-times"><label className="ad-field">始まり<input type="time" value={form.from} disabled={busy || many} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="ad-field">終わり<input type="time" value={form.to} disabled={busy || many} onChange={(e) => set({ to: e.target.value })} /></label></div>
      {many && <p className="ad-hint">1日に何回かある会なので、時間は<a href="https://calendar.google.com/" target="_blank" rel="noopener">Googleカレンダー</a>の説明の「イベント時間」の行で直してください。日にちと名前は、ここで直せます。</p>}
      {(moved || timed ? [...notes, ...near] : near).map((w) => <p key={w} className="ad-warn">{w}</p>)}
      {left.length > 0 && <p className="ad-warn">紹介の文章の中に「{left.join('」「')}」が残っています。文章は変わらないので、直したあとに、紹介も直してください。</p>}
      {wrong && <p className="ad-warn" role="alert">{wrong}</p>}
      {moved && loses && <p className="ad-warn">{fullDay(event.day)}だけの「空き」やお知らせは、紹介の下書きを公開するまで、新しい日に出ません。</p>}
      {moved && later.length > 0 && <p className="ad-hint">日にちは、この日だけ動きます。ほかの日（{later.map((o) => shortDay(o.day)).join('、')}）は、そのままです。</p>}
      {!asked && !moved && (timed || named) && later.length > 0 && <div className="ad-field"><span>どの日を直すか</span><div className="ad-seg" role="group" aria-label="どの日を直すか">{[['この日だけ', false], [`この日から先の全部（${later.length + 1}日）`, true]].map(([label, value]) => <button key={label} type="button" disabled={busy} aria-pressed={every === value} onClick={() => setEvery(value)}>{label}</button>)}</div></div>}
      {all && <p className="ad-hint"><b>{targets.map((t) => shortDay(t.day)).join('、')}</b> が変わります。{later.some((o) => o.uid === event.uid) && '4か月より先の日は、まだ変わりません。'}</p>}
      {(moved || timed) && <p className="ad-hint">直したあとに、てわたし便りでお知らせするかを聞きます。下書きは、こちらで作っておきます。</p>}
      <p className="ad-hint">サイトとGoogleカレンダーの両方が変わります。{PASS}</p>
      {error && <p ref={alert} className="ad-warn" role="alert">{error}</p>}
      <button className="ad-wide ad-go" disabled={busy || !ready}>{busy ? '直しています' : 'サイトとカレンダーを直す'}</button>
      <button type="button" className="ad-wide ad-quiet" disabled={busy} onClick={cancel}>やめておく</button>
    </form>
  </Dialog>
}
