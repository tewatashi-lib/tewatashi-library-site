import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { importNews, messageOf } from './cms'
import { cleanBlocks, draftOf, leadOf, MAX, newsId, parseBody, personOf, siteBlocks, ZOOM_MAX, zoomOf } from './content'
import { Badge, EditBar, Inline, PersonPicker, Preview, STATUS, statusOf, useSmall, Zone } from './parts'
import { addPhoto, usePhoto } from './photos'
import Dialog from './Dialog'
import Share, { copy, SharedLinks } from './Share'
import useDoc from './useDoc'

const BlockEditor = lazy(() => import('./BlockEditor'))
const { day, tate, when } = window.TEWATASHI_POST // サイトと同じ js/post.js
const NEWS_MAX = 4 // js/home.js の NEWS_MAX と同じ
const jst = (ms) => new Date(ms + 9 * 3600e3).toISOString() // 日本時間
const today = () => jst(Date.now()).slice(0, 10)

// 表紙の写真。大きくしたときも、選んだ場所が真ん中に来る（js/post.js と同じ）
const framed = (d) => { const zoom = zoomOf(d.coverZoom), at = `${d.coverX}% ${d.coverY}%`; return { objectPosition: at, ...(zoom > 100 && { transform: `scale(${zoom / 100})`, transformOrigin: at }) } }
const Person = ({ of }) => <img className="person" src={`../assets/images/person-${of.person}.webp`} alt="" />
function Thumb({ item }) {
  const drawn = personOf(item.cover)
  const url = usePhoto(drawn ? '' : item.cover)
  if (drawn) return <span className={`ad-thumb is-person tone-${drawn.tone}`}><Person of={drawn} /></span>
  return <span className="ad-thumb">{url && <img src={url} alt="" style={framed(item)} />}</span>
}
const Row = ({ item, status, onOpen }) => <li><button type="button" className="ad-row" onClick={onOpen}>
  <Thumb item={item} />
  <strong>{item.title}{(item.mode === 'link' || !item.mode) && <small>ほかのサイトの記事 ↗</small>}</strong>
  <span className="ad-date">{status === 'booked' ? `${jst(item.showAt).slice(0, 16).replaceAll('-', '.').replace('T', ' ')} 公開予定` : day(item.date)}{item.changed && <small>直しが未公開</small>}</span>
  <Badge status={status} />
</button></li>

