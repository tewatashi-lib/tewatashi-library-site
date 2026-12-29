// トップと「開館日・イベント」：映像、開館日のカレンダーと本棚、最近のてわたし。ページにないものは飛ばす
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- 映像：見えているあいだだけ、音なしで流す。動きを減らす設定の人には自動で流さない
(() => {
  const film = document.querySelector('.film video');
  if (!film) return;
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

// ---- 最近のてわたし：縦書きの目次。年月は漢数字にする
(() => {
  const kan = (n) => String(n).replace(/\d/g, (d) => '〇一二三四五六七八九'[d]);
  const when = (d) => {
    const [y, m] = d.split('-').map(Number);
    return `${kan(y)}年${m < 10 ? kan(m) : `十${m > 10 ? kan(m - 10) : ''}`}月`;
  };
  // 縦書きの中の1〜2けたの数字は、横に寝かせず立てる
  const tate = (s) => esc(s).replace(/(^|[^\d#])(\d{1,2})(?![\d;])/g, '$1<span class="toc-num">$2</span>');
  document.querySelector('#news-list').innerHTML = window.TEWATASHI.news
    .map(
      (n) => `
<li><a href="${esc(n.url)}" target="_blank" rel="noopener"><span class="toc-text"><span class="toc-title">${tate(n.title)}</span><span class="toc-sub">${tate(n.text)}</span></span>${n.date ? `<span class="toc-date">${when(n.date)}</span>` : ''}</a></li>`,
    )
    .join('');
})();

// ---- 開館日の本棚
(() => {
  const data = window.TEWATASHI;
  const WEEK = '日月火水木金土';
  const DAY = 864e5;
  const $ = (id) => document.getElementById(id);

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
  // Googleカレンダーから取りこんだ日は、その内容を使う。取りこみのない日は data.js の曜日で決める
  const calendar = window.TEWATASHI_CALENDAR || {};
  const isOpen = (x) => {
    if (data.closed.includes(iso(x))) return false;
    if (data.opened.includes(iso(x))) return true;
    const day = calendar[iso(x)];
    return day ? Boolean(day.open) : data.weekly.includes(weekday(x));
  };
  const hoursOf = (x) => calendar[iso(x)]?.open || [660, 1020];
  // 0時からの分の数を「13時30分」の形にする
  const clock = (m) => `${Math.floor(m / 60)}時${m % 60 ? `${m % 60}分` : ''}`;
  const span = ([a, b]) => `${clock(a)}〜${clock(b)}`;
  // イベントの紹介（js/event-data.js）を、予定名から探す
  const infoOf = (title) => {
    const name = title.replace(/（/g, '(').replace(/）/g, ')');
    return (window.TEWATASHI_EVENTS || []).find((e) => name.includes(e.match));
  };
  const eventsOf = (x) => [
    ...(calendar[iso(x)]?.events || []).map((e) => {
      const theDay = infoOf(e.title)?.dates?.[iso(x)];
      return {
        title: e.title,
        time: theDay?.time || (e.time ? span(e.time) : '時間はお問い合わせください'),
        status: theDay?.status,
        note: e.note,
        text: '',
      };
    }),
    ...data.events.filter((e) => e.date === iso(x)),
  ];
  // x 以降で、いちばん近い開館日。90日先まで探す
  const nextOpen = (x) => {
    for (let i = 0; i < 90; i++) if (isOpen(x + i * DAY)) return fullLabel(x + i * DAY);
    return 'Instagramでお知らせします';
  };

  // ---- つぎに開くとき
  const minute = hour * 60 + now.getUTCMinutes();
  const [opens, closes] = hoursOf(today);
  const openToday = isOpen(today) && minute < closes;
  $('next-label').textContent = !openToday
    ? 'つぎに開くのは'
    : minute < opens
      ? '今日は開館日です'
      : 'いま、開いています';
  $('next-open').textContent = !openToday
    ? nextOpen(today + (minute >= closes ? DAY : 0))
    : minute < opens
      ? `${clock(opens)}から`
      : `${clock(closes)}まで`;

  const AHEAD = 129; // 何日先まで並べるか。カレンダーの取りこみと同じ長さ
  const allDays = Array.from({ length: AHEAD }, (_, i) => today + i * DAY);
  const bookDays = allDays.filter((x) => isOpen(x) || eventsOf(x).length);

  // 本の色はイベントごとに決める。同じイベントは、いつも同じ色
  const eventDays = bookDays.filter((x) => eventsOf(x).length);
  const keyOf = (x) => x && eventsOf(x)[0]?.title.split(/[(（]/)[0].trim();
  const tones = {};
  // 色が決めてあるイベント（絵の色が背景にまざるのを防ぐ）
  eventDays.forEach((x) => {
    const tone = infoOf(eventsOf(x)[0].title)?.tone;
    if (tone) tones[keyOf(x)] = tone;
  });
  let recent = ['blue', 'yellow', 'red']; // 左ほど、しばらく使っていない色
  eventDays.forEach((x, i) => {
    const key = keyOf(x);
    const beside = [tones[keyOf(eventDays[i - 1])], tones[keyOf(eventDays[i + 1])]];
    tones[key] ||= recent.find((c) => !beside.includes(c)) || recent[0];
    recent = [...recent.filter((c) => c !== tones[key]), tones[key]];
  });

  // 開いたページと記事の絵。背景の色ごとに、色がまざって見えなくならない切り絵を選んである。
  // 日付で選ぶので、日によって変わり、同じ日はいつ見ても同じ絵になる。
  // js/event-data.js に person が書いてあるイベントは、その絵を使う
  const PEOPLE = {
    red: ['high-five', 'map', 'raise-hand', 'message'],
    blue: ['read-together', 'receive', 'lying-reader', 'two-readers'],
    yellow: ['my-picks', 'passing-by', 'receive', 'read-together'],
    // イベントのない日。season は、その日の季節の絵になる。
    // 10枚で、season は5つおき。こうすると、火曜と金曜の開館日に同じ絵が続かない
    plain: ['standing-reader', 'shelving', 'reach-up', 'resting', 'season', 'behind-shelf', 'push-books', 'carry-books', 'lying-reader', 'season'],
  };
  // 春は3〜5月、夏は6〜8月、秋は9〜11月、冬は12〜2月
  const seasonOf = (x) => ['winter', 'spring', 'summer', 'autumn'][Math.floor((month(x) % 12) / 3)];
  const toneOf = (x) => tones[keyOf(x)] || 'plain';
  const personHtml = (x, n = 0) => {
    const people = PEOPLE[toneOf(x)];
    const title = eventsOf(x)[n]?.title;
    const daily = people[(x / DAY + n) % people.length];
    const name = (title && infoOf(title)?.person) || (daily === 'season' ? seasonOf(x) : daily);
    return `<img class="person" src="assets/images/person-${esc(name)}.webp" alt="">`;
  };

  // イベントのある日も、参加しない人が入りにくくならないように、開館日にはかならず添える
  const WELCOME = 'イベントに参加しなくても、いつもどおり入れます。本を\u2060読むだけでも、どうぞ。'; // \u2060 は、ここで改行させない印
  const welcomeOf = (x) => (isOpen(x) && eventsOf(x).length ? WELCOME : '');

  // ---- イベントの紹介。ブロックを上から順に並べて、記事にする
  const sheet = $('event-sheet');
  // Instagramに飛ぶリンクには、カメラのマークを付ける
  const INSTA = /^https?:\/\/(www\.)?(instagram\.com|ig\.me)\//;
  const MARK = '<svg class="insta-mark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"></rect><circle cx="12" cy="12" r="4.2"></circle><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"></circle></svg>';
  const outside = (url, label, cls = '') =>
    `<a${cls && ` class="${cls}"`} href="${esc(url)}" target="_blank" rel="noopener">${INSTA.test(url) ? MARK : ''}${esc(label)}</a>`;
  // 文章の中の **太字** と [リンク](https://…)
  const rich = (text) =>
    esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const BLOCK = {
    text: (b) => `<p>${rich(b.text).replace(/\n/g, '<br>')}</p>`,
    h: (b) => `<h3>${esc(b.text)}</h3>`,
    list: (b) => `<ul>${b.items.map((t) => `<li>${rich(t)}</li>`).join('')}</ul>`,
    facts: (b) => `<dl>${b.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${rich(v)}</dd></div>`).join('')}</dl>`,
    note: (b) => `<p class="post-note">${rich(b.text)}</p>`,
    image: (b) =>
      `<figure><img src="${esc(b.src)}" alt="${esc(b.alt || '')}">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`,
  };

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
      const fact = line.match(/^([^：:。、「」]{1,12}?)\s*[：:]\s*(.+)$/);
      if (fact && !/\d$|https?$/.test(fact[1])) {
        if (/^https?:\/\/\S+$/.test(fact[2])) return void buttons.push({ label: fact[1], url: fact[2] });
        return add('facts', [fact[1], linked(fact[2])]);
      }
      add('text', linked(line));
    });
    return { blocks, buttons };
  };
  // イベントの紹介の中身。オーナーがカレンダーの「説明」欄に書いたものがあれば、それを使う
  const postOf = (event) => {
    const info = infoOf(event.title);
    const note = event.note ? readNote(event.note) : null;
    return {
      written: Boolean(note || info?.blocks),
      blocks: note?.blocks || info?.blocks || [],
      buttons: note?.buttons.length ? note.buttons : info?.contact ? [info.contact] : [{ label: 'Instagramで聞いてみる', url: 'https://ig.me/m/kitanarashino.tewatashi.lib' }],
      source: note ? null : info?.source,
    };
  };

  // 紹介の本文
  const postBody = (x, n) => {
    const event = eventsOf(x)[n];
    const info = infoOf(event.title) || {};
    const post = postOf(event);
    const blocks = [
      ...(info.dates?.[iso(x)]?.blocks || []),
      ...(post.written ? post.blocks : [
        { type: 'text', text: event.text || 'くわしい内容は、いま準備しています。' },
        { type: 'text', text: '知りたいことがあれば、図書館のInstagramに、メッセージで聞いてください。' },
      ]),
    ];
    // 同じイベントの、ほかの日
    const others = allDays.flatMap((day) =>
      eventsOf(day)
        .map((e, i) => ({ day, i, e }))
        .filter(({ e }) => day !== x && (info.match ? infoOf(e.title) === info : e.title === event.title)),
    );
    return `
${blocks.map((b) => BLOCK[b.type]?.(b) || '').join('')}
<div class="post-foot">${post.buttons.map((b) => outside(b.url, b.label, 'btn')).join('')}</div>
${others.length ? `<h3>ほかの日</h3><ul class="post-days">${others.map(({ day, i, e }) => `<li><button type="button" class="ev-link" data-day="${day}" data-n="${i}">${fullLabel(day)}</button>　${esc(e.time)}</li>`).join('')}</ul>` : ''}
${post.source ? `<p class="post-source">${esc(post.source.date)}の${outside(post.source.url, 'Instagramの投稿')}をもとに書きました。<span class="nb">来る前に、最新の投稿も見てください。</span></p>` : ''}`;
  };

  // 窓を開く。上に切り絵、下に中身
  const openSheet = (x, n, body) => {
    sheet.className = `sheet tone-${toneOf(x)}`;
    $('sheet-body').innerHTML = `<div class="post-cover">${personHtml(x, n)}</div><article class="post">${body}</article>`;
    if (!sheet.open) {
      // スマホの「戻る」で、窓だけを閉じられるようにする。記事のアドレスから直接来たときは足さない
      if (!history.state?.sheet && !location.hash.startsWith('#event-')) history.pushState({ sheet: true }, '');
      sheet.showModal();
    }
    $('sheet-body').scrollTop = 0;
  };
  const hallOf = (x) =>
    `<p class="post-hall"><b>${isOpen(x) ? `図書館は${span(hoursOf(x))}` : '図書館はお休みです'}</b>${welcomeOf(x)}</p>`;

  const openPost = (x, n) => {
    const event = eventsOf(x)[n];
    if (!event) return;
    openSheet(x, n, `
<p class="post-date">${fullLabel(x)}　<span class="nb">${esc(event.time)}</span></p>
<h2 id="sheet-title">${esc(infoOf(event.title)?.title || event.title)}</h2>
${hallOf(x)}${postBody(x, n)}`);
    // 記事ごとにアドレスを持たせて、そのまま送れるようにする
    history.replaceState(history.state, '', `#event-${iso(x)}-${n + 1}`);
  };

  // 本を押したとき。イベントが1つの日は、その紹介をすぐに開く
  const openDay = (x) => {
    const events = eventsOf(x);
    if (events.length === 1) return openPost(x, 0);
    const title = `<h2 id="sheet-title">${fullLabel(x)}</h2>${hallOf(x)}`;
    if (!events.length) {
      return openSheet(x, 0, `${title}
<h3>本を読みに、どうぞ</h3>
<p>この日のイベントはありません。入館も、本を借りるのも無料です。本を返すのも、この時間にどうぞ。</p>
<div class="post-foot"><a class="btn" href="borrow.html">本の借り方・返し方</a></div>`);
    }
    // 2つ以上ある日は、名前を並べて、押したものだけをその場で広げる
    openSheet(x, 0, title + events.map((e, n) => `
<details class="post-ev" name="post-ev"><summary><b>${esc(infoOf(e.title)?.title || e.title)}</b><span>${esc(e.time)}${e.status ? `<em>${esc(e.status)}</em>` : ''}</span></summary>${postBody(x, n)}</details>`).join(''));
    // 広げたイベントに合わせて、上の絵も変える
    $('sheet-body').querySelectorAll('details').forEach((d, n) =>
      d.addEventListener('toggle', () => {
        if (d.open) $('sheet-body').querySelector('.post-cover').innerHTML = personHtml(x, n);
      }),
    );
  };

  document.addEventListener('click', (click) => {
    const button = click.target.closest('[data-day]');
    if (!button) return;
    const x = Number(button.dataset.day);
    if (button.dataset.n) openPost(x, Number(button.dataset.n));
    else openDay(x);
  });
  // 記事の外側を押しても閉じる
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
  sheet.addEventListener('close', () => {
    if (history.state?.sheet) history.back();
    else if (location.hash.startsWith('#event-')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('popstate', () => {
    if (sheet.open && !history.state?.sheet) sheet.close();
  });
  $('sheet-close').addEventListener('click', () => sheet.close());

  const openFromHash = () => {
    const link = location.hash.match(/^#event-(\d{4}-\d\d-\d\d)-(\d+)$/);
    if (link) openPost(Date.parse(link[1]), Number(link[2]) - 1);
  };
  window.addEventListener('hashchange', openFromHash);
  openFromHash();

  // ---- トップ：1か月の開館日。「てわたしを借りる」の空いている日と同じ本棚（js/month-shelf.js）
  const topMonth = () => {
    const { el, place, shelf, board, render } = window.TEWATASHI_MONTH;
    const Y = now.getUTCFullYear();
    const grid = $('open-grid');
    const firstOf = (n) => Date.UTC(Y, n, 1);
    const lastOf = (n) => Date.UTC(Y, n + 1, 0);
    // 「11時〜15時30分」の形の文字を、0時からの分の数にする
    const minutesOf = (text) => {
      const t = text.match(/^(\d+)時(?:(\d+)分)?〜(\d+)時(?:(\d+)分)?/);
      return t && [t[1] * 60 + Number(t[2] || 0), t[3] * 60 + Number(t[4] || 0)];
    };
    // 時間の決まっていないイベントは、開館時間に黄色い本を立てる
    const booksOf = (x) =>
      eventsOf(x).map((e) => {
        const time = minutesOf(e.time);
        return time ? [time, 'vac-busy'] : [hoursOf(x), 'vac-hold'];
      });
    // イベントのほかに入っている予約。イベントの分は、取りこむときに rent から外してある
    const bookingsOf = (x) => {
      const events = eventsOf(x).map((e) => minutesOf(e.time));
      const isEvent = ([a, b]) => events.some((t) => (t ? a < t[1] && b > t[0] : a === 0 && b === 1440));
      const day = calendar[iso(x)];
      return [
        ...(day?.rent || []).map((time) => ({ time, name: '予約あり' })),
        ...(day?.hold || []).filter((time) => !isEvent(time)).map((time) => ({ time, name: '仮予約' })),
      ]
        .sort((p, q) => p.time[0] - q.time[0])
        .map((b) => ({ ...b, when: b.time[0] === 0 && b.time[1] === 1440 ? '時間は確認中' : span(b.time) }));
    };
    const shelfOf = (x) => [...bookingsOf(x).map((b) => [b.time, 'vac-rent']), ...booksOf(x)];
    const firstOpen = (from, to) => {
      for (let x = Math.max(from, today); x <= to; x += DAY) if (isOpen(x)) return x;
      return null;
    };

    // つぎに開く日を、はじめから選んでおく。今日の開館が終わっていたら、明日から探す
    let picked = firstOpen(openToday ? today : today + DAY, today + 90 * DAY) ?? today;
    const thisMonth = now.getUTCMonth();
    const monthOf = (x) => (new Date(x).getUTCFullYear() - Y) * 12 + new Date(x).getUTCMonth();
    let shown = monthOf(picked);
    // 予定を月末まで取りこんである月まで見せる
    const until = Date.parse(Object.keys(calendar).sort().pop() || iso(today));
    let end = shown;
    while (lastOf(end + 1) <= until) end++;

    const draw = () => {
      const first = firstOf(shown);
      $('open-month').textContent = `${new Date(first).getUTCFullYear()}年${month(first)}月`;
      $('open-prev').disabled = shown === thisMonth;
      $('open-next').disabled = shown === end;
      render(grid, {
        first,
        today,
        picked,
        dayOf: (x) => ({
          library: isOpen(x),
          tag: isOpen(x) ? '開館' : '',
          books: shelfOf(x),
          label: `${fullLabel(x)} ${x < today ? '終わった日' : [isOpen(x) ? `開館 ${span(hoursOf(x))}` : 'お休み', ...eventsOf(x).map((e) => e.title), ...bookingsOf(x).map((b) => `${b.name} ${b.when}`)].join('。')}`,
        }),
        onPick: (x) => {
          picked = x;
          draw();
        },
      });
      detail();
    };

    const detail = () => {
      const x = picked;
      const open = isOpen(x);
      const title = el('h3', '', fullLabel(x));
      title.append(el('span', `vac-tag${open ? '' : ' is-off'}`, open ? '開館' : 'お休み'));

      const big = el('div', 'vac-big');
      big.setAttribute('aria-hidden', 'true');
      const books = shelf(shelfOf(x));
      if (open) books.prepend(place(el('span', 'vac-hours'), ...hoursOf(x)));
      big.append(books, board(120));

      const rows = (name, items) => {
        const box = el('div', 'vac-rows');
        box.append(el('h4', '', name), ...items);
        return box;
      };
      const row = (main, sub, right) => {
        const line = el('p');
        const left = el('span');
        left.append(main);
        if (sub) left.append(el('small', '', sub));
        line.append(left);
        if (right) line.append(el('b', '', right));
        return line;
      };
      const events = eventsOf(x).map((e, n) => {
        // 押すと、このページのまま紹介が開く
        const link = el('button', 'ev-link', e.title);
        link.type = 'button';
        link.setAttribute('aria-haspopup', 'dialog');
        link.dataset.day = x;
        link.dataset.n = n;
        const line = row(link, e.time, e.status);
        if (e.status) line.className = 'is-busy';
        return line;
      });
      const bookings = bookingsOf(x).map((b) => {
        const line = row(b.when, '', b.name);
        line.className = 'is-rent';
        return line;
      });
      const more = el('a', 'btn', open ? '本の借り方・返し方' : '空いている日を見る');
      more.href = open ? 'borrow.html' : 'rental.html#vacancy';
      $('open-detail').replaceChildren(
        title,
        big,
        open
          ? rows('図書館', [row(span(hoursOf(x)), '入館も、本を借りるのも無料です'), ...(welcomeOf(x) ? [el('p', 'vac-welcome', WELCOME)] : [])])
          : rows('つぎに開くのは', [row(nextOpen(x + DAY))]),
        ...(events.length ? [rows('イベント', events)] : []),
        ...(bookings.length ? [rows('てわたしを借りる予約', bookings)] : []),
        ...(open ? [] : [el('p', 'm-0', 'お休みの日も、てわたしを借りられます。ご相談ください。')]),
        more,
      );
    };

    const move = (n) => {
      shown += n;
      const from = Math.max(firstOf(shown), today);
      picked = firstOpen(from, lastOf(shown)) ?? from;
      draw();
    };
    $('open-prev').addEventListener('click', () => move(-1));
    $('open-next').addEventListener('click', () => move(1));
    draw();
  };

  if (!document.body.classList.contains('page-calendar')) {
    topMonth();
    return;
  }

  // ---- 「開館日・イベント」の本棚
  const shelf = $('week');
  let week = 0; // 何週先を見ているか

  // お休みの日を並べず、開く日だけを8冊ずつ並べる
  const PER = 8;
  const hasNext = (w) => (w + 1) * PER < bookDays.length;

  const booksOf = (w) =>
    bookDays.slice(w * PER, (w + 1) * PER).map((x) => {
      const events = eventsOf(x);
      const open = isOpen(x);
      const hours = hoursOf(x);
      return {
        full: fullLabel(x),
        m: month(x),
        d: date(x),
        w: WEEK[weekday(x)],
        cls: `bk tone-${events.length ? tones[keyOf(x)] : 'plain'}`,
        label: open ? '開館' : 'イベント',
        titles: !events.length ? [`${clock(hours[0])}から${clock(hours[1])}`] : events.length > 2 ? [events[0].title, `ほか${events.length - 1}つ`] : events.map((e) => e.title),
        list: events,
        x,
      };
    });

  // 押すと、そのイベントの紹介が開くボタン
  const eventButton = (x, e, n) =>
    `<button type="button" class="ev-open" aria-haspopup="dialog" data-day="${x}" data-n="${n}"><b>${esc(e.title)}</b><span>${esc(e.time)}${e.status ? `<em>${esc(e.status)}</em>` : ''}</span></button>`;

  const bookHtml = (b) => `
<li class="${b.cls}"><button type="button" class="spn" aria-haspopup="dialog" data-day="${b.x}" aria-label="${esc(`${b.full} ${[b.label, ...b.list.map((e) => e.title)].join('、')}`)}">
<span class="title">${b.titles.map((t) => `<span>${t.split(/(\d+)/).map((c, k) => (k % 2 ? `<span class="tcy">${c}</span>` : esc(c))).join('')}</span>`).join('')}</span><span class="call"><b>${b.m}/${b.d}</b>${b.w}</span></button></li>`;

  const render = () => {
    const books = booksOf(week);
    const shown = bookDays.slice(week * PER, (week + 1) * PER);
    const from = week ? bookDays[week * PER - 1] : today;
    const to = shown[shown.length - 1] ?? today;
    // いつもなら開いている曜日のお休みは、来てしまう人がいるので言葉で知らせる
    const off = allDays.filter((x) => x >= from && x <= to && data.weekly.includes(weekday(x)) && !isOpen(x));
    $('range').textContent = shown.length ? `${label(shown[0])}〜${label(to)}` : '';
    $('days-closed').innerHTML = off
      .map((x, i) => `<span class="nb">${fullLabel(x)}${i < off.length - 1 ? '、' : 'はお休みです。'}</span>`)
      .join('');
    $('week-next').disabled = !hasNext(week);
    $('week-prev').disabled = week === 0;
    shelf.innerHTML = books.map(bookHtml).join('');
  };
  const move = (n) => {
    week += n;
    render();
  };
  $('week-prev').addEventListener('click', () => move(-1));
  $('week-next').addEventListener('click', () => move(1));
  render();

  // ---- つぎの開館日の時間と、その日のイベント
  const nextDay = openToday ? today : allDays.find((x) => x > today && isOpen(x));
  if (nextDay !== undefined) {
    $('next-hours').textContent = `${span(hoursOf(nextDay))}　入館無料`;
    const events = eventsOf(nextDay);
    $('next-events').hidden = !events.length;
    $('next-events').innerHTML =
      `<h2>この日のイベント</h2><ul>${events.map((e, n) => `<li>${eventButton(nextDay, e, n)}</li>`).join('')}</ul><p class="next-welcome">${welcomeOf(nextDay)}</p>`;
  }

  // ---- これからのイベント：月ごとに、1日1行
  const months = [];
  allDays.forEach((x) => {
    const events = eventsOf(x);
    if (!events.length) return;
    if (months[months.length - 1]?.m !== month(x)) months.push({ m: month(x), days: [] });
    months[months.length - 1].days.push({ x, events });
  });
  $('event-list').innerHTML =
    months
      .map(
        ({ m, days }) => `
<section class="ev-month"><h3>${m}月</h3><ul>${days
          .map(
            ({ x, events }) => `
<li><p class="ev-date" aria-label="${fullLabel(x)}"><b>${date(x)}</b>${WEEK[weekday(x)]}</p><div>${events
              .map((e, n) => eventButton(x, e, n))
              .join('')}</div></li>`,
          )
          .join('')}</ul></section>`,
      )
      .join('') || '<p>いまのところ、決まっているイベントはありません。</p>';
})();
