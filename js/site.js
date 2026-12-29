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
