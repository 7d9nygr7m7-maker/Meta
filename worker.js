// Посредник для кнопки «Отправить в Telegram». Токен хранится в секрете BOT_TOKEN, в код его не вписывайте.
const CHANNEL = "https://t.me/cybersport_deadl0ck";
const SITE = "https://7d9nygr7m7-maker.github.io";
const API = "https://api.telegram.org";
const text = new TextEncoder();
const captions = {
  ru: {changes: "📈 Как изменилась мета Deadlock за неделю", tiers: "🏆 Тир-лист героев Deadlock", recap: "🎉 Мои итоги в Deadlock", match: "⚔️ Матч в Deadlock", duel: "🥊 Кто сильнее в Deadlock?", player: "📊 Статистика игрока в Deadlock", meta: "📈 Вся мета", own: "📊 Узнать свою статистику"},
  uk: {changes: "📈 Як змінилася мета Deadlock за тиждень", tiers: "🏆 Тір-ліст героїв Deadlock", recap: "🎉 Мої підсумки в Deadlock", match: "⚔️ Матч у Deadlock", duel: "🥊 Хто сильніший у Deadlock?", player: "📊 Статистика гравця в Deadlock", meta: "📈 Уся мета", own: "📊 Дізнатися свою статистику"},
  en: {changes: "📈 How the Deadlock meta moved this week", tiers: "🏆 Deadlock hero tier list", recap: "🎉 My Deadlock recap", match: "⚔️ A Deadlock match", duel: "🥊 Who is stronger in Deadlock?", player: "📊 Deadlock player stats", meta: "📈 See the meta", own: "📊 Check your stats"}
};
// Рейтинг хранит только номер в Telegram и номер Steam. Ранг и винрейт приложение берёт из открытой базы
async function board(db, user, action, account) {
  if (!db) return {error: "no_db"};
  await db.prepare("CREATE TABLE IF NOT EXISTS players (tg INTEGER PRIMARY KEY, account INTEGER NOT NULL, joined INTEGER NOT NULL)").run();
  if (action === "join") {
    if (!Number.isInteger(account) || account <= 0 || account > 4294967295) return {error: "bad_account"};
    await db.prepare("INSERT INTO players (tg, account, joined) VALUES (?1, ?2, ?3) ON CONFLICT(tg) DO UPDATE SET account = ?2").bind(user.id, account, Math.floor(Date.now() / 1000)).run();
  } else if (action === "leave") await db.prepare("DELETE FROM players WHERE tg = ?1").bind(user.id).run();
  const [mine, all] = await Promise.all([db.prepare("SELECT account FROM players WHERE tg = ?1").bind(user.id).first(), db.prepare("SELECT DISTINCT account FROM players ORDER BY joined LIMIT 500").all()]);
  return {me: mine ? mine.account : null, ids: all.results.map(r => r.account)};
}
// Посещения: одна строка на человека в день. Храним номер в Telegram, язык и открывал ли он приложение
const VISITS = "CREATE TABLE IF NOT EXISTS visits (day INTEGER NOT NULL, tg INTEGER NOT NULL, lang TEXT, app INTEGER NOT NULL, PRIMARY KEY (day, tg))";
const kyivDay = () => Date.parse(new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Kiev", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date())) / 864e5;
async function touch(db, user, app) {
  if (!db) return;
  try {
    await db.prepare(VISITS).run();
    await db.prepare("INSERT INTO visits (day, tg, lang, app) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(day, tg) DO UPDATE SET app = MAX(app, ?4)").bind(kyivDay(), user.id, String(user.language_code || "").slice(0, 2), app ? 1 : 0).run();
  } catch (e) { console.error(e.message); }
}
async function stats(db) {
  if (!db) return "База не подключена: добавьте привязку DB.";
  await db.prepare(VISITS).run();
  const d = kyivDay(), one = (sql, ...a) => db.prepare(sql).bind(...a).first().then(x => x.n);
  const period = from => one("SELECT COUNT(DISTINCT tg) AS n FROM visits WHERE day >= ?1", from), fresh = from => one("SELECT COUNT(*) AS n FROM (SELECT MIN(day) AS f FROM visits GROUP BY tg) WHERE f >= ?1", from);
  const [all, app, today, before, week, month, newDay, newWeek, back, langs, board] = await Promise.all([period(0), one("SELECT COUNT(DISTINCT tg) AS n FROM visits WHERE app = ?1", 1), period(d), one("SELECT COUNT(*) AS n FROM visits WHERE day = ?1", d - 1), period(d - 6), period(d - 29), fresh(d), fresh(d - 6),
    one("SELECT COUNT(*) AS n FROM (SELECT tg FROM visits GROUP BY tg HAVING COUNT(*) >= ?1)", 2), db.prepare("SELECT lang, COUNT(DISTINCT tg) AS n FROM visits GROUP BY lang ORDER BY n DESC LIMIT 4").all(), one("SELECT COUNT(*) AS n FROM players WHERE tg > ?1", 0).catch(() => 0)]);
  return `📊 Статистика бота\n\n👥 Всего уникальных: ${all}\n🎮 Открывали приложение: ${app}\n🔁 Заходили в разные дни: ${back}\n🏆 В рейтинге канала: ${board}\n\nСегодня: ${today}, из них новых ${newDay}\nВчера: ${before}\nЗа 7 дней: ${week}, из них новых ${newWeek}\nЗа 30 дней: ${month}\n\nЯзыки: ${langs.results.map(x => `${x.lang || "?"} ${x.n}`).join(", ") || "пока нет"}`;
}
/* ---------- Разбор после каждой игры ---------- */
const DATA = "https://api.deadlock-api.com";
const say = {
  ru: {win: "Победа на {}", loss: "Поражение на {}", min: "мин", best: "⭐ MVP матча", head: "Против игр уровня Eternus на этом герое:", at: "у топов {}", better: "лучше {}% их игр", total: "В среднем ваш результат лучше, чем {}% игр топов.", strong: "💪 Сильнее всего: {}", weak: "🎯 Подтянуть: {}", few: "мало смертей", many: "много смертей", none: "Данных по топам на этом герое пока мало, поэтому сравнения нет.", open: "🔎 Полный разбор", stop: "Отключить разборы: /stop",
    on: "🔔 Готово! После каждой игры я пришлю разбор и сравнение с топ-игроками на вашем герое.\n\nОбычно он приходит через 10–20 минут после матча. Отключить: /stop", example: "Вот как это выглядит на вашей последней игре:", off: "🔕 Разборы отключены. Включить снова можно в профиле в приложении.",
    names: ["Души в минуту", "Урон в минуту", "Урон строениям в минуту", "Убийства и помощь", "Смерти", "Добито", "Точность"],
    tips: ["между драками забирайте волны и лагеря.", "чаще наносите урон в драках, не ждите идеального момента.", "после выигранной драки сразу бейте строения.", "держитесь ближе к команде и приходите в драки.", "проверяйте карту, прежде чем идти вперёд.", "забирайте больше крипов на линии и в лесу.", "стреляйте короткими очередями с удобной дистанции."]},
  uk: {win: "Перемога на {}", loss: "Поразка на {}", min: "хв", best: "⭐ MVP матчу", head: "Проти ігор рівня Eternus на цьому герої:", at: "у топів {}", better: "краще за {}% їхніх ігор", total: "У середньому ваш результат кращий за {}% ігор топів.", strong: "💪 Найсильніше: {}", weak: "🎯 Підтягнути: {}", few: "мало смертей", many: "багато смертей", none: "Даних по топах на цьому герої поки мало, тому порівняння немає.", open: "🔎 Повний розбір", stop: "Вимкнути розбори: /stop",
    on: "🔔 Готово! Після кожної гри я надішлю розбір і порівняння з топгравцями на вашому герої.\n\nЗазвичай він приходить через 10–20 хвилин після матчу. Вимкнути: /stop", example: "Ось який вигляд це має на вашій останній грі:", off: "🔕 Розбори вимкнено. Увімкнути знову можна в профілі в застосунку.",
    names: ["Душі за хвилину", "Шкода за хвилину", "Шкода спорудам за хвилину", "Вбивства й допомога", "Смерті", "Добито", "Точність"],
    tips: ["між бійками забирайте хвилі й табори.", "частіше завдавайте шкоди в бійках, не чекайте ідеального моменту.", "після виграної бійки одразу бийте споруди.", "тримайтеся ближче до команди й приходьте в бійки.", "перевіряйте карту, перш ніж іти вперед.", "забирайте більше кріпів на лінії та в лісі.", "стріляйте короткими чергами зі зручної відстані."]},
  en: {win: "Victory on {}", loss: "Defeat on {}", min: "min", best: "⭐ Match MVP", head: "Against Eternus-level games on this hero:", at: "top players {}", better: "better than {}% of their games", total: "On average you did better than {}% of top games.", strong: "💪 Strongest: {}", weak: "🎯 Work on: {}", few: "few deaths", many: "too many deaths", none: "There is too little top-level data on this hero yet to compare.", open: "🔎 Full review", stop: "Turn reviews off: /stop",
    on: "🔔 Done! After every game I will send a review and a comparison with top players on your hero.\n\nIt usually arrives 10–20 minutes after the match. Turn off: /stop", example: "Here is how it looks for your last game:", off: "🔕 Reviews are off. You can turn them on again in your profile in the app.",
    names: ["Souls per minute", "Damage per minute", "Building damage per minute", "Kills and assists", "Deaths", "Last hits", "Accuracy"],
    tips: ["take waves and camps between fights.", "deal damage in fights more often, do not wait for the perfect moment.", "hit buildings right after a won fight.", "stay closer to the team and join fights.", "check the map before pushing forward.", "take more troopers in lane and camps.", "shoot in short bursts from a comfortable range."]}
};
const pickLang = code => code === "uk" || code === "en" ? code : "ru";
const put = (text, value) => text.replace("{}", () => value);
const safe = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const METRICS = ["net_worth_per_min", "player_damage_per_min", "boss_damage_per_min", "kills_plus_assists", "deaths", "last_hits", "accuracy"], STEPS = [1, 5, 10, 25, 50, 75, 90, 95, 99];
async function api(path, params = {}) {
  const r = await fetch(`${DATA}${path}?${new URLSearchParams(params)}`, {headers: {Accept: "application/json"}, signal: AbortSignal.timeout(20000)});
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
async function tables(db) {
  await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS watch (tg INTEGER PRIMARY KEY, account INTEGER NOT NULL, lang TEXT NOT NULL, last INTEGER NOT NULL, checked INTEGER NOT NULL, fails INTEGER NOT NULL)"), db.prepare("CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, at INTEGER NOT NULL, v TEXT NOT NULL)")]);
}
// Имена героев и показатели топов меняются редко, поэтому держим их в базе
async function cached(db, key, hours, make) {
  const now = Math.floor(Date.now() / 1000), old = await db.prepare("SELECT at, v FROM cache WHERE k = ?1").bind(key).first();
  if (old && now - old.at < hours * 3600) return JSON.parse(old.v);
  try {
    const value = await make();
    await db.prepare("INSERT INTO cache (k, at, v) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET at = ?2, v = ?3").bind(key, now, JSON.stringify(value)).run();
    return value;
  } catch (e) { if (old) return JSON.parse(old.v); throw e; }
}
const heroName = (db, id) => cached(db, `hero:${id}`, 720, async () => (await api(`/v1/assets/heroes/${id}`)).name);
const topStats = (db, id) => cached(db, `top:${id}`, 24, async () => {
  const from = (Math.floor(Date.now() / 864e5) - 30) * 86400, all = await api("/v1/analytics/player-stats/metrics", {hero_ids: id, min_average_badge: 111, min_unix_timestamp: from});
  return METRICS.map(k => all[k] && all[k].avg != null ? [all[k].avg, ...STEPS.map(p => all[k][`percentile${p}`])] : null);
});
// Какую долю игр топов обошёл этот результат: ищем место между известными процентилями
function share(value, steps) {
  const same = STEPS.filter((_, i) => steps[i] === value);
  let p;
  if (same.length) p = (same[0] + same.at(-1)) / 2;
  else if (value < steps[0]) p = 1;
  else if (value > steps.at(-1)) p = 99;
  else { const i = steps.findIndex(x => x > value); p = STEPS[i - 1] + (STEPS[i] - STEPS[i - 1]) * (value - steps[i - 1]) / (steps[i] - steps[i - 1]); }
  return Math.min(99, Math.max(1, Math.round(p)));
}
function review(game, hero, top, lang) {
  const t = say[lang], min = Math.max(1, game.time_played / 60), group = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, lang === "en" ? "," : " "), dec = n => lang === "en" ? n.toFixed(1) : n.toFixed(1).replace(".", ",");
  const mine = [game.networth_per_min, game.damage_per_min, game.total_boss_damage / min, game.kills + game.assists, game.deaths, Math.round(game.last_hits_per_min * min), game.accuracy];
  const show = [group, group, group, (n, avg) => avg ? dec(n) : String(n), (n, avg) => avg ? dec(n) : String(n), group, n => `${Math.round(n * 100)}%`];
  const rows = top.map((x, i) => { if (!x || mine[i] == null || i === 6 && !mine[i]) return null; const p = share(mine[i], x.slice(1)); return {i, good: i === 4 ? 100 - p : p, mine: show[i](mine[i]), avg: show[i](x[0], true)}; }).filter(Boolean);
  const out = [`${game.wins ? "🏆" : "💀"} <b>${safe(put(game.wins ? t.win : t.loss, hero))}</b>`, `${Math.round(min)} ${t.min}, ${game.kills} / ${game.deaths} / ${game.assists}${(game.mvp_rank_counts || [])[0] ? `\n${t.best}` : ""}`, ""];
  if (rows.length < 3) out.push(t.none);
  else {
    out.push(t.head, "");
    for (const r of rows) out.push(`${r.good >= 60 ? "🟢" : r.good >= 40 ? "🟡" : "🔴"} ${t.names[r.i]}: <b>${r.mine}</b>, ${put(t.at, r.avg)}\n      ${put(t.better, r.good)}`);
    const strong = rows.reduce((a, b) => b.good > a.good ? b : a), weak = rows.reduce((a, b) => b.good < a.good ? b : a), name = (r, word) => r.i === 4 ? word : t.names[r.i].toLowerCase(), tip = t.tips[weak.i];
    out.push("", `📊 ${put(t.total, Math.round(rows.reduce((s, r) => s + r.good, 0) / rows.length))}`, "");
    if (strong.good >= 50) out.push(put(t.strong, name(strong, t.few)));
    if (weak.good < 50) out.push(`${put(t.weak, name(weak, t.many))}. ${tip[0].toUpperCase()}${tip.slice(1)}`);
  }
  return out.join("\n");
}
async function sendReview(env, token, w, match) {
  const [game] = await api("/v1/players/hero-stats", {account_ids: w.account, min_match_id: match, max_match_id: match});
  if (!game) throw new Error(`match ${match}: no data`);
  const hero = await heroName(env.DB, game.hero_id), top = await topStats(env.DB, game.hero_id).catch(() => []), t = say[w.lang];
  await telegram(token, "sendMessage", {chat_id: w.tg, text: `${review(game, hero, top, w.lang)}\n\n<i>${t.stop}</i>`, parse_mode: "HTML", reply_markup: {inline_keyboard: [[{text: t.open, web_app: {url: `${APP}?match=${match}&owner=${w.account}`}}]]}});
}
async function watch(env, token, ctx, user, action, account, lang) {
  const db = env.DB;
  if (!db) return {error: "no_db"};
  await tables(db);
  if (action === "watch") {
    if (!Number.isInteger(account) || account <= 0 || account > 4294967295) return {error: "bad_account"};
    const now = Math.floor(Date.now() / 1000), seen = (await api("/v1/players/hero-stats", {account_ids: account, min_unix_timestamp: now - 7 * 86400})).flatMap(h => h.matches), last = seen.length ? Math.max(...seen) : 0;
    await telegram(token, "sendMessage", {chat_id: user.id, text: say[lang].on + (last ? `\n\n${say[lang].example}` : "")});      // заодно проверяем, что бот может писать
    await db.prepare("INSERT INTO watch (tg, account, lang, last, checked, fails) VALUES (?1, ?2, ?3, ?4, ?5, 0) ON CONFLICT(tg) DO UPDATE SET account = ?2, lang = ?3, last = ?4, checked = ?5, fails = 0").bind(user.id, account, lang, last, now).run();
    if (last) ctx.waitUntil(sendReview(env, token, {tg: user.id, account, lang}, last).catch(e => console.error(e.message)));
  } else if (action === "unwatch") await db.prepare("DELETE FROM watch WHERE tg = ?1").bind(user.id).run();
  const row = await db.prepare("SELECT account FROM watch WHERE tg = ?1").bind(user.id).first();
  return {watch: row ? row.account : null, alerts: await alive(db)};
}
const alive = async db => { try { const r = await db.prepare("SELECT at FROM cache WHERE k = 'cron'").first(); return Boolean(r) && Date.now() / 1000 - r.at < 900; } catch { return false; } };
// Запускается по расписанию. За раз берём немного, чтобы уложиться в бесплатный лимит
async function patrol(env) {
  const db = env.DB, token = (env.BOT_TOKEN || "").trim();
  if (!db || !token) return;
  await tables(db);
  const now = Math.floor(Date.now() / 1000), {results: list} = await db.prepare("SELECT * FROM watch ORDER BY checked LIMIT 40").all();
  await db.prepare("INSERT INTO cache (k, at, v) VALUES ('cron', ?1, '1') ON CONFLICT(k) DO UPDATE SET at = ?1").bind(now).run();
  if (!list.length) return;
  const stats = await api("/v1/players/hero-stats", {account_ids: [...new Set(list.map(w => w.account))].join(","), min_unix_timestamp: now - 6 * 3600}), fresh = new Map();
  for (const h of stats) fresh.set(h.account_id, [...(fresh.get(h.account_id) || []), ...h.matches]);
  let left = 3; const done = [];
  for (const w of list) {
    const next = (fresh.get(w.account) || []).filter(id => id > w.last).sort((a, b) => a - b);
    if (next.length && !left) continue;      // дойдём в следующий раз, время проверки не трогаем
    if (!next.length) { done.push(w.tg); continue; }
    left--;
    const id = next[0];
    try { await sendReview(env, token, w, id); await db.prepare("UPDATE watch SET last = ?1, fails = 0 WHERE tg = ?2").bind(id, w.tg).run(); }
    catch (e) {
      console.error(e.message);
      if (e.code === 403) await db.prepare("DELETE FROM watch WHERE tg = ?1").bind(w.tg).run();      // человек заблокировал бота
      else await db.prepare(w.fails >= 4 ? "UPDATE watch SET last = ?1, fails = 0 WHERE tg = ?2" : "UPDATE watch SET fails = fails + 1, checked = ?1 WHERE tg = ?2").bind(w.fails >= 4 ? id : now, w.tg).run();
    }
    if (next.length === 1) done.push(w.tg);
  }
  if (done.length) await db.prepare(`UPDATE watch SET checked = ${now} WHERE tg IN (${done.map(Number).join(",")})`).run();
}
// Ответ на кнопку «Старт» и на любые сообщения боту
const APP = SITE + "/Meta/", PICTURE = APP + "welcome.jpg";
const hello = {
  ru: {hi: "Привет", text: "Здесь вся статистика Deadlock, без сторонних сайтов:\n\n🏆 мета, тир-лист и контрпики\n🛠 билды с ID для игры\n👤 ваш профиль, ранг и разбор матчей\n🎉 итоги года с карточкой для друзей\n🧩 загадка дня и рейтинг канала\n\nНажмите кнопку ниже, и всё откроется прямо в Telegram.", short: "Вся статистика внутри приложения. Нажмите кнопку ниже 👇", open: "🎮 Открыть приложение", news: "📢 Новости Deadlock", start: "Открыть приложение", about: "Статистика Deadlock прямо в Telegram: мета, билды, ваш профиль и разбор матчей."},
  uk: {hi: "Привіт", text: "Тут уся статистика Deadlock, без сторонніх сайтів:\n\n🏆 мета, тір-ліст і контрпіки\n🛠 білди з ID для гри\n👤 ваш профіль, ранг і розбір матчів\n🎉 підсумки року з карткою для друзів\n🧩 загадка дня й рейтинг каналу\n\nНатисніть кнопку нижче, і все відкриється просто в Telegram.", short: "Уся статистика всередині застосунку. Натисніть кнопку нижче 👇", open: "🎮 Відкрити застосунок", news: "📢 Новини Deadlock", start: "Відкрити застосунок", about: "Статистика Deadlock просто в Telegram: мета, білди, ваш профіль і розбір матчів."},
  en: {hi: "Hi", text: "All your Deadlock stats in one place:\n\n🏆 meta, tier list and counters\n🛠 builds with in-game IDs\n👤 your profile, rank and match reviews\n🎉 a year in review card for friends\n🧩 a daily puzzle and the channel ranking\n\nTap the button below and it opens right inside Telegram.", short: "All the stats are inside the app. Tap the button below 👇", open: "🎮 Open the app", news: "📢 Deadlock news", start: "Open the app", about: "Deadlock stats inside Telegram: meta, builds, your profile and match reviews."}
};
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
const secret = async token => hex(await sign(text.encode("webhook"), token));      // так отличаем Telegram от чужих запросов
async function answer(token, update, env, ctx) {
  const m = update.message;
  if (!m || !m.chat || m.chat.type !== "private" || !m.from) return;
  if (/^\/stats\b/.test(m.text || "")) {
    const owner = String(env.OWNER || "").trim();
    // Пока владелец не задан, показываем человеку только его собственный номер
    if (!owner) return telegram(token, "sendMessage", {chat_id: m.chat.id, text: `Ваш номер: ${m.from.id}\n\nЕсли бот ваш, добавьте в Cloudflare секрет OWNER с этим номером, и здесь появится статистика.`});
    if (owner === String(m.from.id)) return telegram(token, "sendMessage", {chat_id: m.chat.id, text: await stats(env.DB)});
  }
  ctx.waitUntil(touch(env.DB, m.from, false));
  if (/^\/stop\b/.test(m.text || "") && env.DB) {
    await tables(env.DB); await env.DB.prepare("DELETE FROM watch WHERE tg = ?1").bind(m.from.id).run();
    return telegram(token, "sendMessage", {chat_id: m.chat.id, text: say[pickLang((m.from.language_code || "").slice(0, 2))].off});
  }
  const code = m.from.language_code || "", t = hello[code.startsWith("uk") ? "uk" : code.startsWith("en") ? "en" : "ru"];
  const buttons = {inline_keyboard: [[{text: t.open, web_app: {url: APP}}], [{text: t.news, url: CHANNEL}]]};
  if (!/^\/(start|help)\b/.test(m.text || "")) return telegram(token, "sendMessage", {chat_id: m.chat.id, text: t.short, reply_markup: buttons});
  const caption = `${t.hi}, ${m.from.first_name}! 👋\n\n${t.text}`;
  try { await telegram(token, "sendPhoto", {chat_id: m.chat.id, photo: PICTURE, caption, reply_markup: buttons}); }
  catch (e) { if (e.code === 403) return; await telegram(token, "sendMessage", {chat_id: m.chat.id, text: caption, reply_markup: buttons}); }      // без картинки, но с ответом
}
// Включается один раз: откройте адрес посредника с /setup на конце
async function setup(token, origin) {
  await telegram(token, "setWebhook", {url: origin + "/bot", secret_token: await secret(token), allowed_updates: ["message"], drop_pending_updates: true});
  for (const [lang, t] of Object.entries(hello)) {
    const extra = lang === "ru" ? {} : {language_code: lang};
    await telegram(token, "setMyCommands", {commands: [{command: "start", description: t.start}], ...extra});
    await telegram(token, "setMyShortDescription", {short_description: t.about, ...extra});
  }
  return {ok: true, bot: (await telegram(token, "getMe", {})).username};
}
let username;

