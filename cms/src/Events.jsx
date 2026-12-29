import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { prepare } from './calendar'
import { cleanBlocks, EVENT_MAX, eventDraftOf, eventId, eventStart, parseBody, safeUrl, secondsOf, siteBlocks, siteItem } from './content'
import { savedOf, seenOf } from './description'
import Dialog from './Dialog'
import { EditBar, PersonPicker, Preview, useSmall } from './parts'
import useDoc from './useDoc'

const BlockEditor = lazy(() => import('./BlockEditor'))
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
// 管理画面では使わないところを隠す。ほかは、サイトの「開館日・イベント」そのまま
const STYLE = `<style>.header,.phero,.next,#news,.gap-end,.footer{display:none!important}.days{margin-top:0}#events{padding-bottom:80px}
.ad-badge{display:inline-block;margin:6px 0 0;padding:1px 9px;border-radius:4px;background:#fbeebd;color:#1c1c1a;font-size:13px;font-weight:700;line-height:1.7}.ad-badge.is-done{background:#e6eed3}
.ev-month li{scroll-margin:80px}.ad-flash{outline:3px solid #587221;outline-offset:8px;border-radius:4px}</style>`
export const itemFor = (items, e, sameName) => items.find((i) => i.names.includes(sameName(e.name))) || items.find((i) => e.base && i.base === e.base)

// サイトの「開館日・イベント」のページを、いま公開中の内容で、そのまま出す。押したイベントを直す
export function EventHome({ items, live, onOpen, say }) {
  const frame = useRef(null)
  const scroll = useRef(0)
  const latest = useRef(null)
  latest.current = { items, onOpen, say }
  const [page, setPage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    fetch('../calendar.html', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : Promise.reject())).then(setPage).catch(() => setError('「開館日・イベント」のページを読めませんでした。通信を確認して、開き直してください。'))
  }, [])
  const data = JSON.stringify({ events: live.map(siteItem) }).replace(/</g, '\\u003c')
  const html = useMemo(() => page && page
    .replace('<head>', `<head><base href="${new URL('../', window.location.href).href.replace(/"/g, '%22')}">`)
    .replace(/<script src="js\/live\.js"[^>]*><\/script>/, '') // 内容は、下で直接わたす
    .replace(/<script src="js\/cms-data\.js"[^>]*><\/script>/, () => `<script>window.TEWATASHI_CMS=${data}</script>`)
    .replace('</head>', () => `${STYLE}</head>`), [page, data])

  const decorate = () => {
    const win = frame.current?.contentWindow, site = win?.TEWATASHI_PAGE
    if (!site) return
    win.document.querySelectorAll('.ad-badge').forEach((b) => b.remove())
    win.document.querySelectorAll('#event-list .ev-open').forEach((button) => {
      const e = site.eventOf(Number(button.dataset.day), Number(button.dataset.n))
      const item = itemFor(latest.current.items, e, site.sameName)
      const [label, done] = item?.changed ? ['直しが未公開'] : item && !item.live ? ['下書きあり'] : !e.post.written ? ['紹介がまだ'] : item && (e.post.own || !e.first) ? ['ここで書いた紹介', true] : []
      if (!label) return
      const badge = win.document.createElement('i')
      badge.className = `ad-badge${done ? ' is-done' : ''}`; badge.style.fontStyle = 'normal'; badge.textContent = label
      button.append(badge)
    })
  }
  useEffect(decorate, [items])
  const ready = () => {
    const win = frame.current.contentWindow, doc = win.document
    decorate()
    win.TEWATASHI_CALENDAR_LIVE?.then((changed) => changed && decorate())
    win.scrollTo(0, scroll.current)
    win.addEventListener('scroll', () => { scroll.current = win.scrollY }, { passive: true })
    doc.addEventListener('click', (click) => {
      if (click.target.closest('#week-prev, #week-next')) return // 本棚は、サイトと同じように動かせる
      click.preventDefault(); click.stopPropagation()
      const button = click.target.closest('[data-day]')
      if (!button) return
      const site = win.TEWATASHI_PAGE, x = Number(button.dataset.day), count = site.countOf(x)
      if (button.dataset.n || count === 1) return latest.current.onOpen(site.eventOf(x, Number(button.dataset.n || 0)), site.sameName)
      if (!count) return latest.current.say('この日のイベントはありません。イベントは、Googleカレンダーに予定を入れると出ます')
      const row = doc.querySelector(`#event-list [data-day="${x}"]`).closest('li')
      row.scrollIntoView({ block: 'center' }); row.classList.add('ad-flash'); win.setTimeout(() => row.classList.remove('ad-flash'), 2500)
      return latest.current.say(`この日は、イベントが${count}つあります。直すほうを押してください`)
    }, true)
  }
  if (error) return <main className="wrap ad-news"><p className="ad-warn" role="alert">{error}</p></main>
  return <main className="ad-frame">{html ? <iframe ref={frame} title="開館日・イベント" srcDoc={html} onLoad={ready} /> : <p role="status">ページを開いています。</p>}</main>
}

