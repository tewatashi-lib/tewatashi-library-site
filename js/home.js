// トップページ：映像、開館日の本棚、最近のてわたし
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- 映像：見えているあいだだけ、音なしで流す。動きを減らす設定の人には自動で流さない
(() => {
  const film = document.querySelector('.film video');
  let resume = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = false;
  film.muted = true;
  new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        if (resume) film.play().catch(() => {});
      } else if (seen) {
        resume = !film.paused;
        film.pause();
      }
      seen = entry.isIntersecting;
    },
    { threshold: 0.35 },
  ).observe(film);
})();

// ---- 最近のてわたし：積んだ本
(() => {
  const looks = ['spine-yellow', 'spine-blue', 'spine-red'];
  document.querySelector('#news-list').innerHTML = window.TEWATASHI.news
    .map(
      (n, i) => `
<a class="spine ${looks[i % 3]}" href="${esc(n.url)}" target="_blank" rel="noopener">
<span class="spine-edge" aria-hidden="true"></span>
<span class="spine-text"><span class="spine-title">${esc(n.title)}</span><span class="spine-sub">${esc(n.text)}</span></span>
<span class="pages" aria-hidden="true"></span>
</a>`,
    )
    .join('');
})();

// ---- 開館日の本棚
(() => {
  const data = window.TEWATASHI;
  const WEEK = '日月火水木金土';
  const DAY = 864e5;
  const $ = (id) => document.getElementById(id);
  const shelf = $('week');
  const page = $('day-page');

  // 見ている人の場所に関係なく、日本時間で数える
  const now = new Date(Date.now() + 9 * 3600e3);
  const hour = now.getUTCHours();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const month = (x) => new Date(x).getUTCMonth() + 1;
  const date = (x) => new Date(x).getUTCDate();
  const weekday = (x) => new Date(x).getUTCDay();
  const iso = (x) => new Date(x).toISOString().slice(0, 10);
  const label = (x) => `${month(x)}月${date(x)}日`;
  const fullLabel = (x) => `${label(x)}（${WEEK[weekday(x)]}）`;
  const isOpen = (x) =>
    !data.closed.includes(iso(x)) && (data.opened.includes(iso(x)) || data.weekly.includes(weekday(x)));
  // x 以降で、いちばん近い開館日。90日先まで探す
  const nextOpen = (x) => {
    for (let i = 0; i < 90; i++) if (isOpen(x + i * DAY)) return fullLabel(x + i * DAY);
    return 'Instagramでお知らせします';
  };

  let week = 0; // 何週先を見ているか
  let selected = null; // 開いている本の番号
  let flip = 0; // めくる動きを毎回やり直すための番号
  let openedFrom = null;

  // 7日ぶんの本。イベントは赤い本で、開館日と重なる日は2冊並ぶ
  const booksOf = (w) => {
    const books = [];
    const start = today + w * 7 * DAY;
    for (let x = start; x < start + 7 * DAY; x += DAY) {
      const base = { full: fullLabel(x), m: month(x), d: date(x), w: WEEK[weekday(x)] };
      const events = data.events.filter((e) => e.date === iso(x));
      if (isOpen(x)) {
        books.push({
          ...base,
          kind: 'open',
          cls: 'bk on',
          height: 100,
          label: '開館',
          head: '図書館が開いています',
          time: '11時から17時まで',
          text: '入館も、本を借りるのも無料です。本を返すのも、この時間にどうぞ。',
        });
      }
      events.forEach((e) =>
        books.push({
          ...base,
          kind: 'event',
          cls: 'bk evt',
          height: 90,
          label: 'イベント',
          short: e.title.length > 8 ? e.title.slice(0, 7) + '…' : e.title,
          head: e.title,
          time: e.time,
          text: e.text,
        }),
      );
      if (!isOpen(x) && !events.length) {
        books.push({
          ...base,
          kind: 'closed',
          cls: weekday(x) % 2 ? 'bk alt' : 'bk',
          height: [58, 66, 60, 62, 56, 64, 62][weekday(x)],
          label: '休み',
          head: '図書館はお休みです',
          time: 'つぎに開くのは ' + nextOpen(x + DAY),
          text: '場所のレンタルは、お休みの日もご相談いただけます。',
        });
      }
    }
    const firstOpen = books.find((b) => b.kind === 'open');
    if (firstOpen) firstOpen.peek = true;
    const last = books.length - 1;
    if (books[last].kind === 'closed' && books[last - 1].kind !== 'closed') books[last].cls += ' lean';
    return books;
  };

  const bookHtml = (b, i) => `
<li class="${b.cls}" style="height: ${b.height}%"><button type="button" class="spn" data-i="${i}" aria-label="${esc(`${b.full} ${b.kind === 'event' ? b.head : b.label}。ページを開く`)}">
${b.peek ? '<img class="peek" src="assets/images/person-calendar.webp" alt="">' : ''}
<span class="mon">${b.m}月</span><span class="num">${b.d}</span><span class="dow">${b.w}</span>
${b.kind === 'open' ? '<span class="hrs"><span class="tcy">11</span>時から<span class="tcy">17</span>時</span>' : ''}
${b.short ? `<span class="ttl">${esc(b.short)}</span>` : ''}
<span class="lbl">${b.label}</span></button></li>`;

  const PAGE = {
    open: {
      cls: '',
      img: '<img class="ch" src="assets/images/person-my-picks.webp" alt="">',
      link: '<a class="btn" href="borrow.html">本の借り方・返し方</a>',
    },
    event: {
      cls: ' evt',
      img: '<img class="ch chH" src="assets/images/person-high-five.webp" alt="">',
      link: '<a class="btn" href="https://ig.me/m/kitanarashino.tewatashi.lib" target="_blank" rel="noopener">メッセージで聞いてみる</a>',
    },
    closed: {
      cls: ' low',
      img: '<img class="ch chL" src="assets/images/person-lying-reader.webp" alt="">',
      link: '<a class="btn" href="rental.html">料金と使えるもの</a>',
    },
  };

  const render = () => {
    const books = booksOf(week);
    const start = today + week * 7 * DAY;
    $('range').textContent = `${label(start)}〜${label(start + 6 * DAY)}`;
    $('week-prev').disabled = week === 0;
    shelf.classList.toggle('dim', selected !== null);
    shelf.innerHTML = books.map(bookHtml).join('');

    page.hidden = selected === null;
    if (selected === null) return;
    const b = books[selected];
    page.className = `obk f${flip % 2}${PAGE[b.kind].cls}`;
    page.setAttribute('aria-label', `${b.full}の予定`);
    $('day-left').innerHTML =
      `<p class="plw">${b.m}月<br>${b.w}曜日</p><p class="pln">${b.d}</p>${PAGE[b.kind].img}`;
    $('day-right').innerHTML =
      `<h3>${esc(b.head)}</h3><p class="day-time">${esc(b.time)}</p><p class="mt-14">${esc(b.text)}</p><div class="day-link">${PAGE[b.kind].link}</div>`;
    $('page-prev').disabled = week === 0 && selected === 0;
  };

  const show = (w, i) => {
    week = w;
    selected = i;
    flip++;
    render();
    // 開いたページが画面からはみ出すときは、収まる位置まで動かす
    if (i !== null) page.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    selected = null;
    render();
    shelf.querySelector(`[data-i="${openedFrom}"]`)?.focus({ preventScroll: true });
  };

  shelf.addEventListener('click', (e) => {
    const book = e.target.closest('.spn');
    if (!book) return;
    openedFrom = Number(book.dataset.i);
    show(week, openedFrom);
    $('page-close').focus({ preventScroll: true });
  });
  $('week-prev').addEventListener('click', () => show(week - 1, null));
  $('week-next').addEventListener('click', () => show(week + 1, null));
  $('page-prev').addEventListener('click', () => {
    if (selected > 0) show(week, selected - 1);
    else show(week - 1, booksOf(week - 1).length - 1);
  });
  $('page-next').addEventListener('click', () => {
    if (selected < booksOf(week).length - 1) show(week, selected + 1);
    else show(week + 1, 0);
  });
  $('page-close').addEventListener('click', close);
  page.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  const openToday = isOpen(today) && hour < 17;
  $('next-label').textContent = !openToday
    ? 'つぎに開くのは'
    : hour < 11
      ? '今日は開館日です'
      : 'いま、開いています';
  $('next-open').textContent = !openToday
    ? nextOpen(today + (hour >= 17 ? DAY : 0))
    : hour < 11
      ? '11時から'
      : '17時まで';
  render();
})();
