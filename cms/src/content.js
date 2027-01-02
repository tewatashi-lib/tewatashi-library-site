// 記事の形と決まり。同じ決まりが firestore.rules と tools/update_cms.py にもある（test/ で、ずれがないか確かめている）
export const MAX = { title: 60, text: 80, url: 2000, body: 100000, blocks: 300 }
// 前からある記事は年と月だけ。これから書く記事は日にちまで
export const DATE = /^20\d\d-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/
const PHOTO_ID = /^[A-Za-z0-9]{20}$/
export const PHOTOS_MAX = 20
// 記事の表紙は、写真の番号か、イラスト（person:絵の名前:色）
const PERSON = /^person:([a-z0-9-]{1,40}):(red|blue|yellow)$/
export const personOf = (cover) => { const m = PERSON.exec(cover || ''); return m && { person: m[1], tone: m[2] } }
const coverOf = (d) => (d.cover ? personOf(d.cover) || { src: photoFile(d.cover), x: d.coverX, y: d.coverY, ...(zoomOf(d.coverZoom) > 100 && { zoom: zoomOf(d.coverZoom) }) } : null)
// 表紙の写真を大きくする割合（%）。100は、そのままの大きさ
export const ZOOM_MAX = 300
export const zoomOf = (n) => (Number.isFinite(n) ? Math.round(Math.min(ZOOM_MAX, Math.max(100, n))) : 100)
const URL_FORM = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?([/?#][^\s\\<>"]*)?$/

// https:// のアドレスだけを通す。日本語の入ったアドレスは、どのブラウザでも開ける形に直す
export function safeUrl(value) {
  try {
    const url = new URL(String(value).trim()).href
    return url.length <= MAX.url && URL_FORM.test(url) ? url : ''
  } catch { return '' }
}

// YouTubeの動画の番号。動画のアドレスでなければ空
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
export function youtubeId(value) {
  if (!safeUrl(value)) return ''
  const url = new URL(safeUrl(value)), host = url.hostname.replace(/^(www|m|music)\./, ''), path = url.pathname.split('/')
  const id = host === 'youtu.be' ? path[1] : ['youtube.com', 'youtube-nocookie.com'].includes(host) ? (path[1] === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(path[1]) ? path[2] : '') : ''
  return VIDEO_ID.test(id || '') ? id : ''
}

// ---- 本文。エディタから受け取ったものを、使える種類と項目だけにする
const textItem = (item) => ({ type: 'text', text: typeof item?.text === 'string' ? item.text : '', styles: item?.styles?.bold === true ? { bold: true } : {} })
function cleanInline(items) {
  if (typeof items === 'string') return items ? [{ type: 'text', text: items, styles: {} }] : []
  return (Array.isArray(items) ? items : []).flatMap((item) => {
    if (item?.type !== 'link') return item?.text ? [textItem(item)] : []
    const content = cleanInline(item.content).filter((i) => i.type === 'text')
    const href = safeUrl(item.href)
    return href && content.length ? [{ type: 'link', href, content }] : content
  })
}
const cellOf = (cell) => cleanInline(Array.isArray(cell) || typeof cell === 'string' ? cell : cell?.content)
const TYPES = ['paragraph', 'heading', 'bulletListItem', 'numberedListItem', 'table', 'notice', 'quote', 'photo', 'card', 'video', 'button', 'divider']
const size = (n) => (Number.isInteger(n) && n > 0 && n < 10000 ? n : 0)
const line = (s, limit) => (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().slice(0, limit).replace(/[\uD800-\uDBFF]$/, '').trim()

export function cleanBlocks(input) {
  const out = []
  const walk = (items) => (Array.isArray(items) ? items : []).forEach((item) => {
    if (TYPES.includes(item?.type)) {
      if (item.type === 'table') {
        const rows = (item.content?.rows || []).map((row) => ({ cells: (row.cells || []).map(cellOf) }))
        if (rows.some((row) => row.cells.length !== 2)) throw new Error('表は2列だけ使えます。左に項目、右に内容を書いてください。')
        out.push({ type: 'table', content: { type: 'tableContent', rows } })
      } else if (item.type === 'photo') {
        const { image, caption, w, h, no } = item.props || {}
        if (PHOTO_ID.test(image)) out.push({ type: 'photo', props: { image, caption: line(caption, 200), w: size(w), h: size(h), ...(size(no) && { no }) } })
      } else if (item.type === 'card') {
        const url = safeUrl(item.props?.url)
        if (url) out.push({ type: 'card', props: { url, title: line(item.props.title, 200), text: line(item.props.text, 200), image: safeUrl(item.props.image) } })
      } else if (item.type === 'video') {
        if (VIDEO_ID.test(item.props?.video)) out.push({ type: 'video', props: { video: item.props.video } })
      } else if (item.type === 'button') {
        const label = line(item.props?.label, EVENT.label), url = safeUrl(item.props?.url)
        if (label && url) out.push({ type: 'button', props: { label, url } })
      } else if (item.type === 'divider') {
        out.push({ type: 'divider' })
      } else {
        out.push({ type: item.type, ...(item.type === 'heading' ? { props: { level: item.props?.level === 2 ? 2 : 3 } } : {}), content: cleanInline(item.content) })
      }
    }
    walk(item?.children) // サイトに字下げはないので、同じ段に並べる
  })
  walk(input)
  if (out.length > MAX.blocks) throw new Error('本文が長すぎます。いくつかの記事に分けてください。')
  return out
}
export function parseBody(bodyJson) {
  return cleanBlocks(JSON.parse(bodyJson || '[]'))
}

// ---- サイトの形（js/post.js のブロック）に変える。tools/update_cms.py の site_blocks と同じ結果になる
const plain = (items) => items.map((i) => (i.type === 'link' ? plain(i.content) : i.text)).join('')
const bold = (text) => text.split('\n').map((line) => (line.trim() ? `**${line}**` : line)).join('\n')
function markup(items) {
  return items.map((item) => {
    if (item.type === 'link') {
      const label = plain(item.content).replace(/\[/g, '［').replace(/\]/g, '］').replace(/\n/g, ' ')
      if (!label.trim()) return ''
      const href = item.href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\*/g, '%2A')
      const link = `[${label.replace(/\*/g, '*\u2060')}](${href})`
      return item.content.every((i) => i.styles.bold) ? `**${link}**` : link
    }
    const text = item.text.replace(/\*/g, '*\u2060') // 書いた * を、太字の印とまちがえないようにする
    return item.styles.bold ? bold(text) : text
  }).join('').trim()
}
export const photoFile = (id) => `assets/news/${id}.jpg`
// 使っている写真の番号。公開するときに、この写真も読めるようにする
export const photosOf = (d) => [...new Set([...(PHOTO_ID.test(d.cover) ? [d.cover] : []), ...[...parseBody(d.bodyJson), ...Object.values(JSON.parse(d.daysJson || '{}')).flatMap((v) => cleanBlocks(v.blocks))].filter((b) => b.type === 'photo').map((b) => b.props.image)])]
const oneLine = (items) => plain(items).replace(/\n/g, ' ').trim()

const LISTS = { bulletListItem: 'list', numberedListItem: 'steps' }
export function siteBlocks(blocks) {
  const out = []
  let last = ''
  blocks.forEach((block) => {
    if (block.type === 'table') {
      const items = block.content.rows.map(({ cells }) => [oneLine(cells[0]), markup(cells[1])]).filter(([k, v]) => k || v)
      if (items.length) out.push({ type: 'facts', items })
    } else if (block.type === 'heading') {
      const text = oneLine(block.content)
      if (text) out.push({ type: 'h', text, ...(block.props.level === 2 && { big: true }) })
    } else if (block.type === 'photo') {
      const { image, caption, w, h, no } = block.props
      out.push({ type: 'image', src: photoFile(image), alt: caption, caption, ...(w && h ? { w, h } : {}), ...(no && { no }) })
    } else if (block.type === 'card') {
      out.push({ type: 'card', url: block.props.url, title: block.props.title || new URL(block.props.url).hostname, ...(block.props.text && { text: block.props.text }), ...(block.props.image && { image: block.props.image }) })
    } else if (block.type === 'video') {
      out.push({ type: 'video', id: block.props.video })
    } else if (block.type === 'button') {
      out.push({ type: 'button', label: block.props.label, url: block.props.url })
    } else if (block.type === 'divider') {
      out.push({ type: 'line' })
    } else {
      const text = markup(block.content)
      if (!text) { last = block.type; return }
      const list = LISTS[block.type]
      if (list && last === block.type && out.at(-1)?.type === list) out.at(-1).items.push(text)
      else if (list) out.push({ type: list, items: [text] })
      else out.push({ type: { notice: 'note', quote: 'quote' }[block.type] || 'text', text })
    }
    last = block.type
  })
  return out
}

// 一覧と、リンクを送ったときに出す、はじめの文章（tools/update_cms.py の lead_of と同じ）
const JOINER = /\u2060/g
export const leadOf = (blocks, limit = 80) => {
  const text = blocks.filter((b) => b.type === 'text' || b.type === 'note').map((b) => b.text).join(' ')
    .replace(/\[([^\]]+)\]\(https:\/\/[^)\s]+\)/g, '$1').replaceAll('**', '').replace(JOINER, '').replaceAll('\n', ' ')
  const letters = [...text]
  return letters.length <= limit ? text : `${letters.slice(0, limit).join('').trimEnd()}…`
}

