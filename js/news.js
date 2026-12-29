// 記事の一覧（news.html）と、記事のページ（news/番号.html）
(() => {
  const { articleHtml, articleRow } = window.TEWATASHI_POST; // js/post.js
  const newsOf = () => window.TEWATASHI_CMS?.news || window.TEWATASHI.news;
  const page = (title, text) => `<p class="art-back"><a href="news.html">最近のてわたし</a></p><h1>${title}</h1>${text}`;
  const GONE = page('この記事は、いま出ていません', '<p>公開を終えたか、アドレスが変わったようです。</p>');
  const showOthers = (id) => {
    const aside = document.querySelector('#news-more');
    const list = newsOf().filter((n) => n.id !== id).slice(0, 3);
    aside.querySelector('ul').innerHTML = list.map(articleRow).join('');
    aside.hidden = !list.length;
  };
  // 書き出しずみの内容で、すぐに出す。そのあとに公開したものがあれば、出し直す（js/live.js）
  const live = window.TEWATASHI_LIVE || Promise.resolve(false);

  // ---- 記事のページ。書き出したあとに直した記事は、新しい内容に入れかえる
  const art = document.querySelector('.art');
  if (art) {
    const { id } = art.dataset;
    showOthers(id);
    live.then((changed) => {
      if (!changed) return;
      const item = newsOf().find((n) => n.id === id);
      if (item?.blocks) art.innerHTML = articleHtml(item);
      else if (window.TEWATASHI_CMS.removed?.includes(id)) art.innerHTML = GONE;
      showOthers(id);
    });
    return;
  }

  // ---- 公開したばかりで、まだページのない記事（news.html?post=番号）
  const id = new URLSearchParams(location.search).get('post');
  if (id) {
    const main = document.createElement('main');
    main.className = 'art';
    main.innerHTML = page('記事を開いています', '');
    const more = document.createElement('aside');
    more.className = 'art-more';
    more.id = 'news-more';
    more.innerHTML = '<h2 class="heading">ほかの記事</h2><ul class="arts"></ul><p><a class="btn" href="news.html">記事の一覧</a></p>';
    document.querySelectorAll('.phero, [aria-label="記事の一覧"]').forEach((e) => e.remove());
    document.querySelector('.header').after(main, more);
    document.body.className = 'page-art';
    showOthers(id);
    live.then(() => {
      const item = newsOf().find((n) => n.id === id);
      // もうページができている記事や、外の記事は、そちらへ
      if (item && !item.fresh) return location.replace(item.url || `news/${encodeURIComponent(id)}.html`);
      main.innerHTML = item ? articleHtml(item) : GONE;
      if (item) document.title = `${item.title}｜北習志野てわたし図書館`;
      showOthers(id);
    });
    return;
  }

  // ---- 一覧
  const list = document.querySelector('#news-all');
  const next = document.querySelector('#news-next');
  const STEP = 12;
  let shown = STEP;
  const show = () => {
    const all = newsOf();
    list.innerHTML = all.slice(0, shown).map(articleRow).join('');
    next.hidden = shown >= all.length;
  };
  next.addEventListener('click', () => {
    shown += STEP;
    show();
  });
  show();
  live.then((changed) => changed && show());
})();
