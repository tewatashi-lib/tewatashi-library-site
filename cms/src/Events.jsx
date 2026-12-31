import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { prepare } from './calendar'
import { cleanBlocks, EVENT_MAX, eventDraftOf, eventId, eventStart, parseBody, safeUrl, secondsOf, siteBlocks, siteItem } from './content'
import { savedOf, seenOf } from './description'
import Dialog from './Dialog'
import { Badge, EditBar, PersonPicker, Preview, useSmall, Zone } from './parts'
import useDoc from './useDoc'

const BlockEditor = lazy(() => import('./BlockEditor'))
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
export const itemFor = (items, e, sameName) => items.find((i) => i.names.includes(sameName(e.name))) || items.find((i) => e.base && i.base === e.base)

// 紹介の状態。下書きや未公開の直しがあれば、それを先に知らせる
const stateOf = (e, item) => (item?.changed ? 'changed' : item && !item.live ? 'draft' : e.post.written ? 'done' : 'todo')
const STATES = { changed: ['直しが未公開', 'draft'], draft: ['下書きあり', 'draft'], done: ['紹介あり', 'live'], todo: ['紹介がまだ', 'todo'] }
const FILTERS = [['', 'すべて'], ['todo', '紹介がまだ'], ['draft', '下書き']]

// これからのイベントの一覧。サイトの「開館日・イベント」のページを裏で開き、いま出ている内容をそのまま聞く
export function EventHome({ items, live, hidden, onOpen, onCount, refresh, updating }) {
  const frame = useRef(null)
  const [page, setPage] = useState('')
  const [error, setError] = useState('')
  const [events, setEvents] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  useEffect(() => {
    fetch('../calendar.html', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : Promise.reject())).then(setPage).catch(() => setError('「開館日・イベント」のページを読めませんでした。通信を確認して、開き直してください。'))
  }, [])
  const data = JSON.stringify({ events: live.map(siteItem) }).replace(/</g, '\\u003c')
  const html = useMemo(() => page && page
    .replace('<head>', `<head><base href="${new URL('../', window.location.href).href.replace(/"/g, '%22')}">`)
    .replace(/<script src="js\/live\.js"[^>]*><\/script>/, '') // 内容は、下で直接わたす
    .replace(/<script src="js\/cms-data\.js"[^>]*><\/script>/, () => `<script>window.TEWATASHI_CMS=${data}</script>`), [page, data])
  const read = () => {
    const win = frame.current?.contentWindow, site = win?.TEWATASHI_PAGE
    if (!site) return setError('予定を読めませんでした。開き直してください。')
    return setEvents([...win.document.querySelectorAll('#event-list .ev-open')].map((b) => ({ ...site.eventOf(Number(b.dataset.day), Number(b.dataset.n)), sameName: site.sameName })))
  }
  const ready = () => { read(); frame.current.contentWindow.TEWATASHI_CALENDAR_LIVE?.then((changed) => changed && read()) }

  const rows = (events || []).map((e) => { const item = itemFor(items, e, e.sameName); return { e, item, state: stateOf(e, item) } })
  const todo = rows.filter((r) => r.state === 'todo').length
  useEffect(() => { onCount(todo) }, [todo])
  const shown = rows.filter((r) => r.e.heading.includes(search.trim()) && (!filter || (filter === 'draft' ? ['draft', 'changed'] : [filter]).includes(r.state)))
  const month = (e) => `${Number(e.day.slice(0, 4))}年${Number(e.day.slice(5, 7))}月`
  return <>
    {html && <iframe ref={frame} className="ad-source" title="予定の読みこみ" aria-hidden="true" tabIndex={-1} srcDoc={html} onLoad={ready} />}
    <main className="ad-work" hidden={hidden}>
      <div className="ad-head"><div><h1>イベント</h1>{events && <p><span className="nb">これから {rows.length}件</span>・<span className="nb">紹介がまだ {todo}件</span></p>}</div>
        {refresh && <button type="button" disabled={updating} onClick={refresh}>{updating ? '読みこみ中…' : 'カレンダーを読みこむ'}</button>}</div>
      <div className="ad-filter"><input type="search" aria-label="会の名前で検索" placeholder="会の名前で検索" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="ad-seg" role="group" aria-label="紹介の状態">{FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>
      <p className="ad-hint is-lead">日にち・時間・会の名前は、<a href="https://calendar.google.com/" target="_blank" rel="noopener">Googleカレンダー</a>で直します。</p>
      {error && <p className="ad-warn" role="alert">{error}</p>}
      {!events && !error && <p role="status">予定を読んでいます。</p>}
      {shown.length > 0 && <ul className="ad-list is-events">
        <li className="ad-row is-head" aria-hidden="true"><span>日にち</span><span>会の名前</span><span>空き</span><span>紹介</span></li>
        {shown.map(({ e, item, state }, i) => <Fragment key={`${e.day}-${e.n}`}>
          {(!i || month(shown[i - 1].e) !== month(e)) && <li className="ad-month">{month(e)}</li>}
          <li><button type="button" className="ad-row" onClick={() => onOpen(e, e.sameName, item)}>
            <span className="ad-when">{Number(e.day.slice(5, 7))}/{Number(e.day.slice(8))}<small>{e.date.match(/（(.)）/)?.[1]}</small></span>
            <strong>{e.heading}<small>{e.time}</small></strong>
            <span className="ad-seats">{e.dates[e.day]?.status && <i className="ad-badge is-seats">{e.dates[e.day].status}</i>}</span>
            <Badge status={STATES[state][1]} label={STATES[state][0]} />
          </button></li>
        </Fragment>)}
      </ul>}
      {events && !shown.length && <p className="ad-hint">{rows.length ? 'あてはまるイベントはありません。' : 'これからのイベントはありません。Googleカレンダーに予定を入れると出ます。'}</p>}
    </main>
  </>
}

