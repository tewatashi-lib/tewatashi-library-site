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
