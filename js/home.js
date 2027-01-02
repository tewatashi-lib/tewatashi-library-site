// トップと「開館日・イベント」：映像、開館日のカレンダーと本棚、てわたし便り。ページにないものは飛ばす。
// 「てわたしを借りる」では、イベントの紹介の窓だけを使う
const { esc, outside, blocksHtml, newsRow, readNote, writeNote, oneLine, tidy, ASK } = window.TEWATASHI_POST; // js/post.js
// ブラウザに前の js/post.js が残っているあいだも、ページが止まらないようにする
const { keepMerge, linkKey = () => '', withNotices = (days) => days } = window.TEWATASHI_POST;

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

// ---- 公開前の確認用のページ（calendar.html?preview=番号）。管理画面で作ったリンクを知っている人だけが見られる
// item は、読めたら中身、止めたリンクなら null、読めなければ 'error'。まだなら undefined
const CHECK = document.querySelector('#next-label') && document.querySelector('#event-sheet') && new URLSearchParams(location.search).has('preview') ? { item: undefined, started: false } : null;
if (CHECK) {
  document.title = '確認用のページ｜北習志野てわたし図書館';
  if (!document.querySelector('meta[name="robots"]')) document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex">');
}

// ---- てわたし便り。管理画面で公開したもの（js/cms-data.js）を出す。まだないあいだは、js/data.js のもの
const NEWS_MAX = 4; // 目次に並べる数。全部は news.html に並ぶ
const showNews = () => {
  if (!document.querySelector('#news-list')) return;
  const news = window.TEWATASHI_CMS?.news || window.TEWATASHI.news;
  document.querySelector('#news-list').innerHTML = news.slice(0, NEWS_MAX).map(newsRow).join('');
};