// イベントはカレンダーからもう出ているので、「公開」ではなく「更新」
const WORDS = { go: '更新する', ask: 'サイトの紹介を更新しますか？', stop: 'カレンダーの内容に戻す', stopNote: 'サイトの紹介が、ここで書く前の内容に戻ります。', drop: 'この下書きを消す' }
// 「公開：する」の予定は、カレンダーの説明も同じ内容に書きかえる
const BOTH = { ...WORDS, ask: 'サイトとGoogleカレンダーを更新しますか？', askNote: 'Googleの確認画面が出たら、いまログインしているアカウントを選んで、許可してください。', done: '更新しました。サイトとGoogleカレンダーが、同じ内容になりました', stopNote: 'ここで選んだ絵・色・写真が、サイトから消えます。文章は、カレンダーの内容のままです。' }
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
  const editor = (name, props) => <div hidden={Boolean(preview)} className={`ad-field-${name}`} onFocus={() => setActive(name)} onPointerDown={() => setActive(name)}><Suspense fallback={<p role="status">本文の欄を開いています。</p>}>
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
  const zone = (name, title, note) => (preview ? { className: '' } : { className: `ad-zone is-${name}`, 'data-title': title, 'data-note': note })
  const extra = !doc.original && others.length ? [['ほかの会の紹介を使う', () => setChoosing(true)]] : []
  const many = event.others.length > 0
  const differ = both ? event.others.filter((o) => o.managed && o.calendar.note && o.calendar.note !== event.calendar.note).map((o) => o.date) : []
  return <>
    <div className="ad-stage"><div className={`sheet tone-${tone}`}>
      <div className="post-cover"><img className="person" src={`../assets/images/person-${person}.webp`} alt="" />{!preview && <button type="button" className="ad-pick" disabled={busy} onClick={() => setPicking(true)}>絵と色を変える</button>}</div>
      <article className="post">
        <section {...zone('fixed', 'カレンダーから自動', 'ここでは直せません')}>
          <p className="post-date">{event.date}　<span className="nb">{event.time}</span></p>
          <h2>{event.heading}</h2>
          <div dangerouslySetInnerHTML={{ __html: event.hall }} />
          {!preview && <a className="ad-calendar" href="https://calendar.google.com/" target="_blank" rel="noopener">日にち・時間・名前は、Googleカレンダーで直す</a>}
        </section>
        {!preview && event.managed && <p className="ad-warn">ここで直すと、Googleカレンダーの説明も同じ文章に変わります。絵・色・太字・写真は、サイトにだけ出ます。</p>}
        {preview ? <Preview blocks={preview.day} /> : <section {...zone('day', `${event.date.split('（')[0]}だけ`, 'ほかの日には出ません')}>
          <div className="ad-status"><b>空き</b><div className="ad-seg" role="group" aria-label="この日の空き">{statuses.map((s) => <button key={s} type="button" disabled={busy} aria-pressed={(day.status || '') === s} onClick={() => setDay({ status: s })}>{s || '出さない'}</button>)}</div></div>
          {editor('day', { placeholder: 'この日だけのお知らせを書く（今月のテーマ、持ち物、写真など）', initialContent: day.blocks, onChange: (blocks) => setDay({ blocks: structuredClone(blocks) }) })}
        </section>}
        <section {...zone('all', 'この会の紹介', many ? '毎回おなじ。ほかの日にも出ます' : '次に開くときも、同じ紹介が出ます')}>
          {preview && <Preview blocks={preview.all} />}
          {editor('all', { initialContent: doc.initial, onChange: (v) => { doc.blocks.current = v; doc.touch() } })}
          <div className="post-foot">
            {form.buttons.map((b, index) => <button key={index} type="button" className="btn" disabled={busy || Boolean(preview)} onClick={() => setButton({ index, ...b })}>{b.label || '（文字なし）'}</button>)}
            {!preview && form.buttons.length < EVENT_MAX.buttons && <button type="button" className="ad-add" disabled={busy} onClick={() => setButton({ index: form.buttons.length, label: '', url: '' })}>＋ ボタンを足す</button>}
          </div>
        </section>
        {many && <><h3>ほかの日</h3><ul className="post-days">{event.others.map((o) => <li key={o.date + o.time}><b>{o.date}</b>　{o.time}</li>)}</ul></>}
      </article>
    </div></div>
    {!small && <aside className="ad-side-right"><section><h2>{active === 'day' ? 'この日だけのお知らせに足す' : 'この会の紹介に足す'}</h2><div ref={setHost} /></section></aside>}
    <EditBar doc={doc} item={item} words={{ ...(both ? BOTH : WORDS), badge: item?.live ? 'ここで書いた紹介' : event.post.written ? '自動で表示中' : '紹介がまだ' }} say={say} extra={extra} small={small} preview={Boolean(preview)} onPreview={() => setPreview(preview ? null : { all: siteBlocks(cleanBlocks(doc.blocks.current)), day: siteBlocks(cleanBlocks(day.blocks)) })} onBack={onBack} onDone={onDone}
      publishNote={(many ? `本文・絵・ボタンは、この会のほかの日（${event.others.length}日）にも出ます。` : '') + (differ.length ? `${differ.join('、')}は、いまカレンダーに別の紹介が入っていますが、同じ文章に変わります。` : '')} />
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
