// アドレスから、ページの名前・説明・写真を調べる。サーバーを持たないので、外のサービス（microlink）に聞く。送るのは、そのアドレスだけ
// 無料で使える回数に限りがある。読めないときは、手で書いてもらう
import { safeUrl } from './content'

const text = (v) => (typeof v === 'string' ? v : '')
export async function lookup(url) {
  const r = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
  const { status, data } = await r.json()
  if (status !== 'success' || !text(data?.title).trim()) throw new Error('ページの名前を読めない')
  return { title: text(data.title), text: text(data.description), image: safeUrl(data.image?.url) }
}