// ---- 保存する形にする。publish のときは、サイトに出せる中身がそろっているかも確かめる
const percent = (n) => (Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n))) : 50)
export function draftOf(form, blocks, publish) {
  const title = form.title.trim(), text = form.text.trim()
  if (!title) throw new Error('タイトルを書いてください。')
  if (title.length > MAX.title) throw new Error(`タイトルは${MAX.title}文字までにしてください。`)
  if (text.length > MAX.text) throw new Error(`ひとことは${MAX.text}文字までにしてください。`)
  if (!DATE.test(form.date)) throw new Error('日付を選んでください。')
  const url = form.url.trim() ? safeUrl(form.url) : ''
  if (form.url.trim() && !url) throw new Error('記事のアドレスは、https:// から始まるものを入れてください。')
  const body = cleanBlocks(blocks)
  const bodyJson = JSON.stringify(body)
  if (bodyJson.length > MAX.body) throw new Error('本文が長すぎます。いくつかの記事に分けてください。')
  const mode = form.mode === 'article' ? 'article' : 'link'
  if (publish) {
    if (mode === 'link' && !url) throw new Error('記事のアドレスを入れてください。')
    if (mode === 'article' && !siteBlocks(body).length) throw new Error('本文を書いてください。')
  }
  const draft = { kind: 'news', date: form.date, title, text, mode, url, cover: PHOTO_ID.test(form.cover) || PERSON.test(form.cover) ? form.cover : '', coverX: percent(form.coverX), coverY: percent(form.coverY), ...(PHOTO_ID.test(form.cover) && zoomOf(form.coverZoom) > 100 && { coverZoom: zoomOf(form.coverZoom) }), bodyJson }
  if (photosOf(draft).length > PHOTOS_MAX) throw new Error(`写真は、1つの記事に${PHOTOS_MAX}枚までです。`)
  return draft
}
// 公開用の写し。選んでいるほう（外の記事か、自分で書いた本文か）だけを入れる
// days は、イベントで、サイトに出ている日の一覧。下書きの日のお知らせは、公開する写しに入れない
export function publishedOf(draft, days) {
  if (draft.kind === 'event') return days ? { ...draft, daysJson: JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(draft.daysJson)).filter(([day]) => days.includes(day)))) } : draft
  const { mode, url, bodyJson, ...rest } = draft
  return { ...rest, url: mode === 'link' ? url : '', bodyJson: mode === 'article' ? bodyJson : '' }
}

