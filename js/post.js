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
  // このサイトの中のページは、同じ画面で開く。記事のページ（news/番号.html）でも、上から数えたアドレスで開ける
  const HOME = 'https://tewatashi-lib.com/';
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
    button: (b) => `<div class="post-foot">${b.url.startsWith(HOME) ? `<a class="btn" href="${esc(b.url.slice(HOME.length) || './')}">${esc(b.label)}</a>` : outside(b.url, b.label, 'btn')}</div>`,
  };
  // リンクカードの写真は、相手のサイトのもの。なくなっていたら、文字だけのカードにする
  window.document?.addEventListener('error', (e) => { if (e.target.matches?.('.post-card > img')) e.target.remove(); }, true);
  const blocksHtml = (blocks) => blocks.map((b) => BLOCK[b.type]?.(b) || '').join('');

  // ---- てわたし便り：縦書きの目次。年月は漢数字にする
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
<p class="art-back"><a href="news.html">てわたし便り</a></p>
<h1>${esc(n.title)}</h1>
<p class="art-date">${day(n.date)}</p>
${coverHtml(n.image)}
<div class="post">${blocksHtml(n.blocks)}</div>`;

  // 文章の途中のアドレスは、押せるようにする。もう [文字](アドレス) になっているものは、そのまま
  const linked = (text) => text.replace(/(\]\()?https:\/\/[\w\-.~:/?#@!$&*+,;=%]+/g, (url, done) => (done ? url : `[${url.split('/')[2]}](${url})`));
  // 写真の目印「［写真1：作品］」の番号。全角・半角や、説明の文字がちがっても、番号で見分ける
  const photoNo = (line) => Number(/^\[\s*写真\s*(\d{1,4})\s*(?::[^\n]*)?\]$/.exec(line.normalize('NFKC').trim())?.[1] || 0);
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
    note.split('\n').forEach((line) => {
      if (!line || photoNo(line)) return void (fresh = true); // 写真の目印は、文字のまま出さない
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
  // その逆。ブロックとボタンを、カレンダーの「説明」欄の文章にする。写真は、番号の目印だけが入る。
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
    image: (b) => (b.no ? `［写真${b.no}${b.caption ? `：${flat(b.caption).replace(/[［］[\]]/g, ' ')}` : ''}］` : ''), // 番号は、管理画面で付ける
  };
  const writeNote = (blocks, buttons = []) => {
    const parts = blocks.map((b) => NOTE[b.type]?.(b)).filter(Boolean);
    const own = buttons.filter((b) => b.url !== ASK.url);
    if (own.length) parts.push(own.map((b) => `${b.label.replace(/[：:]/g, ' ')}：${b.url}`).join('\n'));
    // 紹介文が、設定の行とまちがえられないようにする
    return tidy(tidy(parts.join('\n\n')).split('\n').map((l) => (settingOf(l) ? `※${l}` : l)).join('\n'));
  };
  const oneLine = (blocks) => writeNote(blocks.filter((b) => b.type !== 'image')).replace(/^※/, '').replace(/\n+/g, ' '); // 「この日のお知らせ」は1行

  // ---- カレンダーで直された文章を、管理画面で書いた紹介に取りこむ。変わった段落だけを入れかえ、写真・動画・カード・区切り線・太字は残す
  const MEDIA = ['image', 'line', 'video', 'card'];
  const markOf = (b) => NOTE[b.type]?.(b) || '';
  const idOf = (b) => (b.type === 'image' ? b.no && `photo:${b.no}` : b.type === 'video' ? `video:${b.id}` : b.type === 'card' ? `card:${b.url}` : '') || '';
  // 段落が、どの写真・動画・カードの目印か
  const idIn = (part) => {
    const no = photoNo(part);
    if (no) return `photo:${no}`;
    const video = /^動画\s*:\s*https:\/\/(?:(?:www|m)\.youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})$/.exec(part.normalize('NFKC').trim());
    if (video) return `video:${video[1]}`;
    const card = /^[^\n：:]{1,200}[：:]\s*(https:\/\/\S+)$/.exec(part.trim());
    return card ? `card:${card[1]}` : '';
  };
  // 2つの文が、どのくらい似ているか（0〜1）。となり合う2文字を比べる
  const likeness = (a, b) => {
    const pairs = (s) => new Set([...s].map((c, i, all) => c + (all[i + 1] || '')));
    const x = pairs(a), y = pairs(b);
    return (2 * [...x].filter((c) => y.has(c)).length) / (x.size + y.size || 1);
  };
  // 変わった文に、同じ言葉が残っていれば、元の太字とリンクを付け直す
  const dress = (text, was) => {
    let out = text;
    for (const [all, label, url] of was.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) out = out.replace(url.includes(label) ? url : `${label}（${url}）`, () => all);
    for (const [all, strong] of was.matchAll(/\*\*(.+?)\*\*/g)) if (!strong.includes('](')) out = out.replace(strong, () => all);
    return linked(out);
  };
  // 直された段落を、元と同じ種類のまとまりにする。できなければ null
  const remake = (block, part) => {
    const lines = part.split('\n');
    if (typeof block.text === 'string') return block.type === 'h' ? null : { ...block, text: dress(part, block.text) };
    const closest = (line, all) => all.reduce((a, b) => (likeness(line, bare(b)) > likeness(line, bare(a)) ? b : a), '');
    const head = { list: /^[・•]\s*/, steps: /^\d+[.．]\s*/ }[block.type];
    if (head && lines.every((l) => head.test(l))) return { ...block, items: lines.map((l) => l.replace(head, '')).map((l) => dress(l, closest(l, block.items))) };
    const facts = block.type === 'facts' && lines.map((l) => /^([^：:]{1,40}?)\s*[：:]\s*(.+)$/.exec(l));
    return facts && facts.every(Boolean) ? { ...block, items: facts.map(([, k, v]) => [k, dress(v, closest(v, block.items.map((i) => i[1])))]) } : null;
  };
  // blocks と buttons は、管理画面で書いた紹介。note は、カレンダーのいまの文章
  // kept は、カレンダーから消えていたが、サイトには残したもの。unknown は、どの写真かわからない目印
  const keepMerge = (blocks, buttons, note) => {
    const old = [
      ...blocks.map((b) => ({ block: b, text: tidy(markOf(b)), id: idOf(b) })),
      ...buttons.filter((b) => b.url !== ASK.url).map((b) => ({ button: b, text: writeNote([], [b]), id: '' })),
    ];
    const own = new Map(old.filter((o) => o.id).map((o) => [o.id, o.block]));
    const isButton = (line) => old.some((o) => o.button && o.text === line);
    // 段落に分ける。写真・動画・カードの目印とボタンは、続けて書いてあっても1行ずつにする
    const parts = tidy(note).split('\n\n').flatMap((part) => {
      const out = [];
      let open = false;
      part.split('\n').forEach((line) => {
        const alone = photoNo(line) || own.has(idIn(line)) || isButton(line);
        if (open && !alone) out[out.length - 1] += `\n${line}`;
        else out.push(line);
        open = !alone;
      });
      return out;
    }).filter(Boolean);
    const seen = new Set(parts.map(idIn));
    // 同じ段落どうしを、順番を変えずに、いちばん多く結ぶ
    const score = (o, part) => {
      if (!o.text) return 0;
      if (o.text === part || o.text === part.replace(/^※/, '') || (o.id && o.id === idIn(part))) return 1;
      if (o.button || MEDIA.includes(o.block.type) || idIn(part)) return 0;
      const like = likeness(o.text, part);
      return like > 0.4 ? like * 0.9 : 0;
    };
    const best = Array.from({ length: old.length + 1 }, () => Array(parts.length + 1).fill(0));
    for (let i = old.length - 1; i >= 0; i--) {
      for (let j = parts.length - 1; j >= 0; j--) {
        const s = score(old[i], parts[j]);
        best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s ? s + best[i + 1][j + 1] : 0);
      }
    }
    const result = { blocks: [], buttons: [], kept: [], unknown: [] };
    const used = new Set();
    const put = (id) => { // 同じ目印が2つあっても、1つだけ出す
      if (!used.has(id)) result.blocks.push(own.get(id));
      used.add(id);
    };
    const add = (part) => {
      const id = idIn(part);
      if (own.has(id)) return put(id);
      if (photoNo(part)) return void result.unknown.push(part);
      const read = readNote(part);
      result.blocks.push(...read.blocks);
      result.buttons.push(...read.buttons);
    };
    const keep = ({ block, text, id }) => {
      if (!block || !MEDIA.includes(block.type) || (id && seen.has(id))) return; // 目印がほかの場所にあれば、そちらに出す
      result.blocks.push(block);
      if (text) result.kept.push(block);
    };
    let i = 0;
    let j = 0;
    while (i < old.length || j < parts.length) {
      const s = i < old.length && j < parts.length ? score(old[i], parts[j]) : 0;
      if (s && best[i][j] === s + best[i + 1][j + 1]) {
        const { block, button, id } = old[i++];
        const part = parts[j++];
        if (button) result.buttons.push(button);
        else if (id) put(id);
        else if (s === 1) result.blocks.push(block);
        else {
          const same = remake(block, part);
          if (same) result.blocks.push(same);
          else add(part);
        }
      } else if (i < old.length && (j >= parts.length || best[i + 1][j] === best[i][j])) keep(old[i++]);
      else add(parts[j++]);
    }
    return result;
  };

  // ---- 予定のアドレス（calendar.html#event-日にち-○○）。カレンダーの予定の番号から作る。1日に2つあるとき、片方を下げても変わらない
  const linkKey = (uid) => {
    let n = 5381;
    for (const c of uid) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0;
    return `e${n.toString(36)}`;
  };
  const plainName = (title) => title.normalize('NFKC').toLowerCase().replace(/第\d+回|vol\.?\s*\d+|\s+/g, '');
  /*
   * 管理画面で「下書きに戻す」「中止する」とした予定（notices）を、カレンダーの内容に重ねる。1時間ごとの更新を待たずに、サイトを変えるため
   *   { uid, day, series, held, n, at }  series はくり返しの予定。held は、場所をおさえたまま。n は、その日の何番目だったか。at は、変えた時刻（秒）
   *   event があれば、その日に置く。サイトでは中止の会（state: 'cancelled'）だけ。管理画面では下書きも
   *   was は、管理画面で日にちを動かしたばかりの、くり返しの会の、前の日
   */
  const withNotices = (calendar, notices) => {
    if (!notices?.length) return calendar;
    const days = { ...calendar };
    const opened = {};
    // 直す日だけ、写しを作る。uses は、番号のかわりに予定そのものを持たせておく
    const open = (day) => {
      if (!opened[day]) {
        const events = (days[day]?.events || []).map((e) => ({ ...e }));
        opened[day] = { events, uses: days[day]?.uses?.map(({ event, ...u }) => ({ ...u, of: events[event] })), freed: false };
      }
      return opened[day];
    };
    [...notices].sort((a, b) => a.n - b.n).forEach((notice) => {
      const found = Object.keys(days).filter((day) => (!notice.series || day === (notice.was || notice.day)) && days[day].events?.some((e) => e.uid === notice.uid));
      // 中止のあとに、カレンダーで元に戻されていたら、出す
      if (notice.state === 'cancelled' && found.some((day) => days[day].events.find((e) => e.uid === notice.uid).edited > notice.at + 60)) return;
      found.forEach((day) => {
        const at = open(day);
        const event = at.events.find((e) => e.uid === notice.uid);
        if (!event) return;
        at.events = at.events.filter((e) => e !== event);
        if (notice.held) at.uses?.forEach((u) => u.of === event && delete u.of);
        else if (at.uses) {
          at.uses = at.uses.filter((u) => u.of !== event);
          at.freed = true;
        }
      });
      if (!notice.event) return;
      days[notice.day] ||= {};
      const at = open(notice.day);
      // 中止した日に、同じ会がまた入っていたら、新しい予定だけを出す
      if (notice.state === 'cancelled' && at.events.some((e) => !e.state && plainName(e.title) === plainName(notice.event.title))) return;
      at.events.splice(notice.n, 0, { ...notice.event, uid: notice.uid, state: notice.state, notice });
    });
    Object.entries(opened).forEach(([day, { events, uses, freed }]) => {
      const { events: _, uses: __, ...rest } = days[day];
      if (freed) {
        const busy = [];
        uses.map((u) => u.time).sort((a, b) => a[0] - b[0]).forEach(([a, b]) => {
          const last = busy[busy.length - 1];
          if (last && a < last[1]) last[1] = Math.max(last[1], b);
          else busy.push([a, b]);
        });
        delete rest.busy;
        if (busy.length) rest.busy = busy;
      }
      days[day] = { ...rest, ...(events.length && { events }), ...(uses?.length && { uses: uses.map(({ of, ...u }) => (of ? { ...u, event: events.indexOf(of) } : u)) }) };
    });
    return days;
  };

  return { HOME, esc, keepMerge, markOf, photoNo, linkKey, plainName, withNotices, readNote, writeNote, oneLine, tidy, settingOf, ASK, articleHtml, outside, blocksHtml, tate, when, day, newsRow, articleRow };
})();
