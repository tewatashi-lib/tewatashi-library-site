// 全ページ共通：ヘッダーのロゴの切り替えと、スマホのメニュー
(() => {
  const header = document.querySelector('.header');
  const button = header.querySelector('.menubtn');
  const menu = header.querySelector('.menu');

  const update = () => {
    header.classList.toggle('is-compact', window.scrollY > 80 || !menu.hidden);
  };
  const toggleMenu = () => {
    menu.hidden = !menu.hidden;
    button.setAttribute('aria-expanded', String(!menu.hidden));
    button.textContent = menu.hidden ? 'メニュー' : '閉じる';
    update();
  };

  button.addEventListener('click', toggleMenu);
  menu.addEventListener('click', toggleMenu);
  // 「はじめての方へ」の下に出る行き先は、Escキーでも閉じられる
  const group = header.querySelector('.nav-group');
  window.addEventListener('keydown', (e) => e.key === 'Escape' && group.classList.add('is-closed'));
  ['mouseleave', 'focusout'].forEach((name) => group.addEventListener(name, () => group.classList.remove('is-closed')));

  window.addEventListener('scroll', update, { passive: true });
  update();
})();

// 「最近のてわたし」「紹介された記事・ラジオ」の絵を、ページを開くたびに2枚からランダムに選ぶ
(() => {
  const img = document.querySelector('.toc-who');
  if (!img || Math.random() < 0.5) return;
  img.src = 'assets/images/person-megaphone-run.webp';
  img.alt = '手紙を持って走りながら、メガホンで知らせる人';
})();