// イベントはカレンダーからもう出ているので、「公開」ではなく「更新」
const WORDS = { go: '更新する', ask: 'サイトの紹介を更新しますか？', stop: 'カレンダーの内容に戻す', stopNote: 'サイトの紹介が、ここで書く前の内容に戻ります。', drop: 'この下書きを消す' }
// 「公開：する」の予定は、カレンダーの説明も同じ内容に書きかえる
const BOTH = { ...WORDS, ask: 'サイトとGoogleカレンダーを更新しますか？', askNote: 'Googleの確認画面が出たら、いまログインしているアカウントを選んで、許可してください。', done: '更新しました。サイトとGoogleカレンダーが、同じ内容になりました', stopNote: 'ここで選んだ絵・色・写真が、サイトから消えます。文章は、カレンダーの内容のままです。' }
const ONLY = '絵・色・太字・写真は、サイトにだけ出ます。'
export function EventEditor({ event, sameName, item, published, adopt, others, onAdopt, onBack, onDone, onDirty, say }) {
  const both = event.managed
  const [start] = useState(() => {
    const first = startOf()
    // 開いたときに見ていた、カレンダーの内容。下書きから続けるときは、その下書きを書いたときのもの
    if (both) first.form.seen = { day: event.day, ...(!first.fresh && item?.changed !== false && first.form.days[event.day]?.seen || seenOf(event.calendar)) }
    return first
  })
  function startOf() {
    if (!item) return eventStart(event, sameName)
    const names = [...new Set([...item.names, sameName(event.name)])]
    // カレンダーのほうがあとに直されていたら、いまサイトに出ているその内容から始める
    if (event.first && secondsOf(item.updatedAt) <= event.edited) {
      const now = eventStart(event, sameName)
      return { ...now, fresh: true, form: { ...now.form, names, base: item.base, tone: item.tone, person: item.person, days: { ...JSON.parse(item.daysJson), ...now.form.days } } }
    }
    return { form: { title: item.title, names, base: item.base, tone: item.tone, person: item.person, buttons: JSON.parse(item.buttonsJson), days: JSON.parse(item.daysJson) }, blocks: parseBody(item.bodyJson) }
  }
  const key = item?.base || item?.names[0] || start.form.base || start.form.names[0]
  const doc = useDoc({ name: `event:${item?.id || key}`, item, start, touched: adopt, onDirty, toData: (form, blocks, publish) => eventDraftOf(form, blocks, today(), publish), id: () => eventId(key), before: both ? toCalendar : null })
  const [conflict, setConflict] = useState(null) // ここで見ていた内容と、カレンダーがちがう予定
  const force = useRef(false)
  // カレンダーに書く準備。ミューズなどが先に直していたら、上書きせずに見せる
  async function toCalendar(form, blocks) {
    const post = window.TEWATASHI_POST, live = published && siteItem(published)
    const theDay = form.days[event.day] || {}
    const next = { status: (theDay.status || '').trim(), today: post.oneLine(siteBlocks(cleanBlocks(theDay.blocks))), body: post.writeNote(siteBlocks(cleanBlocks(blocks)), form.buttons.map((b) => ({ label: b.label.trim(), url: safeUrl(b.url) }))) }
    const known = (day, seen) => [seen, ...(live ? [seenOf(savedOf(live, day))] : [])]
    const plan = await prepare({ ...event, known: known(event.day, form.seen), next }, event.others.filter((o) => o.managed).map((o) => ({ ...o, known: known(o.day, seenOf(o.calendar)) })))
    if (plan.conflicts.length && !force.current) { setConflict(plan.conflicts); return null }
    // ほかの日の「空き」とお知らせは、カレンダーのいまの内容に合わせる
    const days = { ...form.days }
    plan.live.forEach(({ day, status, today }) => {
      const mine = days[day]?.blocks || []
      days[day] = { status, blocks: post.oneLine(siteBlocks(cleanBlocks(mine))) === today ? mine : [...(today ? [{ type: 'notice', content: [{ type: 'text', text: today, styles: {} }] }] : []), ...mine.filter((b) => b.type === 'photo')] }
    })
    return { form: { ...form, days }, write: plan.write }
  }
  const overwrite = async () => { setConflict(null); force.current = true; const ok = await doc.save('publish'); force.current = false; if (ok) onDone(BOTH.done) }
  const { form, update, busy } = doc
  const [picking, setPicking] = useState(false)
  const [button, setButton] = useState(null) // { index, label, url }
  const [choosing, setChoosing] = useState(false)
  const day = form.days[event.day] || {}
  const days = useRef(form.days); days.current = form.days
  const setDay = (patch) => { days.current = { ...days.current, [event.day]: { ...days.current[event.day], ...patch } }; update({ days: days.current }) }
  const editor = (name, props) => <div hidden={Boolean(preview)} className={`ad-write ad-field-${name}`} onFocus={() => setActive(name)} onPointerDown={() => setActive(name)}><Suspense fallback={<p role="status">本文の欄を開いています。</p>}>
    <BlockEditor key={doc.version} editable={!busy} host={active === name ? host : null} small={small} hidden={Boolean(preview) || active !== name} {...props} /></Suspense></div>
  const statuses = [...new Set(['', '残りわずか', '満席', day.status || ''])]
  const tone = form.tone || event.tone, person = form.person || event.person
  const saveButton = (e) => {
    e.preventDefault()
    const next = [...form.buttons]
    next[button.index] = { label: button.label, url: button.url }
    update({ buttons: next }); setButton(null)
  }
  const small = useSmall()
  const [host, setHost] = useState(null)
  const [active, setActive] = useState('all') // 右の道具が、どちらの欄に足すか
  const [preview, setPreview] = useState(null)
  const dayName = `${event.date.split('（')[0]}だけ`
  const extra = [['サイトでこの会を開く ↗', () => window.open(`../calendar.html#event-${event.day}-${event.n + 1}`, '_blank', 'noopener')], ...(!doc.original && others.length ? [['ほかの会の紹介を使う', () => setChoosing(true)]] : [])]
  const many = event.others.length > 0
  const differ = both ? event.others.filter((o) => o.managed && o.calendar.note && o.calendar.note !== event.calendar.note).map((o) => o.date) : []
  return <>
    <div className="ad-stage"><div className={`sheet tone-${tone}`}>
      <div className="post-cover"><img className="person" src={`../assets/images/person-${person}.webp`} alt="" />{!preview && <button type="button" className="ad-pick" disabled={busy} onClick={() => setPicking(true)}>絵と色を変える</button>}</div>
      <article className="post">
        <Zone name="fixed" title="カレンダーから自動" note="ここでは直せません" off={Boolean(preview)}>
          <p className="post-date">{event.date}　<span className="nb">{event.time}</span></p>
          <h2>{event.heading}</h2>
          <div dangerouslySetInnerHTML={{ __html: event.hall }} />
          {!preview && <a className="ad-calendar" href="https://calendar.google.com/" target="_blank" rel="noopener">日にち・時間・名前は、Googleカレンダーで直す</a>}
        </Zone>
        {preview ? <Preview blocks={preview.day} /> : <Zone name="day" title={dayName} note="ほかの日には出ません">
          <div className="ad-status"><b>空き</b><div className="ad-seg" role="group" aria-label="この日の空き">{statuses.map((s) => <button key={s} type="button" disabled={busy} aria-pressed={(day.status || '') === s} onClick={() => setDay({ status: s })}>{s || '出さない'}</button>)}</div></div>
          {editor('day', { placeholder: 'この日だけのお知らせを書く（今月のテーマ、持ち物、写真など）', initialContent: day.blocks, onChange: (blocks) => setDay({ blocks: structuredClone(blocks) }) })}
        </Zone>}
        <Zone name="all" title="この会の紹介" note={many ? '毎回おなじ文です。ほかの日にも出ます' : '次に開くときも、同じ文が出ます'} off={Boolean(preview)}>
          {preview && <Preview blocks={preview.all} />}
          {editor('all', { initialContent: doc.initial, onChange: (v) => { doc.blocks.current = v; doc.touch() } })}
          <div className="post-foot">
            {form.buttons.map((b, index) => <button key={index} type="button" className="btn" disabled={busy || Boolean(preview)} onClick={() => setButton({ index, ...b })}>{b.label || '（文字なし）'}</button>)}
            {!preview && form.buttons.length < EVENT_MAX.buttons && <button type="button" className="ad-add" disabled={busy} onClick={() => setButton({ index: form.buttons.length, label: '', url: '' })}>＋ ボタンを足す</button>}
          </div>
        </Zone>
        {many && <><h3>ほかの日</h3><ul className="post-days">{event.others.map((o) => <li key={o.date + o.time}><b>{o.date}</b>　{o.time}</li>)}</ul></>}
      </article>
    </div></div>
    {!small && <aside className="ad-side-right"><section><h2>「{active === 'day' ? dayName : 'この会の紹介'}」に足す</h2><div ref={setHost} /></section>
      <section><h2>更新すると</h2><p className="ad-hint">サイトにすぐ出ます。{both && `Googleカレンダーの説明も、同じ文章に変わります。${ONLY}`}</p></section></aside>}
    <EditBar doc={doc} item={item} words={{ ...(both ? BOTH : WORDS), badge: STATES[stateOf(event, item)][0] }} say={say} extra={extra} small={small} preview={Boolean(preview)} onPreview={() => setPreview(preview ? null : { all: siteBlocks(cleanBlocks(doc.blocks.current)), day: siteBlocks(cleanBlocks(day.blocks)) })} onBack={onBack} onDone={onDone}
      publishNote={(both ? ONLY : '') + (many ? `本文・絵・ボタンは、この会のほかの日（${event.others.length}日）にも出ます。` : '') + (differ.length ? `${differ.join('、')}は、いまカレンダーに別の紹介が入っていますが、同じ文章に変わります。` : '')} />
    {conflict && <Dialog title="カレンダーが、先に直されています" onCancel={() => setConflict(null)}>
      <p>ここを開いたあとに、ミューズかカレンダーで直されたようです。まだ何も変えていません。</p>
      {conflict.map(({ day, date, now }) => <div key={day}><p><b>{date}の、いまのカレンダー</b></p><textarea className="ad-old" readOnly aria-label={`${date}のカレンダー`} value={[`空き：${now.status || 'あり'}`, now.today && `この日のお知らせ：${now.today}`, now.body && `\n${now.body}`].filter(Boolean).join('\n')} onFocus={(e) => e.target.select()} /></div>)}
      <button type="button" className="ad-wide" onClick={() => setConflict(null)}>もどって、書き直す</button>
      <button type="button" className="ad-wide ad-danger" onClick={overwrite}>ここで書いた内容に変える</button>
    </Dialog>}
    {picking && <PersonPicker title="絵と色" auto person={form.person} tone={form.tone} shown={tone} onPick={update} onClose={() => setPicking(false)} />}
    {button && <Dialog title="ボタン" onCancel={() => setButton(null)}><form onSubmit={saveButton}>
      <label className="ad-field">ボタンの文字<input value={button.label} maxLength={EVENT_MAX.label} required placeholder="申し込む" onChange={(e) => setButton({ ...button, label: e.target.value })} /></label>
      <label className="ad-field">押すと開くアドレス<input type="url" inputMode="url" required pattern="https://.+" title="https:// から始まるアドレス" placeholder="https://" value={button.url} onChange={(e) => setButton({ ...button, url: e.target.value })} /></label>
      <button className="ad-wide ad-go">決める</button>
      {form.buttons[button.index] && <button type="button" className="ad-wide ad-danger" onClick={() => { update({ buttons: form.buttons.filter((_, i) => i !== button.index) }); setButton(null) }}>このボタンを消す</button>}
      <button type="button" className="ad-wide ad-quiet" onClick={() => setButton(null)}>やめる</button>
    </form></Dialog>}
    {choosing && <Dialog title="どの会の紹介を使いますか？" onCancel={() => setChoosing(false)}>
      <p>カレンダーの名前を変えたときなど、同じ会の紹介をつなげます。</p>
      {others.map((o) => <button key={o.id} type="button" className="ad-wide" onClick={() => onAdopt(o)}>{o.title}</button>)}
      <button type="button" className="ad-wide ad-quiet" onClick={() => setChoosing(false)}>やめる</button>
    </Dialog>}
  </>
}