// ---- 開館日の本棚
const openMonths = new Set(); // スマホで開いた月。出し直しても、開いたままにする
let drawn; // 出し直すときに、前の「押したとき」の仕事を外す
const showShelf = () => {
  drawn?.abort();
  drawn = new AbortController();
  const { signal } = drawn;
  const data = window.TEWATASHI;
  const WEEK = '日月火水木金土';
  const DAY = 864e5;
  const $ = (id) => document.getElementById(id);
  const onlySheet = !$('next-label'); // 「てわたしを借りる」
  const framed = location.protocol === 'about:'; // 管理画面の中で見ているとき。アドレスがないので、変えられない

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
  // 管理画面で下書きに戻した会と、中止の会（notices）は、カレンダーの更新を待たずに重ねる
  const notices = window.TEWATASHI_CMS?.notices || [];
  const calendar = withNotices(window.TEWATASHI_CALENDAR || {}, notices);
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
  const fileInfoOf = (title) => {
    const name = title.replace(/（/g, '(').replace(/）/g, ')');
    return (window.TEWATASHI_EVENTS || []).find((e) => name.includes(e.match));
  };
  // 管理画面で書いた紹介（js/cms-data.js）があれば、そちらを使う。日にち・時間・名前は、カレンダーのまま。
  // names は同じ会かどうかを比べる名前、base は js/event-data.js の match
  const sameName = (title) => title.normalize('NFKC').toLowerCase().replace(/第\d+回|vol\.?\s*\d+|\s+/g, '');
  const cmsEvents = window.TEWATASHI_CMS?.events || [];
  // 管理画面で作った、まだ出していない会（サイトでは、いつも空）。名前の一部が同じだけの、別の会の紹介は使わない
  const made = new Set(notices.filter((e) => e.made && e.event).map((e) => sameName(e.event.title)));
  if (made.size) Object.values(calendar).forEach((d) => d.events?.forEach((e) => !e.notice?.made && made.delete(sameName(e.title))));
  const fileOf = (title) => {
    const file = fileInfoOf(title);
    return file && made.has(sameName(title)) && sameName(file.match) !== sameName(title) ? undefined : file;
  };
  const merged = new Map();
  const infoOf = (title) => {
    let file = fileOf(title);
    const own = cmsEvents.find((e) => e.names.includes(sameName(title))) || (file && cmsEvents.find((e) => e.base === file.match));
    if (!own) return file;
    if (!own.base) file = undefined; // 名前で見つかった、その会だけの紹介
    if (!merged.has(own)) {
      const dates = {};
      Object.entries(file?.dates || {}).forEach(([day, d]) => d.time && (dates[day] = { time: d.time }));
      Object.entries(own.days).forEach(([day, d]) => {
        dates[day] = { ...dates[day], status: d.status, blocks: d.blocks || [] };
      });
      merged.set(own, { ...file, match: own.id, person: own.person, tone: own.tone, dates, at: own.at, own: own.blocks.length ? own : null });
    }
    return merged.get(own);
  };
  const eventsOf = (x) => [
    ...(calendar[iso(x)]?.events || []).map((e) => {
      const info = infoOf(e.title);
      const theDay = info?.dates?.[iso(x)];
      const first = Boolean(e.managed) && !(info?.at > (e.edited || 0));
      return {
        title: e.title,
        time: e.time ? span(e.time) : theDay?.time || '時間はお問い合わせください',
        status: e.state === 'cancelled' ? '中止になりました' : first ? e.status : theDay?.status,
        state: e.state || '', // サイトでは、中止の会だけ 'cancelled'。管理画面では、下書きの 'draft' も
        notice: e.notice,
        minutes: e.time || null,
        key: e.uid ? linkKey(e.uid) : '', // 記事のアドレスになる
        today: first ? e.today : '', // この日のお知らせ
        managed: e.managed, // 「公開：する」で書いた予定
        edited: e.edited, // カレンダーで最後に直した時刻（秒）
        uid: e.uid, // カレンダーの予定の番号
        series: Boolean(e.series), // くり返しの予定
        from: e.from || '', // くり返しの会で、ほかの日から動かした回の、元の日
        first, // カレンダーの説明を使う。管理画面であとから直していたら、そちらを使う
        note: e.note,
        saved: { status: e.status, today: e.today },
        text: '',
      };
    }),
    ...data.events.filter((e) => e.date === iso(x)),
  ];
  const liveOf = (x) => eventsOf(x).filter((e) => !e.state); // 中止と下書きをのぞく
  const nameOf = (e) => (e.state === 'cancelled' ? `${e.title}（中止）` : e.title);
  // x 以降で、いちばん近い開館日。90日先まで探す
  const nextOpen = (x) => {
    for (let i = 0; i < 90; i++) if (isOpen(x + i * DAY)) return fullLabel(x + i * DAY);
    return 'Instagramでお知らせします';
  };

  // ---- つぎに開くとき
  const minute = hour * 60 + now.getUTCMinutes();
  const [opens, closes] = hoursOf(today);
  const openToday = isOpen(today) && minute < closes;
  if (!onlySheet) $('next-label').textContent = !openToday
    ? 'つぎに開くのは'
    : minute < opens
      ? '今日は開館日です'
      : 'いま、開いています';
  if (!onlySheet) $('next-open').textContent = !openToday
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
  const personOf = (x, n = 0) => {
    const people = PEOPLE[toneOf(x)];
    const title = eventsOf(x)[n]?.title;
    const daily = people[(x / DAY + n) % people.length];
    const name = (title && infoOf(title)?.person) || (daily === 'season' ? seasonOf(x) : daily);
    return name;
  };
  const personHtml = (x, n) => `<img class="person" src="assets/images/person-${esc(personOf(x, n))}.webp" alt="">`;

  // イベントのある日も、参加しない人が入りにくくならないように、開館日にはかならず添える
  const WELCOME = 'イベントに参加しなくても、いつもどおり入れます。本を\u2060読むだけでも、どうぞ。'; // \u2060 は、ここで改行させない印
  const welcomeOf = (x, has = liveOf(x).length) => (isOpen(x) && has ? WELCOME : '');

  // ---- イベントの紹介。ブロックを上から順に並べて、記事にする
  const sheet = $('event-sheet');
  // カレンダーに入らない写真は、文章がカレンダーで直されても残す
  const photosIn = (blocks) => (blocks || []).filter((b) => b.type === 'image' && b.src.startsWith('assets/news/'));
  // その日だけのお知らせ
  const dayBlocks = (x, event) => {
    const own = infoOf(event.title)?.dates?.[iso(x)]?.blocks || [];
    if (!event.first || (own.length && oneLine(own) === tidy(event.today))) return own;
    return [...(event.today ? [{ type: 'note', text: event.today }] : []), ...photosIn(own)];
  };
  // イベントの紹介の中身。オーナーがカレンダーの「説明」欄に書いたものがあれば、それを使う
  const postOf = (event) => {
    const info = infoOf(event.title);
    const ask = [ASK];
    // 管理画面で直すと、カレンダーの説明も同じ文章になる。文章が同じあいだは、写真や太字の入った管理画面のほうを出す
    const same = () => writeNote(info.own.blocks, info.own.buttons) === tidy(event.note);
    if (info?.own && (!(event.first && event.note) || same())) return { own: true, written: true, blocks: info.own.blocks, buttons: info.own.buttons.length ? info.own.buttons : ask };
    // 管理画面で書いたあとに、カレンダーで文章が直された。直された段落だけを取りこみ、写真・動画・リンクなどは残す
    if (info?.own && keepMerge) {
      const { blocks, buttons, kept, unknown } = keepMerge(info.own.blocks, info.own.buttons, event.note);
      return { written: true, blocks, buttons: buttons.length ? buttons : ask, kept, unknown };
    }
    const note = event.note ? readNote(event.note) : null;
    return {
      written: Boolean(note || info?.blocks),
      blocks: note ? [...note.blocks, ...photosIn(info?.own?.blocks)] : info?.blocks || [],
      buttons: note?.buttons.length ? note.buttons : info?.contact ? [info.contact] : ask,
      source: note ? null : info?.source,
    };
  };

  // 紹介の本文
  // 同じイベントの、ほかの日
  const othersOf = (x, event) => {
    const info = infoOf(event.title) || {};
    return allDays.flatMap((day) =>
      eventsOf(day)
        .map((e, i) => ({ day, i, e }))
        .filter(({ e }) => day !== x && !e.state && (info.match ? infoOf(e.title) === info : e.title === event.title)),
    );
  };
  const SOON = ['くわしい内容は、いま準備しています。', '知りたいことがあれば、図書館のInstagramに、メッセージで聞いてください。'];
  const postBody = (x, n) => {
    const event = eventsOf(x)[n];
    const cancelled = event.state === 'cancelled';
    const post = cancelled ? { written: true, blocks: [], buttons: [ASK] } : postOf(event);
    const blocks = cancelled ? [{ type: 'note', text: 'この日の会は、中止になりました。' }] : [
      ...dayBlocks(x, event),
      ...(post.written ? post.blocks : [{ type: 'text', text: event.text || SOON[0] }, { type: 'text', text: SOON[1] }]),
    ];
    const others = othersOf(x, event);
    return `
${blocksHtml(blocks)}
<div class="post-foot">${post.buttons.map((b) => outside(b.url, b.label, 'btn')).join('')}<a class="btn sp-only" href="access.html">行き方を見る</a></div>
${others.length ? `<h3>ほかの日</h3><ul class="post-days">${others.map(({ day, i, e }) => `<li><button type="button" class="ev-link" data-day="${day}" data-n="${i}">${fullLabel(day)}</button>　${esc(e.time)}</li>`).join('')}</ul>` : ''}
${post.source ? `<p class="post-source">${esc(post.source.date)}の${outside(post.source.url, 'Instagramの投稿')}をもとに書きました。<span class="nb">来る前に、最新の投稿も見てください。</span></p>` : ''}`;
  };

  // 窓を開く。上に切り絵、下に中身
  const openSheet = (x, n, body, look = { tone: toneOf(x), person: personHtml(x, n) }) => {
    sheet.className = `sheet tone-${look.tone}`;
    $('sheet-body').innerHTML = `<div class="post-cover">${look.person}</div><article class="post">${body}</article>`;
    if (!sheet.open) {
      // スマホの「戻る」で、窓だけを閉じられるようにする。記事のアドレスから直接来たときは足さない
      if (!CHECK && !framed && !history.state?.sheet && !location.hash.startsWith('#event-')) history.pushState({ sheet: true }, '');
      sheet.showModal();
    }
    $('sheet-body').scrollTop = 0;
  };
  const hallOf = (x, has) =>
    `<p class="post-hall"><b>${isOpen(x) ? `図書館は${span(hoursOf(x))}` : '図書館はお休みです'}</b>${welcomeOf(x, has)}</p>`;

  const openPost = (x, n) => {
    const event = eventsOf(x)[n];
    if (!event) return;
    openSheet(x, n, `
<p class="post-date">${fullLabel(x)}　<span class="nb">${esc(event.time)}</span></p>
<h2 id="sheet-title">${esc(infoOf(event.title)?.title || event.title)}</h2>
${hallOf(x)}${postBody(x, n)}`);
    // 記事ごとにアドレスを持たせて、そのまま送れるようにする。「てわたしを借りる」の # は、画面の切り替えに使うので変えない
    if (!onlySheet && !framed) history.replaceState(history.state, '', `#event-${event.from || iso(x)}-${event.key || n + 1}`);
  };
  // アドレスの最後の部分から、どの予定かを探す。前のアドレスの番号（その日の何番目か）でも開ける
  const placeOf = (x, name) => {
    if (/^\d{1,2}$/.test(name)) {
      const order = eventsOf(x).map((_, n) => ({ x, n }));
      // 下げた会があっても、残った会の番号がずれないようにする
      notices.filter((e) => e.day === iso(x) && !e.event).sort((a, b) => a.n - b.n).forEach((e) => order.splice(e.n, 0, null));
      return order[Number(name) - 1];
    }
    const at = (day, test = () => true) => eventsOf(day).findIndex((e) => e.key === name && test(e));
    const on = (day, test) => (day !== undefined && at(day, test) >= 0 ? { x: day, n: at(day, test) } : null);
    const find = (test) => on(allDays.find((day) => at(day, test) >= 0), test);
    // その日の会、その日から動いた回、その日へ動いてきた回の順に探す
    const here = on(x, (e) => !e.from) || find((e) => e.from === iso(x)) || on(x);
    if (here) return here;
    if (notices.some((e) => e.day === iso(x) && linkKey(e.uid) === name)) return null;
    // 日にちが変わった会は、新しい日を出す。くり返しの会の、ちがう回は開かない
    return find((e) => !e.series);
  };
  const openLink = (x, name) => {
    const place = placeOf(x, name);
    if (place) openPost(place.x, place.n);
    else openGone(x);
  };
  const openGone = (x) => openSheet(x, 0, `
<h2 id="sheet-title">${x < today ? 'この会の日は、過ぎました' : 'この会は、いま載せていません'}</h2>
<p>${x < today ? '' : '日にちが変わったか、準備をしているところです。'}これからのイベントは、「開館日・イベント」で見られます。</p>
<div class="post-foot">${outside(ASK.url, ASK.label, 'btn')}</div>`);

  // 管理画面（admin/）が、いま出ている内容を知るための入口。サイトでは使わない
  // カレンダーに、いま入っている内容
  const calendarOf = (e) => ({ uid: e.uid || '', calendar: { status: e.saved?.status || '', today: e.saved?.today || '', note: e.note || '' } });
  window.TEWATASHI_PAGE = {
    sameName,
    baseOf: (title) => fileOf(title)?.match || '', // 名前から見つかる、js/event-data.js の紹介
    countOf: (x) => eventsOf(x).length,
    eventOf: (x, n) => {
      const event = eventsOf(x)[n];
      const file = fileOf(event.title);
      const info = infoOf(event.title);
      const others = othersOf(x, event);
      // 同じ日に、同じ紹介を使う会がもう1つあるか。othersOf は、ほかの日だけを見る
      const twin = eventsOf(x).some((e, i) => i !== n && !e.state && (info?.match ? infoOf(e.title) === info : e.title === event.title));
      // 書き始めの内容。カレンダーの説明が出ている日は、それを入れておく
      const dates = { ...info?.dates };
      [{ day: x, e: event }, ...others].forEach(({ day, e }) => {
        if (e.first) dates[iso(day)] = { status: e.saved.status, blocks: dayBlocks(day, e) }; // 「中止になりました」は、空きの言葉ではないので入れない
      });
      return {
        x, n, day: iso(x), date: fullLabel(x), time: event.time, minutes: event.minutes, key: event.key, from: event.from || '', state: event.state, notice: event.notice, name: event.title, heading: info?.title || event.title, hall: hallOf(x),
        managed: Boolean(event.managed), first: event.first, edited: event.edited || 0, ...calendarOf(event), base: file?.match || '', person: personOf(x, n), tone: toneOf(x), fixed: { person: info?.person || '', tone: info?.tone || '' },
        post: postOf(event), dates, twin, others: others.map(({ day, i, e }) => ({ day: iso(day), n: i, key: e.key, from: e.from || '', date: fullLabel(day), time: e.time, minutes: e.minutes, name: e.title, managed: Boolean(e.managed), first: e.first, edited: e.edited || 0, ...calendarOf(e) })),
      };
    },
    open: (day, name) => openLink(Date.parse(day), name), // 予定のアドレスを開いたときと、同じ窓を出す
    // 一覧（これから130日）に出ない日の下書きも探せるようにする
    placeOfNotice: (id) => {
      const notice = notices.find((e) => e.id === id);
      const x = notice && Date.parse(notice.day);
      const n = notice ? eventsOf(x).findIndex((e) => e.notice?.id === id) : -1;
      return n < 0 ? null : { x, n };
    },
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
    const place = button.dataset.key && placeOf(x, button.dataset.key); // 「てわたしを借りる」から
    if (place) openPost(place.x, place.n);
    else if (button.dataset.n) openPost(x, Number(button.dataset.n));
    else openDay(x);
  }, { signal });
  // 記事の外側を押しても閉じる
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  }, { signal });
  sheet.addEventListener('close', () => {
    sheet.querySelectorAll('iframe').forEach((e) => e.remove()); // 窓を閉じたら、動画も止める
    if (history.state?.sheet) history.back();
    else if (location.hash.startsWith('#event-')) history.replaceState(null, '', location.pathname + location.search);
  }, { signal });
  window.addEventListener('popstate', () => {
    if (sheet.open && !history.state?.sheet) sheet.close();
  }, { signal });
  $('sheet-close').addEventListener('click', () => sheet.close(), { signal });

  const openFromHash = () => {
    const link = location.hash.match(/^#event-(\d{4}-\d\d-\d\d)-(\w+)$/);
    const x = link ? Date.parse(link[1]) : NaN;
    if (Number.isNaN(x)) return;
    openLink(x, link[2]);
  };
  window.addEventListener('hashchange', openFromHash, { signal });
  // 公開前の確認用。サイトに出したときと、同じ窓で見せる
  const openCheck = () => {
    const { item } = CHECK;
    const x = item?.day ? Date.parse(item.day) : today;
    const notice = (title, text) => openSheet(today, 0, `<h2 id="sheet-title">${title}</h2><p>${text}</p>`, { tone: 'plain', person: '<img class="person" src="assets/images/person-message.webp" alt="">' });
    if (item === undefined) return notice('確認用のページを開いています', '');
    if (item === 'error') return notice('読みこめませんでした', '通信を確かめて、開き直してください。');
    if (!item?.day) return notice('このリンクは、いま使えません', '確認が終わったか、アドレスが変わったようです。');
    const at = new Date(item.at * 1000 + 9 * 3600e3); // 日本の時刻
    // いまサイトに出ている、同じ会。出ていれば「公開前」とは言わない
    const same = allDays.flatMap((day) => eventsOf(day).map((e) => ({ day, e }))).filter(({ e }) => !e.state && (infoOf(e.title)?.title || e.title) === item.title);
    const shown = same.some(({ day, e }) => day === x && (!item.key || e.key === item.key)), others = same.filter(({ day }) => day !== x);
    openSheet(x, 0, `
<p class="art-check">${shown ? '確認用のページです。いまサイトに出ている内容とは、ちがうことがあります。' : '公開前の確認用のページです。内容は変わることがあります。'}<span class="nb">（${at.getUTCMonth() + 1}月${at.getUTCDate()}日 ${clock(at.getUTCHours() * 60 + at.getUTCMinutes())}の内容）</span></p>
<p class="post-date">${fullLabel(x)}　<span class="nb">${esc(item.time)}</span></p>
<h2 id="sheet-title">${esc(item.title)}</h2>
${hallOf(x, true)}
${blocksHtml([...item.today, ...(item.blocks.length ? item.blocks : SOON.map((text) => ({ type: 'text', text })))])}
<div class="post-foot">${(item.buttons.length ? item.buttons : [ASK]).map((b) => outside(b.url, b.label, 'btn')).join('')}<a class="btn sp-only" href="access.html">行き方を見る</a></div>
${others.length ? `<h3>ほかの日</h3><ul class="post-days">${others.map(({ day, e }) => `<li>${fullLabel(day)}　${esc(e.time)}</li>`).join('')}</ul>` : ''}`, { tone: item.tone, person: `<img class="person" src="assets/images/person-${esc(item.person)}.webp" alt="">` });
  };
  if (!CHECK) openFromHash();
  else if (CHECK.started) { // カレンダーが新しくなって、出し直したとき
    CHECK.draw = openCheck;
    if (CHECK.item && sheet.open) openCheck();
  }
  else {
    Object.assign(CHECK, { started: true, draw: openCheck });
    openCheck();
    Promise.resolve(window.TEWATASHI_PREVIEW?.(new URLSearchParams(location.search).get('preview')))
      .then((item) => { CHECK.item = item || null; }, () => { CHECK.item = 'error'; })
      .then(() => CHECK.draw());
  }
  if (onlySheet) return;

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
      liveOf(x).map((e) => {
        const time = minutesOf(e.time);
        return time ? [time, 'vac-busy'] : [hoursOf(x), 'vac-hold'];
      });
    const firstOpen = (from, to) => {
      for (let x = Math.max(from, today); x <= to; x += DAY) if (isOpen(x)) return x;
      return null;
    };

    // つぎに開く日を、はじめから選んでおく。今日の開館が終わっていたら、明日から探す
    // スマホの窓を開いているときに出し直したら、その日のまま
    const popup = $('day-sheet');
    let picked = popup.open ? Number(popup.dataset.picked) : firstOpen(openToday ? today : today + DAY, today + 90 * DAY) ?? today;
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
          books: booksOf(x),
          label: `${fullLabel(x)} ${x < today ? '終わった日' : [isOpen(x) ? `開館 ${span(hoursOf(x))}` : 'お休み', ...eventsOf(x).map(nameOf)].join('。')}`,
        }),
        onPick: (x) => {
          picked = x;
          draw();
          if (narrow.matches) openPopup();
        },
      });
      detail($('open-detail'));
      if (popup.open) detail($('day-detail'));
    };

    // スマホでは、日にちを押すと、その日の予定が窓で出る。カレンダーの下には並べない（css/style.css の .day-sheet）
    const narrow = window.matchMedia('(max-width: 860px)');
    const openPopup = () => {
      popup.dataset.picked = picked;
      detail($('day-detail'));
      // 「戻る」で、窓だけを閉じられるようにする
      history.pushState({ day: true }, '');
      popup.showModal();
      popup.scrollTop = 0;
    };
    popup.addEventListener('click', (e) => {
      if (e.target === popup) popup.close();
    }, { signal });
    $('day-close').addEventListener('click', () => popup.close(), { signal });
    popup.addEventListener('close', () => {
      if (history.state?.day) history.back();
      grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }, { signal });
    window.addEventListener('popstate', () => {
      if (popup.open && !history.state?.day && !history.state?.sheet) popup.close();
    }, { signal });

    const detail = (box) => {
      const x = picked;
      const open = isOpen(x);
      const title = el('h3', '', fullLabel(x));
      title.append(el('span', `vac-tag${open ? '' : ' is-off'}`, open ? '開館' : 'お休み'));

      const big = el('div', 'vac-big');
      big.setAttribute('aria-hidden', 'true');
      const books = shelf(booksOf(x));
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
      const more = el('a', 'btn', open ? '本の借り方・返し方' : '空いている日を見る');
      // スマホでは、見ていた日を予約の画面へ引きつぐ（js/rental.js）
      more.href = open ? 'borrow.html' : `rental.html${narrow.matches ? `?day=${iso(x)}` : ''}#vacancy`;
      box.replaceChildren(
        title,
        big,
        open
          ? rows('図書館', [row(span(hoursOf(x)), '入館も、本を借りるのも無料です'), ...(welcomeOf(x) ? [el('p', 'vac-welcome', WELCOME)] : [])])
          : rows('つぎに開くのは', [row(nextOpen(x + DAY))]),
        ...(events.length ? [rows('イベント', events)] : []),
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
    $('open-prev').addEventListener('click', () => move(-1), { signal });
    $('open-next').addEventListener('click', () => move(1), { signal });
    draw();
  };

  if (!document.body.classList.contains('page-calendar')) {
    topMonth();
    return;
  }
  // スマホでは、ページのはじめに、トップと同じ1か月のカレンダーを出す（パソコンでは css で隠す）
  if ($('open-grid') && window.TEWATASHI_MONTH) topMonth();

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
        titles: !events.length ? [`${clock(hours[0])}から${clock(hours[1])}`] : events.length > 2 ? [nameOf(events[0]), `ほか${events.length - 1}つ`] : events.map(nameOf),
        list: events,
        x,
      };
    });

  // 押すと、そのイベントの紹介が開くボタン
  const eventButton = (x, e, n) =>
    `<button type="button" class="ev-open" aria-haspopup="dialog" data-day="${x}" data-n="${n}"><b>${esc(e.title)}</b><span>${esc(e.time)}${e.status ? `<em>${esc(e.status)}</em>` : ''}</span></button>`;

  // 棚板に書くイベントの時間。「14時15分〜15時45分」を「14:15〜15:45」に縮める
  const timeHtml = (time) => {
    const t = time.match(/^(\d+)時(?:(\d+)分)?〜(\d+)時(?:(\d+)分)?/);
    return t ? `<i>${t[1]}:${(t[2] || '0').padStart(2, '0')}〜</i><i>${t[3]}:${(t[4] || '0').padStart(2, '0')}</i>` : '<i>時間は</i><i>確認中</i>';
  };
  const bookHtml = (b) => `
<li class="${b.cls}"><button type="button" class="spn" aria-haspopup="dialog" data-day="${b.x}" aria-label="${esc(`${b.full} ${[b.label, ...b.list.map((e) => `${nameOf(e)} ${e.time}`)].join('、')}`)}">
<span class="title">${b.titles.map((t) => `<span>${t.split(/(\d+)/).map((c, k) => (k % 2 ? `<span class="tcy">${c}</span>` : esc(c))).join('')}</span>`).join('')}</span><span class="call"><span class="call-day"><b>${b.m}/${b.d}</b>${b.w}</span>${b.list.slice(0, 2).map((e) => `<small>${timeHtml(e.time)}</small>`).join('')}</span></button></li>`;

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
  $('week-prev').addEventListener('click', () => move(-1), { signal });
  $('week-next').addEventListener('click', () => move(1), { signal });
  render();

  // ---- つぎの開館日の時間と、その日のイベント
  const nextDay = openToday ? today : allDays.find((x) => x > today && isOpen(x));
  if (nextDay !== undefined) {
    $('next-hours').textContent = `${span(hoursOf(nextDay))}　入館無料`;
    // スマホの見出しの下に出す、1行の案内
    if ($('next-line')) $('next-line').textContent = `${openToday ? '今日は' : `つぎは ${fullLabel(nextDay)}`} ${span(hoursOf(nextDay))}`;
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
  // スマホでは、はじめの月だけ開いておき、つぎの月からはたたむ（css/style.css の .is-folded）。管理画面の中では、たたまない
  const folds = window.parent === window;
  $('event-list').innerHTML =
    months
      .map(
        ({ m, days }, i) => `
<section class="ev-month${folds && i && !openMonths.has(m) ? ' is-folded' : ''}" data-month="${m}"><h3>${m}月</h3>${folds && i ? `<button type="button" class="ev-fold" aria-expanded="${openMonths.has(m)}"><span>${m}月のイベント</span><span>${days.reduce((n, d) => n + d.events.length, 0)}件</span></button>` : ''}<ul>${days
          .map(
            ({ x, events }) => `
<li><p class="ev-date" aria-label="${fullLabel(x)}"><b>${date(x)}</b>${WEEK[weekday(x)]}</p><div>${events
              .map((e, n) => eventButton(x, e, n))
              .join('')}</div></li>`,
          )
          .join('')}</ul></section>`,
      )
      .join('') || '<p>いまのところ、決まっているイベントはありません。</p>';
  $('event-list').querySelectorAll('.ev-fold').forEach((button) =>
    button.addEventListener('click', () => {
      const box = button.closest('.ev-month');
      const folded = box.classList.toggle('is-folded');
      button.setAttribute('aria-expanded', String(!folded));
      openMonths[folded ? 'delete' : 'add'](Number(box.dataset.month));
    }),
  );
};

// 書き出しずみの内容で、すぐに出す。そのあとに公開したものがあれば、出し直す（js/live.js と js/calendar-fresh.js）
const showAll = () => {
  showNews();
  showShelf();
};
showAll();
[window.TEWATASHI_LIVE, window.TEWATASHI_CALENDAR_LIVE].forEach((live) => live?.then((changed) => changed && showAll()));
