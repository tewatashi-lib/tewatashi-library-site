import { siteItem } from './content.js'

// ---- 書き出しずみの内容に重ねる（tools/update_cms.py と同じ並び順）
const JOINER = /\u2060/g
export const leadOf = (blocks, limit = 80) => {
  const text = blocks.filter((b) => b.type === 'text' || b.type === 'note').map((b) => b.text).join(' ')
    .replace(/\[([^\]]+)\]\(https:\/\/[^)\s]+\)/g, '$1').replaceAll('**', '').replace(JOINER, '').replaceAll('\n', ' ')
  const letters = [...text]
  return letters.length <= limit ? text : `${letters.slice(0, limit).join('').trimEnd()}…`
}
const known = (name) => (__PEOPLE__.includes(name) ? name : '')
function itemOf(d) {
  try {
    const item = siteItem(d)
    if (item.image?.person && !known(item.image.person)) delete item.image
    if (d.kind === 'event') return { ...item, person: known(item.person) }
    if (item.url) return item
    return item.blocks.length ? { ...item, lead: leadOf(item.blocks) } : null
  } catch { return null }
}
export function merge(base, gone, docs) {
  const removed = new Set(gone.map((d) => d.id))
  const news = (base.news || []).filter((n) => !removed.has(n.id)), events = (base.events || []).filter((e) => !removed.has(e.id))
  const baked = new Set((base.news || []).map((n) => n.id))
  docs.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((d) => {
    const item = itemOf(d)
    if (!item) return
    removed.delete(d.id)
    const list = d.kind === 'event' ? events : news, at = list.findIndex((i) => i.id === d.id)
    if (d.kind === 'news' && !baked.has(d.id)) item.fresh = true // 記事のページ（news/番号.html）は、まだない
    if (at >= 0) list[at] = item
    else if (d.kind === 'event') list.push(item)
    else list.unshift(item)
  })
  news.sort((a, b) => b.date.localeCompare(a.date))
  return { ...base, ...(base.news || news.length ? { news } : {}), events, removed: [...removed] }
}
