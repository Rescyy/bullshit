// Balcony forecast for the smoke-break terminal: the weather at each coming break, from Open-Meteo
// (free, no key). The browser asks Open-Meteo directly and keeps the answer for 20 minutes, so the server never sees it.
(() => {
  'use strict';
  const SB = window.SB;
  const tr = L10n.tr;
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
        if (!d.hourly || !d.current) throw new Error(tr('weather.no-forecast'));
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
  function sky(code) {  // WMO weather codes -> icon and words
    const [icon, key] = code === 0 ? ['☀️', 'weather.sky-clear'] : code <= 2 ? ['🌤', 'weather.sky-mostly-clear'] : code === 3 ? ['☁️', 'weather.sky-overcast']
      : code <= 48 ? ['🌫', 'weather.sky-fog'] : code <= 57 ? ['🌦', 'weather.sky-drizzle'] : code <= 67 ? ['🌧', 'weather.sky-rain']
      : code <= 77 ? ['🌨', 'weather.sky-snow'] : code <= 82 ? ['🌦', 'weather.sky-showers'] : code <= 86 ? ['🌨', 'weather.sky-snow-showers']
      : ['⛈', 'weather.sky-thunderstorm'];
    return [icon, tr(key)];
  }
  const isSnow = code => (code >= 71 && code <= 77) || code === 85 || code === 86;
  const ARROWS = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];  // where the wind blows to; Open-Meteo gives where it comes from
  const arrow = deg => ARROWS[Math.round(deg / 45) % 8];
  const deg = t => `${Math.round(t)}°`;

  // 0 = flick and done, 10 = you will not light anything today
  const lighter = w => Math.max(0, Math.min(10, Math.round(w.gust / 6 + (w.rain > 0.2 ? 2 : 0) + (w.rainP >= 70 ? 1 : 0))));
  const bar = n => span(n >= 7 ? 'r' : n >= 4 ? 'y' : 'g', '▮'.repeat(n)) + span('d', '▯'.repeat(10 - n));

  function jacket(feels) {
    return tr(feels >= 22 ? 'weather.wear-t-shirt' : feels >= 14 ? 'weather.wear-hoodie' : feels >= 6 ? 'weather.wear-jacket'
      : feels >= -3 ? 'weather.wear-jacket-hat' : feels >= -12 ? 'weather.wear-everything' : 'weather.wear-ski-suit');
  }

  function verdict(w) {
    if (w.code >= 95) return span('r', tr('weather.verdict-thunder'));
    if (isSnow(w.code)) return span('c', tr('weather.verdict-snow'));
    if (w.rain > 0.5 || w.rainP >= 70) return span('b', tr('weather.verdict-rain'));
    if (w.gust >= 45) return span('y', tr('weather.verdict-wind'));
    if (w.feels <= -10) return span('c', tr('weather.verdict-freezing'));
    if (w.feels >= 30) return span('o', tr('weather.verdict-hot'));
    if (w.gust < 15 && w.rainP < 20 && w.feels >= 12 && w.feels <= 28) return span('g', tr('weather.verdict-perfect'));
    return span('d', tr('weather.verdict-fine'));
  }

  // 0–10, used to star the best of the coming breaks
  const score = w => Math.max(0, 10 - w.rainP / 15 - Math.max(0, w.gust - 15) / 6 - Math.abs(w.feels - 20) / 4);

  const ago = ms => { const m = Math.round(ms / 60000); return m < 1 ? tr('time.just-now') : tr('time.minutes-ago', { n: m }); };
  const wind = (speed, dir) => tr('weather.wind', { speed: Math.round(speed), dir: arrow(dir) });
  const gusts = speed => span('d', tr('weather.gusts', { speed: Math.round(speed) }));
  const feels = t => span('d', tr('weather.feels', { temp: deg(t) }));

  // ---------- output ----------
  function render(d) {
    const c = d.current, [icon, label] = sky(c.weather_code);
    const lines = [
      `${span('m', `── ${tr('weather.title')} ──`)} ${span('d', `${PLACE} · ${tr('weather.updated', { ago: ago(Date.now() - d.fetchedAt) })} · open-meteo.com`)}`,
      `${span('c', esc(tr('weather.now').padEnd(5)))} ${icon} ${esc(label)} · ${span('o', deg(c.temperature_2m))} ${feels(c.apparent_temperature)} · ${wind(c.wind_speed_10m, c.wind_direction_10m)} ${gusts(c.wind_gusts_10m)}`,
      '',
    ];
    const rows = comingBreaks().map(b => ({ b, w: at(d, b.start) })).filter(r => r.w);
    if (!rows.length) return lines.concat(span('y', tr('weather.none', { cmd: 'weather refresh' })));
    const best = rows.reduce((a, r) => score(r.w) > score(a.w) ? r : a);
    for (const { b, w } of rows) {
      const [i, l] = sky(w.code), n = lighter(w);
      const when = `${b.label}${isTomorrow(b) ? ' ' + tr('weather.tmrw') : ''}${b.now ? ' ' + tr('weather.when-now') : ''}`.padEnd(11);
      lines.push(
        `${span(b.now ? 'g' : 'c', esc(when))}${best.b === b ? ' ⭐' : '   '} ${i} ${esc(l)} · ${span('o', deg(w.temp))} ${feels(w.feels)} · ${tr('weather.rain', { chance: span(w.rainP >= 50 ? 'b' : 'd', w.rainP + '%') })}`,
        `${' '.repeat(14)}${wind(w.wind, w.dir)} ${gusts(w.gust)} · ${tr('weather.lighter')} ${bar(n)} ${span('d', n + '/10')} · ${esc(jacket(w.feels))}`,
        `${' '.repeat(14)}→ ${verdict(w)}`,
      );
    }
    if (rows.length > 1) lines.push('', span('d', tr(isTomorrow(best.b) ? 'weather.best-tomorrow' : 'weather.best', { time: best.b.label })));
    return lines;
  }

  SB.add(['weather', 'forecast', 'meteo'], async args => {
    if (args && args !== 'refresh') return [`${tr('common.usage')} ${span('c', 'weather')} ${span('d', '[refresh]')}`];
    let d;
    try {
      d = await (data && args !== 'refresh' ? load() : SB.step(tr('weather.checking') + ' ', '✓').then(() => load(args === 'refresh')));
    } catch (err) {
      if (!data) return [span('r', tr('weather.unreachable', { error: esc(err.message) }))];
      d = data;  // an old forecast beats none
    }
    return render(d);
  }, { group: 'smoke-break', prefix: true, usage: 'weather [refresh]', help: tr('help.weather') });

  // one line for the break notification; only from what is already loaded, never waits
  SB.weatherFor = date => {
    const w = data && at(data, date);
    if (!w) return '';
    return tr('weather.notify', { sky: sky(w.code)[1], temp: deg(w.temp), feels: deg(w.feels), wind: Math.round(w.wind), wear: jacket(w.feels) });
  };

  // keep a fresh forecast around for the notification; Open-Meteo's free tier is 10k calls a day, this is ~3 an hour
  load().catch(() => { });
  setInterval(() => load().catch(() => { }), MAX_AGE);
})();