// ---- 公開前の確認用の写し（Firestoreの previews）。リンクを知っている人が読むので、見せるものだけを入れる
// イベントは、1つの日ごとに1件。place は、その日のカレンダーの内容 { key, day, time, title, auto }。auto は、絵と色を「おまかせ」にしたときのもの（色:絵）
export function previewOf(data, post, place) {
  if (data.kind === 'event') {
    const { key, day, time, title, auto } = place
    return { kind: 'event', post, key, day, time, title, auto, tone: data.tone, person: data.person, bodyJson: data.bodyJson, buttonsJson: data.buttonsJson, dayJson: JSON.stringify(cleanBlocks(JSON.parse(data.daysJson)[day]?.blocks)) }
  }
  const { kind, date, title, text, url, cover, coverX, coverY, coverZoom, bodyJson } = publishedOf(data)
  return { kind, post, date, title, text, url, cover, coverX, coverY, ...(coverZoom && { coverZoom }), bodyJson }
}
// イベントのリンクは、その日が終わる（日本時間の24時）と、自動で止まる
export const endOf = (day) => Date.parse(day) + 15 * 3600e3
export const previewPhotos = (p) => photosOf({ ...p, daysJson: JSON.stringify({ day: { blocks: JSON.parse(p.dayJson || '[]') } }) })
// 読んだ写しを、サイトの形にする
export function previewItem(d) {
  if (d.kind !== 'event') return { ...siteItem({ ...d, id: 'preview' }), at: secondsOf(d.updatedAt) }
  const [tone, person] = d.auto.split(':')
  return { kind: 'event', key: d.key, day: d.day, time: d.time, title: d.title, tone: d.tone || tone, person: d.person || person, today: siteBlocks(parseBody(d.dayJson)), blocks: siteBlocks(parseBody(d.bodyJson)), buttons: JSON.parse(d.buttonsJson), at: secondsOf(d.updatedAt) }
}

