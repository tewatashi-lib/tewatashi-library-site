"""てわたしのGoogleカレンダー（公開）を読み、js/calendar-data.js を作り直す。

お客さんの名前を載せないための決まり：
- 予定名を出すのは、頭に「【イベント】」と付いた予定だけ。「説明」欄も、この予定のものだけを使う
- 印がなくても、図書館の日にあって、名前を知っている会（js/event-data.js の match と、下の KNOWN）は出す
- 「さま・様・さん」の入ったかっこは消す
- ほかの予定は、予約の入っている時間だけを出す
"""
import html
import json
import re
import sys
import unicodedata
import urllib.request
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from dateutil.rrule import rrulestr

URL = "https://calendar.google.com/calendar/ical/p2oun943nrm6ou4m2naldssl7g%40group.calendar.google.com/public/basic.ics"
OUT = Path(__file__).resolve().parent.parent / "js" / "calendar-data.js"
EVENT_DATA = OUT.with_name("event-data.js")
JST = ZoneInfo("Asia/Tokyo")
DAYS = 130  # 3か月後の月末まで入る長さ

CLOSED = re.compile(r"お休み|休館|閉館")
OPEN = re.compile(r"open ?day|[解開]放", re.I)
HIDDEN = re.compile(r"不在")  # 場所の予約ではない、内輪のメモ
HOLD = re.compile(r"仮[)）]|[(（]仮|仮予約")
PRIVATE = re.compile(r"貸出|貸切|貸し|調律|仮|さま|様|さん")
MARK = re.compile(r"^\s*[【\[［]\s*イベント\s*[】\]］]\s*")
KNOWN = ["彩り文字体験会", "こころのほけんしつ", "本好きたちのtea time"]  # 紹介はまだないが、前から続いている会
NAMED = re.compile(r"[(（][^()（）]*(?:さま|様|さん)[^()（）]*[)）]")
CLOCK = re.compile(r"(\d{1,2}):(\d{2})\s*[-〜~]\s*(\d{1,2}):(\d{2})")

# 「説明」欄の「イベント時間：14:15〜15:45」と「貸出時間：10:30〜13:30」。サイトの紹介文には出さない
_T = r"(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分)?)"
OPENLY = re.compile(r"^[ \t・]*公開[ \t]*:[ \t]*(.*)$", re.M)  # 「公開：する」。ほかの言葉なら、公開しない
STATUS = re.compile(r"^[ \t・]*空き[ \t]*:[ \t]*(.*)$", re.M)
TODAY = re.compile(r"^[ \t・]*この日のお知らせ[ \t]*[:：][ \t]*(.*)$", re.M)
PERSONAL = re.compile(r"個人\s*(?:貸切|貸し切り|貸出|貸し出し|予約|利用)")  # 「予約あり（個人）」と出す。名前は出さない
LESSON = re.compile(r"^[ \t・]*お教室[ \t]*:[ \t]*(はい|いいえ)[ \t]*$", re.M)  # 「お教室：はい」なら、「予約あり（お教室）」と出す
NAMELESS = re.compile(r"\s*(?:個人)?(?:貸切|貸し切り|貸出|仮予約)\s*")  # 会の名前ではないので、「公開：する」でも出さない
LABELED = re.compile(rf"^[ \t・]*(イベント時間|貸出時間)[ \t:]*{_T}\s*(?:[-〜~ー–]|から)\s*{_T}.*$", re.M)

# 1日に何回かある会の「イベント時間：①10:00〜10:40 ②10:50〜11:30」。紹介文にも残す（js/post.js の settingOf と同じ）
SPAN = re.compile(rf"{_T}\s*(?:[-〜~ー–]|から)\s*{_T}")


def flat_line(line):
    """全角と半角をそろえる。①は「1」になって時刻とくっつくので、先に外す"""
    return unicodedata.normalize("NFKC", re.sub(r"[\u2460-\u2473]", " ", line))


def many_times(line):
    """2回分より多い「イベント時間」の行なら、はじめの回の始まりから、終わりの回の終わりまで"""
    line = flat_line(line)
    if not re.match(r"[ \t・]*イベント時間[ \t:]", line):
        return None
    spans = [[int(h1) * 60 + int(a1 or b1 or 0), int(h2) * 60 + int(a2 or b2 or 0)] for h1, a1, b1, h2, a2, b2 in SPAN.findall(line)]
    if len(spans) < 2 or any(not a < b <= 1440 for a, b in spans):
        return None
    return [min(a for a, _ in spans), max(b for _, b in spans)]