export function NewsHome({ items, onOpen, say }) {
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const now = window.TEWATASHI.news
  const start = async () => { setBusy(true); try { await importNews(now) } catch (e) { say(messageOf(e)); setBusy(false) } }
  const first = !items.length
  const count = (s) => items.filter((i) => statusOf(i) === s).length
  const shown = items.filter((i) => i.title.includes(search.trim()) && (!filter || statusOf(i) === filter))
  return <main className="ad-work">
    <div className="ad-head"><div><h1>てわたし便り</h1><p>{first ? `いまサイトに出ている記事 ${now.length}件` : `公開中 ${count('live')}件・予約 ${count('booked')}件・下書き ${count('draft')}件`}</p></div>
      {!first && <button type="button" className="ad-go" onClick={() => onOpen(null)}>＋ 記事を書く</button>}</div>
    {first ? <section className="ad-first"><p>いまサイトに出ている{now.length}つの記事を、ここで直せるようにします。サイトの見た目は変わりません。</p>
      <button type="button" className="ad-go" disabled={busy} onClick={start}>{busy ? '準備しています' : 'はじめる'}</button></section>
      : <div className="ad-filter"><input type="search" aria-label="タイトルで検索" placeholder="タイトルで検索" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="ad-seg" role="group" aria-label="状態">{[['', 'すべて'], ...Object.entries(STATUS)].map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>}
    <ul className="ad-list">
      <li className="ad-row is-head" aria-hidden="true"><span>写真</span><span>タイトル</span><span>日付</span><span>状態</span></li>
      {first ? now.map((n) => <li key={n.url} className="ad-row is-still"><span className="ad-thumb" /><strong>{n.title}<small>ほかのサイトの記事 ↗</small></strong><span className="ad-date">{day(n.date)}</span><Badge status="live" /></li>)
        : shown.map((n) => <Row key={n.id} item={n} status={statusOf(n)} onOpen={() => onOpen(n)} />)}
    </ul>
    {!first && !shown.length && <p className="ad-hint">あてはまる記事はありません。</p>}
    <SharedLinks kind="news" say={say} />
  </main>
}

// 表紙。写真か、イラスト。「位置を直す」のあいだは、写真を動かして、見える場所を選ぶ
function Cover({ form, update, busy }) {
  const drawn = personOf(form.cover)
  const url = usePhoto(drawn ? '' : form.cover)
  const [tone, setTone] = useState(drawn?.tone || 'yellow')
  const [picking, setPicking] = useState(false)
  const pick = (next) => {
    const person = next.person || drawn?.person
    if (next.tone) setTone(next.tone)
    if (person) update({ cover: `person:${person}:${next.tone || tone}`, coverX: 50, coverY: 50, coverZoom: 100 })
  }
  const [moving, setMoving] = useState(false)
  const [menu, setMenu] = useState(false)
  const [wait, setWait] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef(null), image = useRef(null), from = useRef(null)
  const choose = async (e) => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file) return
    setWait(true); setError('')
    try { update({ cover: (await addPhoto(file)).image, coverX: 50, coverY: 50, coverZoom: 100 }) } catch (err) { setError(messageOf(err)) } finally { setWait(false) }
  }
  const clamp = (n) => Math.round(Math.min(100, Math.max(0, n)))
  const drag = (e) => {
    const s = from.current, el = image.current
    if (!s) return
    const scale = Math.max(el.clientWidth / el.naturalWidth, el.clientHeight / el.naturalHeight) * (zoomOf(form.coverZoom) / 100)
    const move = (start, px, over) => (over > 1 ? clamp(start - (px / over) * 100) : start)
    update({ coverX: move(s.x, e.clientX - s.cx, el.naturalWidth * scale - el.clientWidth), coverY: move(s.y, e.clientY - s.cy, el.naturalHeight * scale - el.clientHeight) })
  }
  const key = (e) => {
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key]
    if (step) { e.preventDefault(); update({ coverX: clamp(form.coverX + step[0]), coverY: clamp(form.coverY + step[1]) }) }
  }
  const change = <button type="button" disabled={busy || wait} onClick={() => setMenu(true)}>{wait ? '写真を入れています' : '表紙を変える'}</button>
  const choices = [
    [drawn ? '写真にする' : 'ほかの写真にする', () => picker.current.click()],
    [drawn ? 'イラストと色を変える' : 'イラストにする', () => setPicking(true)],
    !drawn && url && ['写真の位置と大きさを直す', () => setMoving(true)],
    ['表紙を外す', () => update({ cover: '' })],
  ].filter(Boolean)
  return <div className={`ad-cover-photo${moving ? ' is-moving' : ''}`}>
    <input ref={picker} type="file" accept="image/*" hidden aria-label="カバー写真を選ぶ" onChange={choose} />
    {menu && <Dialog title="表紙を変える" onCancel={() => setMenu(false)}>{choices.map(([label, act]) => <button key={label} type="button" className="ad-wide" onClick={() => { setMenu(false); act() }}>{label}</button>)}<button type="button" className="ad-wide ad-quiet" onClick={() => setMenu(false)}>やめる</button></Dialog>}
    {picking && <PersonPicker title="イラストと色" person={drawn?.person} tone={drawn?.tone || tone} onPick={pick} onClose={() => setPicking(false)} />}
    {drawn ? <>
      <div className={`art-cover is-person tone-${drawn.tone}`}><Person of={drawn} /></div>
      <div className="ad-over">{change}</div>
    </> : form.cover ? <>
      {url ? <div className="art-cover is-zoom"><img ref={image} src={url} alt="" draggable={false} style={framed(form)}
        {...(moving && { tabIndex: 0, 'aria-label': '写真の位置。矢印キーでも動かせます', onKeyDown: key, onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { cx: e.clientX, cy: e.clientY, x: form.coverX, y: form.coverY } }, onPointerMove: drag, onPointerUp: () => { from.current = null }, onPointerCancel: () => { from.current = null } })} /></div> : <span className="art-cover ad-photo-wait" />}
      <div className={`ad-over${moving ? ' is-moving' : ''}`}>{moving ? <><span>写真を動かして、見える場所を選んでください</span><label>大きさ<input type="range" min="100" max={ZOOM_MAX} step="5" value={zoomOf(form.coverZoom)} onChange={(e) => update({ coverZoom: Number(e.target.value) })} /></label><button type="button" onClick={() => setMoving(false)}>決める</button></> : change}</div>
    </> : <div className="ad-cover-add"><button type="button" disabled={busy || wait} onClick={() => picker.current.click()}>{wait ? '写真を入れています' : '＋ 写真を入れる'}</button><button type="button" disabled={busy} onClick={() => setPicking(true)}>＋ イラストを選ぶ</button></div>}
    {error && <p className="ad-warn" role="alert">{error}</p>}
  </div>
}