async function sign(key, value) {
  const k = await crypto.subtle.importKey("raw", key, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, text.encode(value)));
}
// Telegram подписывает данные пользователя. Без верной подписи запрос не выполняем
async function whoIs(initData, token) {
  const data = new URLSearchParams(initData), hash = data.get("hash") || "";
  data.delete("hash");
  const check = [...data].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const good = [...await sign(await sign(text.encode("WebAppData"), token), check)].map(b => b.toString(16).padStart(2, "0")).join("");
  let diff = good.length ^ hash.length;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff || Date.now() / 1000 - Number(data.get("auth_date")) > 86400) return null;
  return JSON.parse(data.get("user") || "null");
}
async function telegram(token, method, body) {
  const form = body instanceof FormData;
  const r = await fetch(`${API}/bot${token}/${method}`, {method: "POST", body: form ? body : JSON.stringify(body), headers: form ? {} : {"Content-Type": "application/json"}});
  const data = await r.json();
  if (!data.ok) throw Object.assign(new Error(data.description), {code: data.error_code});
  return data.result;
}

export default {
  async scheduled(event, env, ctx) { await patrol(env); },
  async fetch(request, env, ctx) {
    const headers = {"Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Methods": "POST", "Vary": "Origin"};
    const reply = (data, status = 200) => Response.json(data, {status, headers});
    if (request.method === "OPTIONS") return new Response(null, {headers});
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/setup" && env.BOT_TOKEN) return reply(await setup(env.BOT_TOKEN.trim(), new URL(request.url).origin).catch(e => ({error: e.message})));
    if (request.method !== "POST") return reply({ok: true, ready: Boolean(env.BOT_TOKEN), board: Boolean(env.DB), start: true, stats: true, owner: Boolean(env.OWNER), alerts: env.DB ? await alive(env.DB) : false});
    const token = (env.BOT_TOKEN || "").trim();
    if (!token) return reply({error: "no_token"}, 500);
    if (path === "/bot") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== await secret(token)) return reply({error: "forbidden"}, 403);
      try { await answer(token, await request.json(), env, ctx); } catch (e) { console.error(e.message); }
      return reply({ok: true});      // всегда успех, иначе Telegram будет присылать то же сообщение снова
    }
    try {
      if (Number(request.headers.get("Content-Length")) > 3e6) return reply({error: "too_big"}, 413);
      const form = await request.formData(), photo = form.get("photo");
      const user = await whoIs(String(form.get("initData") || ""), token);
      if (!user) return reply({error: "bad_user"}, 403);
      const action = String(form.get("action") || "");
      ctx.waitUntil(touch(env.DB, user, true));
      if (action === "open") return reply({ok: true});
      if (["watch", "unwatch", "watch_state"].includes(action)) return reply(await watch(env, token, ctx, user, action, Number(form.get("account_id")), pickLang(form.get("lang"))));
      if (["board", "join", "leave"].includes(action)) return reply(await board(env.DB, user, action, Number(form.get("account_id"))));
      if (!photo || typeof photo === "string" || photo.size > 3e6) return reply({error: "bad_photo"}, 400);
      // Картинку нужно один раз загрузить в Telegram: отправляем её самому человеку без звука и сразу удаляем
      const upload = new FormData();
      upload.append("chat_id", String(user.id));
      upload.append("disable_notification", "true");
      upload.append("photo", photo, "card.jpg");
      const sent = await telegram(token, "sendPhoto", upload);
      ctx.waitUntil(telegram(token, "deleteMessage", {chat_id: user.id, message_id: sent.message_id}).catch(() => {}));
      if (username === undefined) username = await telegram(token, "getMe", {}).then(me => me.username, () => undefined);
      const words = captions[form.get("lang")] || captions.ru, kind = String(form.get("kind")), meta = kind === "changes" || kind === "tiers", rows = [[{text: "📢 Deadlock • News", url: CHANNEL}]];
      if (username) rows.push([{text: meta ? words.meta : words.own, url: `https://t.me/${username}?startapp`}]);
      const message = await telegram(token, "savePreparedInlineMessage", {
        user_id: user.id, allow_user_chats: true, allow_group_chats: true, allow_channel_chats: true,
        result: {type: "photo", id: crypto.randomUUID(), photo_file_id: sent.photo.at(-1).file_id,
          caption: words[kind] || words.player, reply_markup: {inline_keyboard: rows}}
      });
      return reply({id: message.id});
    } catch (e) {
      console.error(e.message);
      return reply({error: e.code === 403 ? "no_access" : e.code ? "telegram" : "server"}, 502);
    }
  }
};
