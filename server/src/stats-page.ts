/**
 * The private page with the number of users (0.24.0, Shahab), at /stats#KEY. The key stays after the #, so it is never in the server's
 * log; the page asks /api/stats with it, and that answers only numbers (stats.ts). Persian and English, light and dark, refreshed
 * every minute. One file, nothing from outside.
 */
export const STATS_PAGE = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>TraWealth</title>
<style>
@font-face{font-family:Vazirmatn;src:url(/fonts/Vazirmatn.woff2) format('woff2');font-weight:100 900;font-display:swap}
:root { color-scheme: light; --bg: #f3f5f4; --surface: #fff; --ink: #14191b; --muted: #59656a; --line: #dde3e2; --brand: #0a7672; --bar: #0b8f86; --red: #cb2323; }
@media (prefers-color-scheme: dark) { :root { color-scheme: dark; --bg: #0d1011; --surface: #161b1d; --ink: #edf2f1; --muted: #9ba8aa; --line: #293133; --brand: #4fe0d2; --bar: #14a89c; --red: #ff7b7b; } }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.7 Vazirmatn, system-ui, "Segoe UI", Tahoma, sans-serif; }
main { max-width: 720px; margin: 0 auto; padding: 20px 16px 48px; display: grid; gap: 16px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h1 { font-size: 22px; margin: 0; }
h2 { font-size: 15px; margin: 0; }
section { background: var(--surface); border: 1px solid var(--line); border-radius: 22px; padding: 16px; display: grid; gap: 12px; }
.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 12px; margin: 0; }
.tiles.is-four { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tiles dt { color: var(--muted); font-size: 13px; }
.tiles dd { margin: 0; font-size: clamp(24px, 8vw, 34px); font-weight: 800; line-height: 1.3; }
.muted { color: var(--muted); font-size: 13px; margin: 0; }
button { font: inherit; font-size: 14px; color: var(--brand); background: none; border: 0; padding: 10px; cursor: pointer; border-radius: 12px; }
button:focus-visible, .bar:focus-visible, input:focus-visible, summary:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.chart { position: relative; }
.bars { display: flex; align-items: stretch; gap: 2px; height: 150px; border-bottom: 1px solid var(--line); direction: ltr; }
.bar { flex: 1; min-width: 0; display: flex; align-items: flex-end; padding: 0; border-radius: 4px 4px 0 0; }
.bar i { display: block; width: 100%; background: var(--bar); border-radius: 4px 4px 0 0; }
.bar:hover i, .bar.is-on i { background: var(--ink); }
.ends { display: flex; justify-content: space-between; direction: ltr; }
.say { min-height: 1.7em; font-size: 14px; margin: 0; }
summary { cursor: pointer; font-size: 14px; color: var(--brand); padding: 8px 0; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: start; padding: 6px 4px; border-bottom: 1px solid var(--line); }
th { color: var(--muted); font-weight: 600; }
.error { color: var(--red); margin: 0; }
form { display: grid; gap: 10px; }
input { font: inherit; font-size: 16px; padding: 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); color: var(--ink); width: 100%; }
form button { background: var(--ink); color: var(--surface); padding: 12px; font-weight: 700; }
</style>
</head>
<body>
<main>
<header><h1 id="title"></h1><button id="lang" type="button"></button></header>
<p id="error" class="error" role="alert" hidden></p>
<form id="ask" hidden><label id="askLabel" for="key"></label><input id="key" dir="ltr" autocomplete="off" spellcheck="false"><button id="askGo"></button></form>
<div id="page" hidden style="display:contents"></div>
</main>
<script>
(function () {
  var T = {
    fa: { title: 'کاربران TraWealth', other: 'English', devices: 'دستگاه‌هایی که برنامه را باز کرده‌اند', today: 'امروز', week: '۷ روز گذشته', month: '۳۰ روز گذشته', accounts: 'حساب‌ها', total: 'همه حساب‌ها', online: 'همین حالا', aweek: 'فعال در ۷ روز', amonth: 'فعال در ۳۰ روز', chart: 'دستگاه‌ها در ۳۰ روز گذشته', day: 'روز', dev: 'دستگاه', fresh: 'دستگاه تازه', acc: 'حساب تازه', table: 'همه عددها', note: 'دستگاه: هر گوشی یا کامپیوتر، با ورود یا بدون ورود؛ از نسخه ۰.۲۴.۰ شمرده می‌شود. حساب: کسی که وارد شده. اینجا نام، شماره یا اطلاعات هیچ کاربری نیست.', at: 'به‌روز شده در', key: 'کلید این صفحه', go: 'نمایش', bad: 'کلید درست نیست.', off: 'سرور جواب نداد. یک دقیقه دیگر دوباره امتحان می‌شود.' },
    en: { title: 'TraWealth users', other: 'فارسی', devices: 'Devices that opened the app', today: 'Today', week: 'Last 7 days', month: 'Last 30 days', accounts: 'Accounts', total: 'All accounts', online: 'Right now', aweek: 'Active in 7 days', amonth: 'Active in 30 days', chart: 'Devices in the last 30 days', day: 'Day', dev: 'Devices', fresh: 'New devices', acc: 'New accounts', table: 'All numbers', note: "Device: each phone or computer, logged in or not; counted since version 0.24.0. Account: someone who logged in. No user's name, number or data is here.", at: 'Updated at', key: 'The key of this page', go: 'Show', bad: 'The key is not right.', off: "The server didn't answer. It tries again in a minute." }
  };
  var $ = function (id) { return document.getElementById(id); };
  var lang = localStorage.getItem('as.stats.lang') || 'fa', data = null, timer = 0;
  var num = function (n) { return n.toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US'); };
  var date = function (d) { return new Date(d + 'T00:00:00Z').toLocaleDateString(lang === 'fa' ? 'fa-IR' : 'en-GB-u-ca-persian', { timeZone: 'UTC', day: 'numeric', month: 'long' }); };
  function el(tag, props, kids) {
    var e = document.createElement(tag);
    for (var k in props || {}) if (k === 'text') e.textContent = props[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]); else e.setAttribute(k, props[k]);
    (kids || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  function tiles(cls, list) { return el('dl', { class: cls }, list.map(function (x) { return el('div', {}, [el('dt', { text: x[0] }), el('dd', { text: num(x[1]) })]); })); }
  function draw() {
    var t = T[lang];
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.title = t.title; $('title').textContent = t.title; $('lang').textContent = t.other; $('askLabel').textContent = t.key; $('askGo').textContent = t.go;
    var page = $('page'); page.textContent = ''; page.hidden = !data;
    if (!data) return;
    var max = Math.max.apply(null, data.days.map(function (d) { return d.devices; }).concat([1]));
    var say = el('p', { class: 'say', 'aria-live': 'polite' });
    var line = function (d) { say.textContent = date(d.day) + ': ' + num(d.devices) + ' ' + t.dev.toLowerCase(); };
    var bars = data.days.map(function (d) {
      var on = function () { line(d); bars.forEach(function (b) { b.classList.toggle('is-on', b === me); }); };
      var me = el('div', { class: 'bar', role: 'img', tabindex: '0', 'aria-label': date(d.day) + ': ' + num(d.devices), onmouseenter: on, onclick: on, onfocus: on }, [el('i', { style: 'height:' + (d.devices ? Math.max(2, d.devices / max * 100) : 0) + '%' })]);
      return me;
    });
    var last = data.days[data.days.length - 1];
    line(last);
    page.appendChild(el('section', {}, [el('h2', { text: t.devices }), tiles('tiles', [[t.today, data.devices.today], [t.week, data.devices.week], [t.month, data.devices.month]])]));
    page.appendChild(el('section', {}, [el('h2', { text: t.accounts }), tiles('tiles is-four', [[t.total, data.accounts.total], [t.online, data.accounts.online], [t.aweek, data.accounts.week], [t.amonth, data.accounts.month]])]));
    page.appendChild(el('section', {}, [
      el('h2', { text: t.chart }), say,
      el('div', { class: 'chart' }, [el('div', { class: 'bars' }, bars), el('div', { class: 'ends muted' }, [el('span', { text: date(data.days[0].day), dir: 'auto' }), el('span', { text: date(last.day), dir: 'auto' })])]),
      el('details', {}, [el('summary', { text: t.table }), el('table', {}, [
        el('thead', {}, [el('tr', {}, [t.day, t.dev, t.fresh, t.acc].map(function (x) { return el('th', { text: x }); }))]),
        el('tbody', {}, data.days.slice().reverse().map(function (d) { return el('tr', {}, [date(d.day), num(d.devices), num(d.fresh), num(d.accounts)].map(function (x) { return el('td', { text: x }); })); }))
      ])])
    ]));
    page.appendChild(el('p', { class: 'muted', text: t.note }));
    page.appendChild(el('p', { class: 'muted', text: t.at + ' ' + new Date(data.at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tehran' }) }));
  }
  function fail(k) { $('error').hidden = !k; $('error').textContent = k ? T[lang][k] : ''; }
  function load() {
    clearTimeout(timer);
    var key = location.hash.slice(1);
    $('ask').hidden = !!key;
    if (!key) { data = null; return draw(); }
    fetch('/api/stats', { headers: { Authorization: 'Bearer ' + key }, cache: 'no-store' }).then(function (r) {
      if (r.status === 401 || r.status === 404) { data = null; $('ask').hidden = false; fail('bad'); return draw(); }
      if (!r.ok) throw 0;
      return r.json().then(function (j) {
        // Someone is reading the table: it isn't closed under their finger.
        var open = document.querySelector('details[open]');
        data = j; fail(''); draw();
        if (open) document.querySelector('details').open = true;
        timer = setTimeout(load, 60000);
      });
    }).catch(function () { fail('off'); timer = setTimeout(load, 60000); });
  }
  $('lang').addEventListener('click', function () { lang = lang === 'fa' ? 'en' : 'fa'; localStorage.setItem('as.stats.lang', lang); fail(''); draw(); });
  $('ask').addEventListener('submit', function (e) { e.preventDefault(); location.hash = $('key').value.trim().replace(/^.*#/, ''); });
  addEventListener('hashchange', load);
  draw(); load();
})();
</script>
</body>
</html>`;