// ---- イベントの紹介。日にち・時間・名前はGoogleカレンダーのもので、ここでは変えない
export const TONES = [['red', '赤'], ['blue', '青'], ['yellow', '黄']]
const EVENT = { label: 40, status: 10, buttons: 3 }
export const EVENT_MAX = EVENT

// 同じ会は、だれが書きはじめても同じ番号になる。2つの画面で同時に作っても、2つに分かれない
// 記事のアドレスになる番号（news/20270108-ab12cd.html）
export const newsId = (date) => `${`${date}-01`.slice(0, 10).replaceAll('-', '')}-${[...crypto.getRandomValues(new Uint8Array(6))].map((n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join('')}`
export async function eventId(key) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20)
}
// 紹介の写真に、会ごとの番号を付ける。カレンダーには「［写真1：説明］」とだけ書き、この番号で見分ける
// seq は、これまでに使ったいちばん大きい番号。消した写真の番号は、使い回さない
export function numberPhotos(blocks, seq = 0) {
  let last = Math.max(seq || 0, ...blocks.map((b) => (b.type === 'photo' && b.props.no) || 0))
  const used = new Set()
  return {
    blocks: blocks.map((b) => {
      if (b.type !== 'photo') return b
      const no = b.props.no && !used.has(b.props.no) ? b.props.no : ++last
      used.add(no)
      return { ...b, props: { ...b.props, no } }
    }),
    seq: last,
  }
}
// form.seen は { day, 見ていたカレンダーの内容 }。下書きにだけ残し、つぎに開いたとき、カレンダーがあとから直されていないか確かめる
export function eventDraftOf(form, blocks, today, publish = true) {
  const buttons = form.buttons.filter((b) => b.label.trim() || b.url.trim()).map((b) => ({ label: b.label.trim(), url: safeUrl(b.url) }))
  if (buttons.some((b) => !b.label || !b.url)) throw new Error('ボタンには、文字と、https:// から始まるアドレスの両方を入れてください。')
  if (buttons.length > EVENT.buttons) throw new Error(`ボタンは${EVENT.buttons}つまでです。`)
  const days = {}
  Object.entries(form.days).sort().forEach(([day, d]) => {
    const status = (d.status || '').trim().slice(0, EVENT.status), own = cleanBlocks(d.blocks), written = siteBlocks(own).length > 0
    if (day >= today && (status || written)) days[day] = { ...(status && { status }), ...(written && { blocks: own }) } // 終わった日の分は消す
  })
  if (!publish && form.seen) { const { day, ...seen } = form.seen; days[day] = { ...days[day], seen } }
  const body = numberPhotos(cleanBlocks(blocks).filter((b) => b.type !== 'button'), form.photoSeq) // 紹介のボタンは、buttons のほう
  const bodyJson = JSON.stringify(body.blocks)
  const daysJson = JSON.stringify(days)
  if (bodyJson.length > MAX.body || daysJson.length > MAX.body) throw new Error('文章が長すぎます。')
  const draft = { kind: 'event', title: form.title.slice(0, MAX.title), names: form.names, base: form.base, tone: form.tone, person: form.person, bodyJson, buttonsJson: JSON.stringify(buttons), daysJson, photoSeq: body.seq }
  if (photosOf(draft).length > PHOTOS_MAX) throw new Error(`写真は、1つの会に${PHOTOS_MAX}枚までです。`)
  return draft
}
// 時刻を秒にする。Firestoreの時刻か、文字の時刻
export const secondsOf = (t) => Math.floor((t?.toMillis ? t.toMillis() : Date.parse(t || 0)) / 1000) || 0
// 公開中の記事を、サイトの js/cms-data.js と同じ形にする（tools/update_cms.py と同じ結果になる）
export function siteItem(d) {
  if (d.kind === 'news') {
    const blocks = d.url ? null : siteBlocks(parseBody(d.bodyJson))
    return { id: d.id, date: d.date, title: d.title, text: d.text, ...(d.cover && { image: coverOf(d) }), ...(d.url ? { url: d.url } : { blocks }) }
  }
  const days = Object.fromEntries(Object.entries(JSON.parse(d.daysJson)).map(([day, v]) => [day, { ...(v.status && { status: v.status }), ...(v.blocks && { blocks: siteBlocks(cleanBlocks(v.blocks)) }) }]))
  return { id: d.id, names: d.names, base: d.base, tone: d.tone, person: d.person, blocks: siteBlocks(parseBody(d.bodyJson)), buttons: JSON.parse(d.buttonsJson), days, ...(d.publishedAt && { at: secondsOf(d.publishedAt) }) }
}