// スマホで、言葉の途中で改行されないようにする。
// 文節で改行する機能（word-break: auto-phrase）がないiPhoneのSafariなどだけ、言葉の切れ目に「ここで改行してよい」印（<wbr>）を入れる
(() => {
  if (!window.matchMedia('(max-width: 860px)').matches) return;
  if (CSS.supports('word-break', 'auto-phrase') || !window.Intl || !Intl.Segmenter) return;

  const SKIP = 'script, style, svg, textarea, select, button, .btn, .keep, [contenteditable]';
  const NAME = '\uE000'; // 「てわたし」を1文字に置きかえて、途中で分けないようにする
  const words = new Intl.Segmenter('ja', { granularity: 'word' });
  const HARD = /^[一-龥々〇0-9A-Za-zァ-ヶ\uE000]/; // 漢字・数字・カタカナなどで始まる
  // 機械では切れ目を見つけにくい言い方。「/」のところで改行してよい
  const FIX = ['急な/お休み', 'ハンモックに/のりたそうな/人が/いたら', 'で/教えて/ください', '000円/かかります', '開いていない/時間', 'すきな/ところ'];
  const split = (text) => FIX.reduce((t, f) => t.replaceAll(f.replaceAll('/', ''), f.replaceAll('/', '\uE001')), text).split('\uE001').flatMap(splitWords);
  const splitWords = (text) => {
    const parts = [];
    let last = '';
    for (const { segment: word } of words.segment(text.replaceAll('てわたし', NAME))) {
      const prev = parts[parts.length - 1] || '';
      let cut = false;
      if (!prev || /か月$/.test(prev + word) || /^[、。，．」』）！？ー〜…%円時分日人名冊台脚階回目席方半編\s]/.test(word) || /[「『（〜・\s]$/.test(prev)) cut = false;
      else if (/[、。！？]$/.test(prev)) cut = true;
      else if (/^[「『（]/.test(word)) cut = true;
      else if (/^[おご]$/.test(word)) cut = /[をはがにでとものくいな]$/.test(prev); // 「お教室」「ご相談」の前
      else if (/^[おご]$/.test(last)) cut = false;
      else if (HARD.test(word)) cut = /[ぁ-ん」）]$/.test(prev) && !/[一-龥][りみきしちいえけせめれ]$/.test(prev); // 「読み終えた」は分けない
      else if (/^[ぁ-ん]{2,}/.test(word)) cut = /[をはがにでと、]$/.test(prev) && !/^(から|まで|なら|など|だけ|して|した|しま|する|ある|あり|いる|いた|いま|いて|いな|なっ|なり|なる|なく|ない|たら|ても|でも|です|ます|さん|くだ|みた|みま|よう|そう|かか|かけ|こと|もの|とき)/.test(word);
      if (/「[^」]*$/.test(prev) && !/、$/.test(prev)) cut = false; // 「本を借りたいです」のような、かぎかっこの中は分けない
      if (cut || !parts.length) parts.push(word);
      else parts[parts.length - 1] += word;
      last = word;
    }
    return parts.map((part) => part.replaceAll(NAME, 'てわたし'));
  };

  const done = new WeakSet();
  const mark = (node) => {
    const parent = node.parentElement;
    if (done.has(node) || !parent || node.data.trim().length < 5 || parent.closest(SKIP)) return;
    const parts = split(node.data);
    if (parts.length < 2 && !/\d,\d{3}|火曜・金曜|[「（]/.test(node.data)) return;
    // 横並びの箱（flex・grid）の中では、文がばらばらに並ばないよう、まとめて包む
    const box = /flex|grid/.test(getComputedStyle(parent).display) ? document.createElement('span') : document.createDocumentFragment();
    parts.forEach((part, i) => {
      if (i) box.append(document.createElement('wbr'));
      // 金額、「火曜・金曜」、短いかっこは、記号のところでも分けない
      part.split(/(\d+,\d{3}円?|火曜・金曜|「[^」、]{1,9}(?:」[、。]?|、)|（[^（）、。]{1,9}）?)/).forEach((piece, n) => {
        if (!piece) return;
        const text = document.createTextNode(piece);
        done.add(text);
        if (n % 2) {
          const whole = document.createElement('span');
          whole.className = 'keep';
          whole.append(text);
          box.append(whole);
        } else box.append(text);
      });
    });
    node.replaceWith(box);
  };
  const scan = (root) => {
    if (root.nodeType === Node.TEXT_NODE) return mark(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(mark);
  };
  document.documentElement.classList.add('phrase');
  scan(document.body);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
})();

// 「てわたし」が途中で改行されないように、ひとかたまりにする。あとから出る文（カレンダーや記事）にも付ける
(() => {
  const WORD = 'てわたし';
  const SKIP = 'script, style, textarea, select, .keep, [contenteditable]';
  const keep = (node) => {
    const parent = node.parentElement;
    if (!parent || !node.data.includes(WORD) || parent.closest(SKIP)) return;
    const box = document.createElement('span');
    node.data.split(WORD).forEach((text, i) => {
      if (i) {
        const word = document.createElement('span');
        word.className = 'keep';
        word.textContent = WORD;
        box.append(word);
      }
      if (text) box.append(text);
    });
    // 横並びの箱（flex・grid）の中では、文がばらばらに並ばないよう、まとめて包む
    if (/flex|grid/.test(getComputedStyle(parent).display)) node.replaceWith(box);
    else node.replaceWith(...box.childNodes);
  };
  const scan = (root) => {
    if (root.nodeType === Node.TEXT_NODE) return keep(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(keep);
  };
  scan(document.body);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
})();

// スマホで、行の終わりに来た「。」「、」を見えなくする（行の途中のものは残す）。文章には残るので、読み上げやコピーは変わらない
(() => {
  if (!window.matchMedia('(max-width: 860px)').matches) return;
  const SKIP = 'script, style, svg, textarea, select, button, .btn, .mark, [contenteditable]';
  const wrap = (node) => {
    const parent = node.parentElement;
    if (!parent || !/[、。]/.test(node.data) || parent.closest(SKIP)) return;
    const inRow = /flex|grid/.test(getComputedStyle(parent).display);
    const box = inRow ? document.createElement('span') : document.createDocumentFragment();
    node.data.split(/([、。])/).forEach((piece, i) => {
      if (!piece) return;
      if (i % 2 === 0) return box.append(piece);
      const mark = document.createElement('span');
      mark.className = 'mark';
      mark.textContent = piece;
      box.append(mark);
    });
    node.replaceWith(box);
  };
  const textsIn = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  };
  const blockOf = (el) => {
    let block = el.parentElement;
    while (block.parentElement && (block.matches('.nb') || getComputedStyle(block).display.startsWith('inline'))) block = block.parentElement;
    return block;
  };
  // 記号のつぎの文字（閉じかっこは飛ばす）。<br> や、かたまりの終わりなら null
  const nextChar = (mark, block) => {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    walker.currentNode = mark.firstChild;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'BR' && getComputedStyle(node).display !== 'none') return null;
        continue;
      }
      const at = node.data.search(/[^\s」』）]/);
      if (at < 0 || !node.parentElement.getClientRects().length) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      return range.getBoundingClientRect();
    }
    return null;
  };
  const update = () => {
    const marks = [...document.querySelectorAll('.mark')];
    marks.forEach((mark) => mark.classList.remove('is-end', 'is-gone'));
    const found = marks.map((mark) => {
      const here = mark.getBoundingClientRect();
      if (!here.width) return '';
      const block = blockOf(mark);
      const next = nextChar(mark, block);
      const hide = getComputedStyle(block).textAlign === 'center' ? 'is-gone' : 'is-end';
      if (!next) return hide;
      const vertical = getComputedStyle(block).writingMode.startsWith('vertical');
      const sameLine = vertical ? next.left < here.right && next.right > here.left : next.top < here.bottom && next.bottom > here.top;
      return sameLine ? '' : hide;
    });
    marks.forEach((mark, i) => {
      if (!found[i]) return;
      // 閉じかっこの前では、すき間があかないように、幅もなくす
      const text = mark.nextSibling;
      const closed = text && text.nodeType === Node.TEXT_NODE && /^[」』）]/.test(text.data);
      mark.classList.add(closed ? 'is-gone' : found[i]);
    });
  };
  let waiting = 0;
  const later = () => {
    cancelAnimationFrame(waiting);
    waiting = requestAnimationFrame(update);
  };
  textsIn(document.body).forEach(wrap);
  update();
  document.fonts.ready.then(later);
  window.addEventListener('load', later);
  new ResizeObserver(later).observe(document.body);
  new MutationObserver((list) => {
    list.forEach((m) => m.addedNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) wrap(node);
      else if (node.nodeType === Node.ELEMENT_NODE) textsIn(node).forEach(wrap);
    }));
    later();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
})();
