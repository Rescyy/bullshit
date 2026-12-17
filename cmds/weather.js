// Balcony forecast for the smoke-break terminal: the weather at each coming break, from Open-Meteo
// (free, no key). The browser asks Open-Meteo directly and keeps the answer for 20 minutes, so the server never sees it.
(() => {
  'use strict';
  const SB = window.SB;
  const { span, esc } = SB;

  const LAT = 47.04, LON = 28.83, TZ = 'Europe/Chisinau', PLACE = 'Chișinău';  // the office, rounded to ~1 km: plenty for weather
  const STORE = 'sb-weather', MAX_AGE = 20 * 60000;
  const API = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: LAT, longitude: LON, timezone: TZ, forecast_days: 2, wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
  });

  // ---------- data ----------
  let data = null, inflight = null;
  try { const c = JSON.parse(localStorage.getItem(STORE)); if (c && c.hourly && c.current) data = c; } catch { }

  function load(force = false) {
    if (!force && data && Date.now() - data.fetchedAt < MAX_AGE) return Promise.resolve(data);
    inflight ??= fetch(API)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => {
        if (!d.hourly || !d.current) throw new Error('no forecast in the answer');
        d.fetchedAt = Date.now();
        data = d;
        try { localStorage.setItem(STORE, JSON.stringify(d)); } catch { }
        return d;
      })
      .finally(() => { inflight = null; });
    return inflight;
  }

  // Open-Meteo's hourly times are local to TZ ("2026-12-17T13:00"); a break counts as the hour nearest its start
  const PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  function hourKey(date) {
    const p = Object.fromEntries(PARTS.formatToParts(date).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
  }
  function at(d, date) {
    const h = d.hourly, i = h.time.indexOf(hourKey(new Date(date.getTime() + 30 * 60000)));
    if (i < 0) return null;
    return { temp: h.temperature_2m[i], feels: h.apparent_temperature[i], rainP: h.precipitation_probability[i] ?? 0, rain: h.precipitation[i] ?? 0,
      code: h.weather_code[i], wind: h.wind_speed_10m[i], gust: h.wind_gusts_10m[i], dir: h.wind_direction_10m[i] };
  }

  // nextBreak only knows "tomorrow" relative to the time it is asked about, so the day is checked here
  const isTomorrow = b => b.start.toDateString() !== new Date().toDateString();

  // the next n breaks, today's first, then tomorrow's
  function comingBreaks(n = 4) {
    const list = [];
    let t = new Date();
    for (let i = 0; i < n; i++) {
      const b = SB.nextBreak(t);
      if (!b) break;
      list.push(b);
      t = new Date(b.end.getTime() + 1000);
    }
    return list;
  }

  // ---------- reading the sky ----------
  function sky(code) {  // WMO weather codes
    if (code === 0) return ['☀️', 'clear'];
    if (code <= 2) return ['🌤', 'mostly clear'];
    if (code === 3) return ['☁️', 'overcast'];
    if (code <= 48) return ['🌫', 'fog'];
    if (code <= 57) return ['🌦', 'drizzle'];
    if (code <= 67) return ['🌧', 'rain'];
    if (code <= 77) return ['🌨', 'snow'];
    if (code <= 82) return ['🌦', 'showers'];
    if (code <= 86) return ['🌨', 'snow showers'];
    return ['⛈', 'thunderstorm'];
  }
  const isSnow = code => (code >= 71 && code <= 77) || code === 85 || code === 86;
  const ARROWS = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];  // where the wind blows to; Open-Meteo gives where it comes from
  const arrow = deg => ARROWS[Math.round(deg / 45) % 8];
  const deg = t => `${Math.round(t)}°`;

  // 0 = flick and done, 10 = you will not light anything today
  const lighter = w => Math.max(0, Math.min(10, Math.round(w.gust / 6 + (w.rain > 0.2 ? 2 : 0) + (w.rainP >= 70 ? 1 : 0))));
  const bar = n => span(n >= 7 ? 'r' : n >= 4 ? 'y' : 'g', '▮'.repeat(n)) + span('d', '▯'.repeat(10 - n));

  function jacket(feels) {
    if (feels >= 22) return 't-shirt';
    if (feels >= 14) return 'hoodie';
    if (feels >= 6) return 'jacket';
    if (feels >= -3) return 'real jacket + hat';
    if (feels >= -12) return 'everything you own';
    return 'ski suit. or just stay in';
  }

  function verdict(w) {
    if (w.code >= 95) return span('r', 'thunder. the stairwell is a balcony too.');
    if (isSnow(w.code)) return span('c', 'snow: frozen fingers, very authentic.');
    if (w.rain > 0.5 || w.rainP >= 70) return span('b', 'umbrella, or the covered corner.');
    if (w.gust >= 45) return span('y', 'hold onto your cigarette. and your hair.');
    if (w.feels <= -10) return span('c', 'speedrun it.');
    if (w.feels >= 30) return span('o', 'find shade. hydrate (coffee counts, apparently).');
    if (w.gust < 15 && w.rainP < 20 && w.feels >= 12 && w.feels <= 28) return span('g', 'perfect balcony weather ✨');
    return span('d', 'fine. go.');
  }

  // 0–10, used to star the best of the coming breaks
  const score = w => Math.max(0, 10 - w.rainP / 15 - Math.max(0, w.gust - 15) / 6 - Math.abs(w.feels - 20) / 4);

  const ago = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : `${m}m ago`; };

  // ---------- output ----------
  function render(d) {
    const c = d.current, [icon, label] = sky(c.weather_code);
    const lines = [
      `${span('m', '── balcony forecast ──')} ${span('d', `${PLACE} · updated ${ago(Date.now() - d.fetchedAt)} · open-meteo.com`)}`,
      `${span('c', 'now  ')} ${icon} ${esc(label)} · ${span('o', deg(c.temperature_2m))} ${span('d', `feels ${deg(c.apparent_temperature)}`)} · wind ${Math.round(c.wind_speed_10m)} km/h ${arrow(c.wind_direction_10m)} ${span('d', `gusts ${Math.round(c.wind_gusts_10m)}`)}`,
      '',
    ];
    const rows = comingBreaks().map(b => ({ b, w: at(d, b.start) })).filter(r => r.w);
    if (!rows.length) return lines.concat(span('y', 'no forecast for the coming breaks yet. try weather refresh.'));
    const best = rows.reduce((a, r) => score(r.w) > score(a.w) ? r : a);
    for (const { b, w } of rows) {
      const [i, l] = sky(w.code), n = lighter(w);
      const when = `${b.label}${isTomorrow(b) ? ' tmrw' : ''}${b.now ? ' NOW' : ''}`.padEnd(11);
      lines.push(
        `${span(b.now ? 'g' : 'c', esc(when))}${best.b === b ? ' ⭐' : '   '} ${i} ${esc(l)} · ${span('o', deg(w.temp))} ${span('d', `feels ${deg(w.feels)}`)} · rain ${span(w.rainP >= 50 ? 'b' : 'd', w.rainP + '%')}`,
        `${' '.repeat(14)}wind ${Math.round(w.wind)} km/h ${arrow(w.dir)} ${span('d', `gusts ${Math.round(w.gust)}`)} · lighter ${bar(n)} ${span('d', n + '/10')} · ${esc(jacket(w.feels))}`,
        `${' '.repeat(14)}→ ${verdict(w)}`,
      );
    }
    if (rows.length > 1) lines.push('', span('d', `⭐ best of these: ${best.b.label}${isTomorrow(best.b) ? ' tomorrow' : ''}`));
    return lines;
  }

  SB.add(['weather', 'forecast', 'meteo'], async args => {
    if (args && args !== 'refresh') return [`usage: ${span('c', 'weather')} ${span('d', '[refresh]')}`];
    let d;
    try {
      d = await (data && args !== 'refresh' ? load() : SB.step('checking the sky over the balcony ', '✓').then(() => load(args === 'refresh')));
    } catch (err) {
      if (!data) return [span('r', `the sky is unreachable (${esc(err.message)}). look out of the window, old school.`)];
      d = data;  // an old forecast beats none
    }
    return render(d);
  }, { group: 'smoke break', prefix: true, usage: 'weather [refresh]', help: 'balcony forecast for the coming breaks' });

  // one line for the break notification; only from what is already loaded, never waits
  SB.weatherFor = date => {
    const w = data && at(data, date);
    if (!w) return '';
    return `${sky(w.code)[1]}, ${deg(w.temp)} (feels ${deg(w.feels)}), wind ${Math.round(w.wind)} km/h · ${jacket(w.feels)}`;
  };

  // keep a fresh forecast around for the notification; Open-Meteo's free tier is 10k calls a day, this is ~3 an hour
  load().catch(() => { });
  setInterval(() => load().catch(() => { }), MAX_AGE);
})();
