"""Работа с каналом через GitHub Actions. Дополнительные библиотеки не нужны.

python3 channel.py news   собирает последние посты канала в news.json для приложения
python3 channel.py post   публикует в канал мету недели (нужен секрет BOT_TOKEN)
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser

CHANNEL = "cybersport_deadl0ck"
STATS = os.environ.get("STATS_API", "https://api.deadlock-api.com")
TG = os.environ.get("TG_API", "https://api.telegram.org")
WEB = os.environ.get("TG_WEB", "https://t.me")
MIN_MATCHES = 1000


def fetch(url, data=None):
    headers = {"User-Agent": "DeadlockNewsChannel/1.0"}
    if data is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(data).encode()
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=40) as r:
                return r.read().decode()
        except urllib.error.HTTPError as e:
            # Публикацию не повторяем: иначе пост может выйти дважды
            if data is not None or attempt == 2 or (e.code < 500 and e.code != 429):
                raise
        except OSError:
            if data is not None or attempt == 2:
                raise
        time.sleep(5 * (attempt + 1))


class Posts(HTMLParser):
    """Разбирает открытую веб-страницу канала."""

    def __init__(self):
        super().__init__()
        self.posts, self.depth = [], 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        css = (a.get("class") or "").split()
        if a.get("data-post", "").lower().startswith(CHANNEL.lower() + "/"):
            self.posts.append({"id": int(a["data-post"].split("/")[1]), "text": "", "date": "", "photo": ""})
        if not self.posts:
            return
        post = self.posts[-1]
        if tag == "br" and self.depth:
            post["text"] += "\n"
        if tag == "div" and self.depth:
            self.depth += 1
        elif tag == "div" and "tgme_widget_message_text" in css and not post["text"]:
            self.depth = 1
        if "tgme_widget_message_photo_wrap" in css and not post["photo"]:
            found = re.search(r"url\(['\"]?(https://[^'\")]+)", a.get("style") or "")
            post["photo"] = found.group(1) if found else ""
        if tag == "time" and a.get("datetime"):
            post["date"] = a["datetime"]

    def handle_endtag(self, tag):
        if tag == "div" and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if self.depth:
            self.posts[-1]["text"] += data


def news():
    parser = Posts()
    parser.feed(fetch(f"{WEB}/s/{CHANNEL}"))
    posts = [p for p in parser.posts if p["date"] and p["text"].strip()]
    for p in posts:
        lines = [s.strip() for s in p["text"].splitlines() if s.strip() and s.strip() != "Deadlock • News"]
        p["text"] = " ".join(lines)[:220]
    posts = sorted((p for p in posts if p["text"]), key=lambda p: -p["id"])[:8]
    if not posts:
        sys.exit("Посты не найдены: Telegram мог изменить страницу. news.json не тронут.")
    try:
        with open("news.json", encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}

    def key(items):
        return [(p["id"], p["text"]) for p in items]
    # Ссылки на картинки со временем меняются, поэтому раз в сутки обновляем файл в любом случае
    if key(old.get("posts", [])) == key(posts) and time.time() - old.get("updated", 0) < 86400:
        return print("Новых постов нет")
    with open("news.json", "w", encoding="utf-8") as f:
        json.dump({"updated": int(time.time()), "posts": posts}, f, ensure_ascii=False, indent=1)
    print("Сохранено постов:", len(posts))


def hero_stats(start, end=None):
    url = f"{STATS}/v1/analytics/hero-stats?min_unix_timestamp={start}" + (f"&max_unix_timestamp={end}" if end else "")
    return {r["hero_id"]: r for r in json.loads(fetch(url)) if r["matches"] >= MIN_MATCHES}


def weekly_text():
    names = {h["id"]: h["name"] for h in json.loads(fetch(f"{STATS}/v1/assets/heroes?only_active=true"))}
    week = (int(time.time()) // 86400 - 7) * 86400
    now, old = hero_stats(week), hero_stats(week - 7 * 86400, week - 1)
    rows = []
    for hid, r in now.items():
        if hid in names and hid in old:
            wr, before = 100 * r["wins"] / r["matches"], 100 * old[hid]["wins"] / old[hid]["matches"]
            rows.append((html.escape(names[hid]), wr, wr - before))
    if len(rows) < 10:
        sys.exit("Слишком мало данных, пост не публикую.")

    def num(n, sign=False):
        return (f"{n:+.1f}" if sign else f"{n:.1f}").replace(".", ",").replace("-", "−")
    best = sorted(rows, key=lambda x: -x[1])[:5]
    moved = sorted(rows, key=lambda x: -x[2])
    up, down = [x for x in moved[:3] if x[2] > 0], [x for x in moved[:-4:-1] if x[2] < 0]
    text = "🏆 <b>МЕТА НЕДЕЛИ В DEADLOCK</b>\n\nЧаще всех побеждают:\n"
    text += "\n".join(f"{n}. <b>{name}</b>: {num(wr)}%" for n, (name, wr, _) in enumerate(best, 1))
    if up:
        text += "\n\n📈 Выросли за неделю:\n" + "\n".join(f"{name}: {num(d, True)}" for name, _, d in up)
    if down:
        text += "\n\n📉 Просели:\n" + "\n".join(f"{name}: {num(d, True)}" for name, _, d in down)
    return text + f'\n\nКто ваш герой недели? 👇\n\n<a href="https://t.me/{CHANNEL}">Deadlock • News</a>'


def post():
    token = os.environ.get("BOT_TOKEN", "").strip()
    if not token:
        sys.exit("Нет секрета BOT_TOKEN: Settings, Secrets and variables, Actions.")
    text = weekly_text()
    try:
        fetch(f"{TG}/bot{token}/sendMessage", {"chat_id": "@" + CHANNEL, "text": text, "parse_mode": "HTML",
                                              "link_preview_options": {"is_disabled": True}})
    except urllib.error.HTTPError as e:
        sys.exit(f"Telegram отказал: {e.read().decode()[:300]}. Бот должен быть администратором канала.")
    print("Опубликовано")


if __name__ == "__main__":
    {"news": news, "post": post}[sys.argv[1]]()
