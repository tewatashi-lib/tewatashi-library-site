/*
 * 記事とニュースの目次の、表示のしかた。サイト（js/home.js、js/news.js）と管理画面で、同じものを使う。
 * 記事のページは tools/update_cms.py が作る。blocksHtml を変えたら、そちらの BLOCK も同じに直す。
 * ブロックの種類は、js/event-data.js の先頭に説明がある
 */
window.TEWATASHI_POST = (() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // Instagramに飛ぶリンクには、カメラのマークを付ける
  const INSTA = /^https?:\/\/(www\.)?(instagram\.com|ig\.me)\//;
  const MARK = '<svg class="insta-mark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"></rect><circle cx="12" cy="12" r="4.2"></circle><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"></circle></svg>';
  const outside = (url, label, cls = '') =>
    `<a${cls && ` class="${cls}"`} href="${esc(url)}" target="_blank" rel="noopener">${INSTA.test(url) ? MARK : ''}${esc(label)}</a>`;
  // 文章の中の **太字** と [リンク](https://…)
  const rich = (text) =>
    esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\n/g, '<br>');
  const BLOCK = {
    text: (b) => `<p>${rich(b.text)}</p>`,
    h: (b) => `<h3${b.big ? ' class="post-big"' : ''}>${esc(b.text)}</h3>`,
    list: (b) => `<ul>${b.items.map((t) => `<li>${rich(t)}</li>`).join('')}</ul>`,
    facts: (b) => `<dl>${b.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${rich(v)}</dd></div>`).join('')}</dl>`,
    note: (b) => `<p class="post-note">${rich(b.text)}</p>`,
    image: (b) =>
      `<figure><img src="${esc(b.src)}" alt="${esc(b.alt || '')}"${b.w ? ` width="${b.w}" height="${b.h}"` : ''}>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`,
    card: (b) => `<a class="post-card" href="${esc(b.url)}" target="_blank" rel="noopener"><b>${esc(b.title)}</b><small>${esc(new URL(b.url).hostname)}</small></a>`,
  };
  const blocksHtml = (blocks) => blocks.map((b) => BLOCK[b.type]?.(b) || '').join('');

  // ---- 最近のてわたし：縦書きの目次。年月は漢数字にする
  const kan = (n) => String(n).replace(/\d/g, (d) => '〇一二三四五六七八九'[d]);
  const when = (d) => {
    const [y, m] = d.split('-').map(Number);
    return `${kan(y)}年${m < 10 ? kan(m) : `十${m > 10 ? kan(m - 10) : ''}`}月`;
  };
  // 縦書きの中の1〜2けたの数字は、横に寝かせず立てる
  const tate = (s) => esc(s).replace(/(^|[^\d#])(\d{1,2})(?![\d;])/g, '$1<span class="toc-num">$2</span>');
  // 外の記事はそのページへ、自分で書いた記事は記事のページ（news/番号.html）へ。
  // 公開したばかりの記事（fresh）は、ページができるまで news.html の中に出す（js/news.js）
  const linkOf = (n) => (n.url ? `href="${esc(n.url)}" target="_blank" rel="noopener"` : n.fresh ? `href="news.html?post=${esc(n.id)}"` : `href="news/${esc(n.id)}.html"`);
  const newsRow = (n) => `
<li><a ${linkOf(n)}><span class="toc-text"><span class="toc-title">${tate(n.title)}</span><span class="toc-sub">${tate(n.text)}</span></span>${n.date ? `<span class="toc-date">${when(n.date)}</span>` : ''}</a></li>`;

  // ---- 記事の一覧（news.html と、記事のページの「ほかの記事」）
  const day = (date) => {
    const [y, m, d] = date.split('-').map(Number);
    return `${y}年${m}月${d ? `${d}日` : ''}`;
  };
  // 表紙は、写真か、切り絵のイラスト
  const thumb = (image) => {
    if (!image) return '';
    if (image.person) return `<span class="arts-person tone-${esc(image.tone)}"><img class="person" src="assets/images/person-${esc(image.person)}.webp" alt="" loading="lazy"></span>`;
    return `<img src="${esc(image.src)}" alt="" loading="lazy" style="object-position:${Number(image.x)}% ${Number(image.y)}%">`;
  };
  const articleRow = (n) => `
<li><a ${linkOf(n)}>${thumb(n.image)}<span class="arts-text"><time>${day(n.date)}</time><b>${esc(n.title)}</b><span>${esc(n.lead || n.text || '')}</span></span></a></li>`;

  // 1本の記事。tools/update_cms.py の article_page と同じ形
  const coverHtml = (image) => {
    if (!image) return '';
    if (image.person) return `<div class="art-cover is-person tone-${esc(image.tone)}"><img class="person" src="assets/images/person-${esc(image.person)}.webp" alt=""></div>`;
    return `<img class="art-cover" src="${esc(image.src)}" alt="" style="object-position:${Number(image.x)}% ${Number(image.y)}%">`;
  };
  const articleHtml = (n) => `
<p class="art-back"><a href="news.html">最近のてわたし</a></p>
<h1>${esc(n.title)}</h1>
<p class="art-date">${day(n.date)}</p>
${coverHtml(n.image)}
<div class="post">${blocksHtml(n.blocks)}</div>`;

  return { esc, articleHtml, outside, blocksHtml, tate, when, day, newsRow, articleRow };
})();