// 下書きに戻した会と、中止の会のしるしを、サイトの形にする（tools/update_cms.py の read_notice と同じ結果になる）。使えないものは null
// 下書きの会は、番号（uid）と日にちだけ。名前は、どこにも出さない
export function noticeOf(d) {
  if (!d.uid || !/^20\d\d-\d\d-\d\d$/.test(d.day) || !['hidden', 'cancelled'].includes(d.state)) return null
  const shown = d.state === 'cancelled' && Boolean(d.title)
  return {
    uid: d.uid, day: d.day, series: d.series === true, held: d.held === true, n: d.n || 0, at: secondsOf(d.at),
    ...(shown && { state: 'cancelled', event: { title: d.title, time: d.from >= 0 && d.to > d.from ? [d.from, d.to] : null } }),
  }
}

// ---- サイトの形のブロックを、エディタの形に戻す。いま出ている紹介を、続きから直せるようにするため
const unstar = (s) => s.replace(/\u2060/g, '')
function inlineOf(text) {
  const out = []
  text.split(/(\*\*.+?\*\*)/).forEach((part) => {
    const strong = /^\*\*(.+)\*\*$/.exec(part)
    const styles = strong ? { bold: true } : {}
    const body = strong ? strong[1] : part
    let at = 0
    for (const m of body.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) {
      if (m.index > at) out.push({ type: 'text', text: unstar(body.slice(at, m.index)), styles })
      out.push({ type: 'link', href: m[2], content: [{ type: 'text', text: unstar(m[1]), styles }] })
      at = m.index + m[0].length
    }
    if (at < body.length) out.push({ type: 'text', text: unstar(body.slice(at)), styles })
  })
  return out
}
export function editorBlocks(site) {
  return cleanBlocks(site.flatMap((b) => {
    if (b.type === 'text') return [{ type: 'paragraph', content: inlineOf(b.text) }]
    if (b.type === 'h') return [{ type: 'heading', props: { level: b.big ? 2 : 3 }, content: inlineOf(b.text) }]
    if (b.type === 'note') return [{ type: 'notice', content: inlineOf(b.text) }]
    if (b.type === 'list') return b.items.map((t) => ({ type: 'bulletListItem', content: inlineOf(t) }))
    if (b.type === 'steps') return b.items.map((t) => ({ type: 'numberedListItem', content: inlineOf(t) }))
    if (b.type === 'quote') return [{ type: 'quote', content: inlineOf(b.text) }]
    if (b.type === 'line') return [{ type: 'divider' }]
    if (b.type === 'video') return [{ type: 'video', props: { video: b.id } }]
    if (b.type === 'image') return [{ type: 'photo', props: { image: /^assets\/news\/(\w{20})\.jpg$/.exec(b.src)?.[1], caption: b.caption, w: b.w, h: b.h, no: b.no } }]
    if (b.type === 'card') return [{ type: 'card', props: { url: b.url, title: b.title, text: b.text, image: b.image } }]
    if (b.type === 'facts') return [{ type: 'table', content: { type: 'tableContent', rows: b.items.map(([k, v]) => ({ cells: [inlineOf(k), inlineOf(v)] })) } }]
    return []
  }))
}
// カレンダーのイベント（js/home.js の eventOf）から、書きはじめの内容を作る
export function eventStart(e, sameName) {
  const days = {}
  Object.entries(e.dates).forEach(([day, d]) => {
    if (d.status || d.blocks?.length) days[day] = { status: d.status || '', blocks: editorBlocks(d.blocks || []) }
  })
  return {
    form: { title: e.heading, names: [sameName(e.name)], base: e.base, tone: e.fixed.tone, person: e.fixed.person, buttons: e.post.buttons.slice(0, EVENT.buttons), days },
    blocks: e.post.written ? editorBlocks(e.post.blocks) : [],
  }
}