const WORDS = { stop: '公開をやめる', stopNote: 'サイトから、すぐに消えます。', drop: 'この下書きを消す' }
const EMPTY = { title: '', text: '', mode: 'article', url: '', cover: '', coverX: 50, coverY: 50, coverZoom: 100 }
const timeOf = (form) => (form.at ? Date.parse(`${form.at}:00+09:00`) : 0)

export function NewsEditor({ item, live, onBack, onDone, onDirty, say }) {
  const [start] = useState(() => ({
    form: { ...EMPTY, date: today(), ...(item && Object.fromEntries(['date', ...Object.keys(EMPTY)].map((k) => [k, item[k] ?? EMPTY[k]]))), at: statusOf(item) === 'booked' ? jst(item.showAt).slice(0, 16) : '' },
    blocks: item ? parseBody(item.bodyJson) : [],
  }))
  const doc = useDoc({ name: `news:${item?.id || 'new'}`, item, start, toData: draftOf, id: (form) => newsId(form.date), showAt: timeOf, onDirty })
  const small = useSmall()
  const [host, setHost] = useState(null)
  const [settings, setSettings] = useState(false)
  const [preview, setPreview] = useState(null)
  const { form, update, busy } = doc
  const own = form.mode === 'article'
  const newer = live.filter((n) => n.id !== doc.original?.id && n.date > form.date).length
  // 公開中のページ。記事のページ（news/番号.html）は、公開して1時間ほどでできる。それまでは news.html の中に出る
  const shown = statusOf(item) === 'live' && live.find((n) => n.id === item.id)
  const [made, setMade] = useState(false)
  useEffect(() => { if (shown && !shown.url) fetch(`../news/${shown.id}.html`, { method: 'HEAD', cache: 'no-cache' }).then((r) => setMade(r.ok), () => {}) }, [shown?.id])
  const address = shown && (shown.url || new URL(made ? `../news/${shown.id}.html` : `../news.html?post=${shown.id}`, window.location.href).href)
  const extra = shown ? [
    ['公開中のページを開く ↗', () => window.open(address, '_blank', 'noopener')],
    ['公開中のページのリンクをコピー', () => copy(address, (text) => say(made || shown.url ? text : `${text}。LINEなどで題と写真が出るのは、公開して1時間ほどたってからです`))],
  ] : []
  const panel = <fieldset disabled={busy} className="ad-set">
    <h2>記事の設定</h2>
    <div className="ad-field" role="group" aria-label="公開のタイミング">公開のタイミング
      <div className="ad-seg">{[[false, 'すぐに公開'], [true, '日時を決める']].map(([at, label]) => <button key={label} type="button" aria-pressed={Boolean(form.at) === at} onClick={() => update({ at: at ? form.at || `${jst(Date.now() + 864e5).slice(0, 10)}T09:00` : '' })}>{label}</button>)}</div>
      {form.at && <input type="datetime-local" aria-label="公開する日時" value={form.at} onChange={(e) => e.target.value && update({ at: e.target.value })} />}</div>
    <label className="ad-field">目次に出すひとこと<input value={form.text} maxLength={MAX.text} placeholder="25文字くらいまで" onChange={(e) => update({ text: e.target.value })} /></label>
    <div className="ad-field" role="group" aria-label="記事の中身">記事の中身
      <div className="ad-seg">{[['article', 'ここに書く'], ['link', 'ほかのサイト']].map(([mode, label]) => <button key={mode} type="button" aria-pressed={form.mode === mode} onClick={() => update({ mode })}>{label}</button>)}</div></div>
    <div className="ad-field">トップの目次での見え方</div>
    <div className="ad-toc" aria-label="トップの目次での見え方"><span className="toc-text"><span className="toc-title" dangerouslySetInnerHTML={{ __html: tate(form.title || 'タイトル') }} /><span className="toc-sub" dangerouslySetInnerHTML={{ __html: tate(form.text) }} /></span><span className="toc-date">{when(form.date)}</span></div>
    {newer >= NEWS_MAX && <p className="ad-hint">トップの目次は新しい{NEWS_MAX}つまでなので、この記事は一覧だけに出ます。</p>}
    {own && <LinkLook form={form} blocks={doc.blocks.current} />}
    {own && <Share doc={doc} say={say} />}
  </fieldset>
  return <div className="ad-article">
    <div className="ad-page">
      <main className="art">
        <p className="art-back">てわたし便り</p>
        <Zone name="fixed" title="タイトルと日付" note="トップの目次と、記事の一覧にも出ます" off={Boolean(preview)}>
        {preview ? <h1>{form.title}</h1> : <Inline as="h1" label="タイトルを書く" value={form.title} onChange={(title) => update({ title: title.slice(0, MAX.title) })} />}
        <p className="art-date">{preview ? day(form.date) : <label className="ad-day">{day(form.date)}<input type="date" aria-label="日付" disabled={busy} min="2018-01-01" max="2099-12-31" value={`${form.date}-01`.slice(0, 10)} onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* 古いブラウザは、そのまま選ぶ */ } }} onChange={(e) => /^20\d\d-/.test(e.target.value) && update({ date: e.target.value })} /></label>}</p>
        </Zone>
        {preview ? form.cover && <CoverStill form={form} /> : <Zone name="day" title="表紙" note="一覧にも出ます。なくても大丈夫です"><Cover form={form} update={update} busy={busy} /></Zone>}
        {own ? <div className="post"><Zone name="all" title="本文" note="記事を開いた人が、読むところです" off={Boolean(preview)}>
          {preview && <Preview blocks={preview} />}
          <div hidden={Boolean(preview)} className="ad-write"><Suspense fallback={<p role="status">本文の欄を開いています。</p>}><BlockEditor key={doc.version} buttons initialContent={doc.initial} editable={!busy} host={host} small={small} hidden={Boolean(preview)} onChange={(v) => { doc.blocks.current = v; doc.touch() }} /></Suspense></div>
        </Zone></div> : <div className="ad-linked"><Zone name="all" title="リンク先" note="目次や一覧で押すと、そのまま開きます" off={Boolean(preview)}><label className="ad-field">押すと開くページのアドレス<input type="url" inputMode="url" placeholder="https://" maxLength={MAX.url} disabled={busy} value={form.url} onChange={(e) => update({ url: e.target.value })} /></label></Zone></div>}
      </main>
    </div>
    {!small && <aside className="ad-side-right">{own && <section><h2>本文に足す</h2><div ref={setHost} /></section>}{panel}</aside>}
    {settings && <Dialog title="設定" onCancel={() => setSettings(false)}>{panel}<button type="button" className="ad-wide ad-go" onClick={() => setSettings(false)}>決める</button></Dialog>}
    <EditBar doc={doc} item={item} words={WORDS} say={say} extra={extra} small={small} booking={timeOf(form)} preview={Boolean(preview)} onPreview={() => setPreview(preview ? null : siteBlocks(cleanBlocks(doc.blocks.current)))} onSettings={() => setSettings(true)} share={own && <Share doc={doc} say={say} />} onBack={onBack} onDone={onDone} />
  </div>
}
// LINEなどでリンクを送ったときの見え方。tools/update_cms.py の article_page、画像は tools/share_image.py と同じ中身
function LinkLook({ form, blocks }) {
  const drawn = personOf(form.cover)
  const url = usePhoto(drawn ? '' : form.cover)
  let lead = ''
  try { lead = leadOf(siteBlocks(cleanBlocks(blocks)), 110) } catch { /* 直している途中の表など */ }
  return <><div className="ad-field">LINEなどで送ったときの見え方</div>
    <div className="ad-look" role="group" aria-label="LINEなどで送ったときの見え方">{drawn || url ? <div className="ad-look-pic"><div className={drawn ? `is-person tone-${drawn.tone}` : ''}>{drawn ? <Person of={drawn} /> : <img src={url} alt="" style={framed(form)} />}</div><img src="../assets/images/logo-wide.png" alt="" /></div> : <img src="../assets/images/ogp.jpg" alt="" />}<b>{form.title || 'タイトル'}｜北習志野てわたし図書館</b><span>{lead || form.text || form.title}</span><small>{window.location.hostname}</small></div>
    <p className="ad-hint">表紙に、図書館のロゴが付きます。表紙がないときは、図書館の絵です。</p></>
}
function CoverStill({ form }) {
  const drawn = personOf(form.cover)
  const url = usePhoto(drawn ? '' : form.cover)
  if (drawn) return <div className={`art-cover is-person tone-${drawn.tone}`}><Person of={drawn} /></div>
  return <div className="art-cover is-zoom"><img src={url || undefined} alt="" style={framed(form)} /></div>
}