def labeled_times(note):
    """「説明」欄に書いた時間を {"イベント時間": [分, 分]} の形で返す"""
    out = {}
    for m in LABELED.finditer(unicodedata.normalize("NFKC", note)):
        name, h1, a1, b1, h2, a2, b2 = m.groups()
        span = [int(h1) * 60 + int(a1 or b1 or 0), int(h2) * 60 + int(a2 or b2 or 0)]
        if span[0] < span[1] <= 1440:
            out[name] = span
    for line in note.splitlines():
        if many_times(line):
            out["イベント時間"] = many_times(line)
    return out


def read_note(note):
    """「説明」欄を、サイトの設定になる行と、紹介文に分ける。設定の行は、紹介文にも、つぎの回にも残さない"""
    flat = unicodedata.normalize("NFKC", note)
    openly = OPENLY.search(flat)
    out = {"times": labeled_times(note), "public": None, "status": None, "today": "", "lesson": False}
    settings = [LABELED, LESSON]
    lesson = LESSON.search(flat)
    out["lesson"] = bool(lesson) and lesson.group(1) == "はい"
    if openly:  # 新しい書き方のとき
        settings += [OPENLY, STATUS, TODAY]
        out["public"] = bool(re.fullmatch(r"する|はい|ok|可", openly.group(1).strip(), re.I))
        status = STATUS.search(flat)
        if status:
            out["status"] = next((s for s in ("満席", "残りわずか") if status.group(1).strip() == s), "")
        today = TODAY.search(note)
        out["today"] = today.group(1).strip() if today else ""
    lines = [x for x in note.splitlines() if many_times(x) or not any(s.match(unicodedata.normalize("NFKC", x)) for s in settings)]
    out["note"] = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return out


def is_event(e):
    """名前と説明を出してよい予定か。「公開」の行があれば、【イベント】の印より先に見る"""
    return bool(MARK.match(e["title"])) if e["public"] is None else e["public"]


