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
    steps: (b) => `<ol>${b.items.map((t) => `<li>${rich(t)}</li>`).join('')}</ol>`,
    quote: (b) => `<blockquote>${rich(b.text)}</blockquote>`,
    line: () => '<hr>',
    video: (b) => `<div class="post-video"><iframe src="https://www.youtube-nocookie.com/embed/${esc(b.id)}" title="YouTubeの動画" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`,
    facts: (b) => `<dl>${b.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${rich(v)}</dd></div>`).join('')}</dl>`,
    note: (b) => `<p class="post-note">${rich(b.text)}</p>`,
    image: (b) =>
      `<figure><img src="${esc(b.src)}" alt="${esc(b.alt || '')}"${b.w ? ` width="${b.w}" height="${b.h}"` : ''}>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`,
    card: (b) => `<a class="post-card" href="${esc(b.url)}" target="_blank" rel="noopener"><b>${esc(b.title)}</b>${b.text ? `<span>${esc(b.text)}</span>` : ''}<small>${esc(new URL(b.url).hostname)}</small>${b.image ? `<img src="${esc(b.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</a>`,
  };
  // リンクカードの写真は、相手のサイトのもの。なくなっていたら、文字だけのカードにする
  window.document?.addEventListener('error', (e) => { if (e.target.matches?.('.post-card > img')) e.target.remove(); }, true);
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
  const at = (image) => `object-position:${Number(image.x)}% ${Number(image.y)}%`;
  // 大きくして見せる写真は、枠の中で広げる
  const zoomed = (image) => `<img src="${esc(image.src)}" alt="" style="${at(image)};transform:scale(${Number(image.zoom) / 100});transform-origin:${Number(image.x)}% ${Number(image.y)}%">`;
  const thumb = (image) => {
    if (!image) return '';
    if (image.person) return `<span class="arts-person tone-${esc(image.tone)}"><img class="person" src="assets/images/person-${esc(image.person)}.webp" alt="" loading="lazy"></span>`;
    if (image.zoom) return `<span class="arts-zoom">${zoomed(image)}</span>`;
    return `<img src="${esc(image.src)}" alt="" loading="lazy" style="${at(image)}">`;
  };
  const articleRow = (n) => `
<li><a ${linkOf(n)}>${thumb(n.image)}<span class="arts-text"><time>${day(n.date)}</time><b>${esc(n.title)}</b><span>${esc(n.lead || n.text || '')}</span></span></a></li>`;

  // 1本の記事。tools/update_cms.py の article_page と同じ形
  const coverHtml = (image) => {
    if (!image) return '';
    if (image.person) return `<div class="art-cover is-person tone-${esc(image.tone)}"><img class="person" src="assets/images/person-${esc(image.person)}.webp" alt=""></div>`;
    if (image.zoom) return `<div class="art-cover is-zoom">${zoomed(image)}</div>`;
    return `<img class="art-cover" src="${esc(image.src)}" alt="" style="${at(image)}">`;
  };
  const articleHtml = (n) => `
<p class="art-back"><a href="news.html">最近のてわたし</a></p>
<h1>${esc(n.title)}</h1>
<p class="art-date">${day(n.date)}</p>
${coverHtml(n.image)}
<div class="post">${blocksHtml(n.blocks)}</div>`;

  // カレンダーの「説明」欄の文章を、ブロックとボタンに分ける
  const readNote = (note) => {
    const blocks = [];
    const buttons = [];
    let fresh = true; // 空の行のあと。新しい段落にする
    const add = (type, value) => {
      const last = blocks[blocks.length - 1];
      if (type === 'text') {
        if (last?.type === 'text' && !fresh) last.text += `\n${value}`;
        else blocks.push({ type, text: value });
      } else if (type === 'h') blocks.push({ type, text: value });
      else if (last?.type === type) last.items.push(value);
      else blocks.push({ type, items: [value] });
      fresh = false;
    };
    const nameOf = (url) => (/^https?:\/\/(www\.)?instagram\.com\//.test(url) ? 'Instagramで見る' : 'くわしく見る');
    // 文章の途中のアドレスは、押せるようにする
    const linked = (text) => text.replace(/https:\/\/[\w\-.~:/?#@!$&*+,;=%]+/g, (url) => `[${url.split('/')[2]}](${url})`);
    note.split('\n').forEach((line) => {
      if (!line) return void (fresh = true);
      if (/^https?:\/\/\S+$/.test(line)) return void buttons.push({ label: nameOf(line), url: line });
      const heading = line.match(/^(?:[■◆●▼]\s*(.+)|【(.+)】)$/);
      if (heading) return add('h', heading[1] || heading[2]);
      const item = line.match(/^[・•]\s*(.+)$/);
      if (item) return add('list', linked(item[1]));
      const link = line.match(/^([^：:。、「」]{1,40}?)\s*[：:]\s*(https?:\/\/\S+)$/);
      if (link) return void buttons.push({ label: link[1], url: link[2] });
      const fact = line.match(/^([^：:。、「」]{1,12}?)\s*[：:]\s*(.+)$/);
      if (fact && !/\d$|https?$/.test(fact[1])) return add('facts', [fact[1], linked(fact[2])]);
      add('text', linked(line));
    });
    return { blocks, buttons };
  };
  // その逆。ブロックとボタンを、カレンダーの「説明」欄の文章にする。写真は入らない。
  // サイトは、これとカレンダーの文章が同じなら、写真や太字の入った管理画面のほうを出す（js/home.js）
  const ASK = { label: 'Instagramで聞いてみる', url: 'https://ig.me/m/kitanarashino.tewatashi.lib' }; // ボタンがないときに出すもの
  const tidy = (text) => (text || '').split('\n').map((l) => l.replace(/[ \t\xa0]+/g, ' ').replace(/^[ 　]+|[ 　]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // 「公開：」「空き：」などの、サイトの設定になる行（tools/update_calendar.py と同じ）
  const T = '\\d{1,2}(?::\\d{2}|時(?:\\d{1,2}分)?)';
  const SETTING = new RegExp(`^[ \\t・]*(?:(公開|空き|この日のお知らせ)[ \\t]*:|(イベント時間|貸出時間)[ \\t:]*${T}\\s*(?:[-〜~ー–]|から)\\s*${T}|(お教室)[ \\t]*:[ \\t]*(?:はい|いいえ)[ \\t]*$)`);
  const SPAN = new RegExp(`${T}\\s*(?:[-〜~ー–]|から)\\s*${T}`, 'g');
  const settingOf = (line) => {
    const m = SETTING.exec(line.normalize('NFKC'));
    // 1日に何回かある会の「イベント時間：10:00〜10:40、10:50〜11:30」は、紹介文にも残す
    if (m?.[2] === 'イベント時間' && line.normalize('NFKC').match(SPAN).length > 1) return null;
    return m && (m[1] || m[2] || m[3]);
  };
  const bare = (text) => text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, label, url) => (url.includes(label) ? url : `${label}（${url}）`))
    .replace(/\u2060/g, '');
  const flat = (text) => bare(text).replace(/\s*\n\s*/g, ' ');
  const NOTE = {
    text: (b) => bare(b.text),
    note: (b) => bare(b.text),
    h: (b) => `■${flat(b.text)}`,
    list: (b) => b.items.map((t) => `・${flat(t)}`).join('\n'),
    steps: (b) => b.items.map((t, i) => `${i + 1}. ${flat(t)}`).join('\n'),
    quote: (b) => bare(b.text),
    video: (b) => `動画：https://www.youtube.com/watch?v=${b.id}`,
    facts: (b) => b.items.map(([k, v]) => [flat(k), flat(v)].filter(Boolean).join('：')).join('\n'),
    card: (b) => `${b.title.replace(/[：:]/g, ' ')}：${b.url}`,
  };
  const writeNote = (blocks, buttons = []) => {
    const parts = blocks.map((b) => NOTE[b.type]?.(b)).filter(Boolean);
    const own = buttons.filter((b) => b.url !== ASK.url);
    if (own.length) parts.push(own.map((b) => `${b.label.replace(/[：:]/g, ' ')}：${b.url}`).join('\n'));
    // 紹介文が、設定の行とまちがえられないようにする
    return tidy(tidy(parts.join('\n\n')).split('\n').map((l) => (settingOf(l) ? `※${l}` : l)).join('\n'));
  };
  const oneLine = (blocks) => writeNote(blocks).replace(/^※/, '').replace(/\n+/g, ' '); // 「この日のお知らせ」は1行

  return { esc, readNote, writeNote, oneLine, tidy, settingOf, ASK, articleHtml, outside, blocksHtml, tate, when, day, newsRow, articleRow };
})();