def parse_time(params, value):
    """日本時間の日時と、終日かどうかを返す"""
    if len(value) == 8:
        return datetime.strptime(value, "%Y%m%d"), True
    if value.endswith("Z"):
        t = datetime.strptime(value, "%Y%m%dT%H%M%SZ").replace(tzinfo=ZoneInfo("UTC"))
    else:
        zone = re.search(r"TZID=([^;:]+)", params)
        t = datetime.strptime(value, "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(zone.group(1)) if zone else JST)
    return t.astimezone(JST).replace(tzinfo=None), False


def plain(text):
    """カレンダーの「説明」欄を、ふつうの文章にする。Googleが付けるHTMLの印は外す"""
    text = re.sub(r"\\[nN]", "\n", text)
    text = re.sub(r"\\(.)", r"\1", text)
    if re.search(r"</?(?:a|b|i|u|p|br|div|span|ul|ol|li|html-blob)\b[^>]*>", text, re.I):
        # 文字にリンクが付いているときは、アドレスを残す
        def link(m):
            url, label = html.unescape(m.group(1)), re.sub(r"<[^>]+>", "", m.group(2)).strip()
            return url if not label or html.unescape(label) in url or url in html.unescape(label) else f"{label}：{url}"

        text = re.sub(r"<a\b[^>]*?href=[\"']([^\"']+)[\"'][^>]*>(.*?)</a>", link, text, flags=re.I | re.S)
        text = re.sub(r"<li\b[^>]*>", "\n・", text, flags=re.I)
        text = re.sub(r"<br\s*/?>|</?(?:p|div|ul|ol)\b[^>]*>", "\n", text, flags=re.I)
        text = re.sub(r"</?[a-z][^>]*>", "", text, flags=re.I)
        text = html.unescape(text)
    lines = [re.sub(r"[ \t\xa0]+", " ", line).strip(" 　") for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def same_name(title):
    """同じ会かどうかを比べるための名前。全角と半角、空白、「第3回」のちがいは無視する"""
    title = unicodedata.normalize("NFKC", title).lower()
    return re.sub(r"第\d+回|vol\.?\s*\d+|\s+", "", title)


def read_events(ics):
    ics = re.sub(r"\r?\n[ \t]", "", ics)
    for block in re.findall(r"BEGIN:VEVENT(.*?)END:VEVENT", ics, re.S):
        block = re.sub(r"BEGIN:VALARM.*?END:VALARM", "", block, flags=re.S)
        props = re.findall(r"^([A-Z-]+)((?:;[^:\r\n]*)?):(.*?)\r?$", block, re.M)
        get = lambda k: next(((p, v) for n, p, v in props if n == k), None)
        if (get("STATUS") or ("", ""))[1] == "CANCELLED":
            cancelled = True
        else:
            cancelled = False
        start, all_day = parse_time(*get("DTSTART"))
        end = parse_time(*get("DTEND"))[0] if get("DTEND") else start + timedelta(days=1 if all_day else 0)
        title = re.sub(r"\\n", " ", (get("SUMMARY") or ("", ""))[1])
        yield {
            "uid": get("UID")[1],
            "start": start,
            "end": end,
            "all_day": all_day,
            "title": re.sub(r"\\(.)", r"\1", title),
            **read_note(plain((get("DESCRIPTION") or ("", ""))[1])),
            "edited": int(parse_time(*(get("LAST-MODIFIED") or get("DTSTAMP")))[0].replace(tzinfo=JST).timestamp()) if get("LAST-MODIFIED") or get("DTSTAMP") else 0,
            "rrule": (get("RRULE") or ("", ""))[1],
            "replaces": parse_time(*get("RECURRENCE-ID"))[0] if get("RECURRENCE-ID") else None,
            "exdates": [parse_time(p, v)[0] for n, p, vs in props if n == "EXDATE" for v in vs.split(",")],
            "cancelled": cancelled,
        }


def expand(events, first, last):
    """くり返しの予定を1回ずつに広げる。個別に変えた回は、変えたあとの予定を使う"""
    replaced = {(e["uid"], e["replaces"]) for e in events if e["replaces"]}
    lo, hi = datetime.combine(first, time()), datetime.combine(last, time.max)
    for e in events:
        if e["cancelled"]:
            continue
        length = e["end"] - e["start"]
        starts = [e["start"]]
        if e["rrule"]:
            rule = e["rrule"]
            until = re.search(r"UNTIL=([0-9TZ]+)", rule)
            if until:
                u, whole = parse_time("", until.group(1))
                u = u + timedelta(days=1, seconds=-1) if whole else u
                rule = rule.replace(until.group(0), "UNTIL=" + u.strftime("%Y%m%dT%H%M%S"))
            starts = rrulestr(rule, dtstart=e["start"]).between(lo - length, hi, inc=True)
            starts = [s for s in starts if s not in e["exdates"] and (e["uid"], s) not in replaced]
        for s in starts:
            if s <= hi and (s + length > lo):
                yield {**e, "start": s, "end": s + length}


def public_title(title, marked=None):
    marked = bool(MARK.match(title)) if marked is None else marked
    title = MARK.sub("", title)
    title = NAMED.sub("", title)
    title = CLOCK.sub("", title)
    title = re.sub(r"イベント時間|^\s*\d{1,2}\s*-\s*\d{1,2}時|午前中$|午後$", "", title)
    title = re.sub(r"[(（]\s*[)）]", "", title)
    title = re.sub(r"\s+", " ", title).strip(" 　・、")
    return None if not title or NAMELESS.fullmatch(title) or (PRIVATE.search(title) and not marked) else title


def past_notes(events):
    """会の名前ごとに、「説明」欄が書いてある回を古い順に並べる"""
    notes = {}
    for e in sorted(events, key=lambda e: e["start"]):
        title = is_event(e) and public_title(e["title"], True)
        if title and e["note"] and not e["cancelled"]:
            notes.setdefault(same_name(title), []).append((e["start"], e["note"]))
    return notes


def note_for(e, title, notes):
    """説明が空なら、同じ会の前の回の説明を使う。前になければ、いちばん近い先の回のもの"""
    if is_event(e) and e["note"]:
        return e["note"]
    written = notes.get(same_name(title), [])
    before = [note for start, note in written if start <= e["start"]]
    return before[-1] if before else written[0][1] if written else ""


def merge(spans):
    out = []
    for a, b in sorted(spans):
        if out and a < out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def build(ics, today, known=()):
    last = today + timedelta(days=DAYS - 1)
    events = list(read_events(ics))
    notes = past_notes(events)
    known = [same_name(k) for k in [*KNOWN, *known]]
    items = list(expand(events, today, last))
    days = {}
    for n in range(DAYS):
        d = today + timedelta(days=n)
        lo, hi = datetime.combine(d, time()), datetime.combine(d + timedelta(days=1), time())
        todays = sorted((e for e in items if e["start"] < hi and e["end"] > lo), key=lambda e: (e["start"], e["title"]))
        minutes = lambda e: [max(0, int((e["start"] - lo).total_seconds() // 60)), min(1440, int((e["end"] - lo).total_seconds() // 60))]

        # 場所を使う時間。「貸出時間」が書いてあれば、予定の枠より広いほうに合わせる
        def used(e):
            a, b = minutes(e)
            lent = e["times"].get("貸出時間")
            if not lent:
                return [a, b]
            return lent if e["all_day"] else [min(a, lent[0]), max(b, lent[1])]

        closed = any(CLOSED.search(e["title"]) for e in todays)
        hours = [minutes(e) for e in todays if OPEN.search(e["title"]) and not CLOSED.search(e["title"])]
        rentals = [e for e in todays if not (CLOSED.search(e["title"]) or OPEN.search(e["title"]) or HIDDEN.search(e["title"]))]
        day = {}
        if hours and not closed:
            day["open"] = hours[0]
        if closed:
            day["closed"] = True
        for key, group in (
            ("busy", [e for e in rentals if not HOLD.search(e["title"])]),
            ("hold", [e for e in rentals if HOLD.search(e["title"])]),
        ):
            if group:
                day[key] = merge(used(e) for e in group)
        shown = []
        named = {}  # 予約の順番 → day["events"] の何番目か
        for n, e in enumerate(rentals):
            title = None if e["public"] is False else public_title(e["title"], is_event(e))
            usual = (hours or closed) and title and any(k in same_name(title) for k in known)
            if not title or not (is_event(e) or usual):
                continue
            clock = CLOCK.search(e["title"])
            span = None if e["all_day"] else minutes(e)
            if clock:
                a, b, c, f = map(int, clock.groups())
                span = [a * 60 + b, c * 60 + f]
            if e["public"] and (not e["all_day"] or "貸出時間" in e["times"]):
                span = used(e)
            span = e["times"].get("イベント時間", span)
            # uid は、管理画面が同じ予定を見つけるためと、記事のアドレスのため。edited は、管理画面と、あとから直したほうを出すため
            event = {"title": title, "time": span, "uid": e["uid"], "edited": e["edited"]}
            if e["public"]:
                event["managed"] = True
                if e["status"] is not None:
                    event["status"] = e["status"]
                if e["today"]:
                    event["today"] = e["today"]
            note = note_for(e, title, notes)
            if note:
                event["note"] = note
            # くり返しの予定。ちがう回を開かないようにするため
            if e["rrule"] or e["replaces"]:
                event["series"] = True
            # くり返しの予定で、ほかの日から動かした回の、元の日。前の日のアドレスから、新しい日を開くため
            if e["replaces"] and e["replaces"].date() != e["start"].date():
                event["from"] = e["replaces"].date().isoformat()
            shown.append(event)
            named[n] = len(shown) - 1
        if shown:
            day["events"] = shown
        # 「公開：しない」の予定。名前は出さず、番号と時間と、直した時刻だけ。管理画面が、下書きの予定の日時が変わったことに気づくため
        # 名前が「貸切」のまま「公開：する」になったもの（asked）と、くり返しの予定で、ほかの日から動かした回の元の日（from）も知らせる
        kept = [
            {
                "uid": e["uid"],
                "time": minutes(e),
                "edited": e["edited"],
                **({"asked": True} if e["public"] else {}),
                **({"from": e["replaces"].date().isoformat()} if e["replaces"] and e["replaces"].date() != e["start"].date() else {}),
            }
            for e in rentals
            if e["public"] is False or (e["public"] and not public_title(e["title"], True))
        ]
        if kept:
            day["kept"] = kept
        # 「てわたしを借りる」で、予約を1件ずつ見せるため。名前を出せない予約は、時間だけにする
        uses = []
        for n, e in enumerate(rentals):
            if HOLD.search(e["title"]):
                continue
            use = {"time": used(e)}
            if n in named:
                use["event"] = named[n]
            if e["lesson"]:
                use["lesson"] = True
            elif PERSONAL.search(unicodedata.normalize("NFKC", e["title"])):
                use["personal"] = True
            uses.append(use)
        if any(len(u) > 1 for u in uses):
            day["uses"] = sorted(uses, key=lambda u: u["time"])
        days[d.isoformat()] = day
    if not any("open" in d for d in days.values()):
        raise SystemExit("開館日が1日も見つかりません。カレンダーの書き方が変わっていないか確認してください")
    return days


def main():
    if len(sys.argv) > 1:
        ics = Path(sys.argv[1]).read_text(encoding="utf-8")
    else:
        with urllib.request.urlopen(URL, timeout=30) as r:
            ics = r.read().decode("utf-8")
    known = re.findall(r"^\s*(?:\{\s*)?match: '([^']+)'", EVENT_DATA.read_text(encoding="utf-8"), re.M)
    days = build(ics, datetime.now(JST).date(), known)
    lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in days.items())
    OUT.write_text(
        "// Googleカレンダーから自動で作られます。手で直しても、次の更新で消えます（tools/update_calendar.py）\n"
        "// 時刻は、0時からの分の数です\n"
        f"window.TEWATASHI_CALENDAR = {{\n{lines}\n}};\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
