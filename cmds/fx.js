// Visual effects pack (group 'fx') for the smoke-break terminal.
(() => {
  'use strict';
  const SB = window.SB;

  const d = document, root = d.documentElement;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const { pick, span } = SB;
  const clean = s => String(s).toLowerCase().replace(/[^\w .-]/g, '');
  const cssVar = (name, fb) => (getComputedStyle(root).getPropertyValue(name) || '').trim() || fb;
  const add = (names, help, fn, extra) => SB.add(names, fn, Object.assign({ help, group: 'fx' }, extra));
  const crew = () => {
    const st = SB.state;
    const list = st.people.concat(st.me ? [st.me] : []);
    return [...new Set(list.map(clean).filter(Boolean))];
  };

  if (!d.getElementById('sbfx-css')) {
    const s = d.createElement('style');
    s.id = 'sbfx-css';
    s.textContent = `
.sbfx-layer{position:fixed;inset:0;width:100%;height:100%;z-index:60;pointer-events:none;overflow:hidden;transition:opacity .4s}
.sbfx-out{opacity:0}
.sbfx-e{position:absolute;left:0;top:0;font-size:28px;line-height:1;white-space:nowrap;will-change:transform,opacity}
.sbfx-tag{font:700 15px/1 system-ui,sans-serif;padding:6px 10px;border-radius:999px;background:var(--mag,#bb9af7);color:#111;box-shadow:0 4px 20px rgba(0,0,0,.35)}
.sbfx-flash{position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,var(--mag,#bb9af7),transparent 70%);opacity:0;animation:sbfx-flash .4s steps(1) 8}
.sbfx-words{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.sbfx-word{font:900 clamp(56px,17vw,210px)/.9 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.04em;background:linear-gradient(90deg,var(--orange,#ff9e64),var(--mag,#bb9af7),var(--blue,#7aa2f7),var(--green,#9ece6a),var(--orange,#ff9e64));background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 8px 24px rgba(0,0,0,.45));animation:sbfx-in .45s cubic-bezier(.2,1.5,.4,1) both,sbfx-pulse .45s ease-in-out infinite alternate,sbfx-slide 1.5s linear infinite}
.sbfx-balcony{position:absolute;right:14px;bottom:14px;padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.65);color:#fff;font:700 14px/1 system-ui,sans-serif;animation:sbfx-pulse .5s ease-in-out infinite alternate}
.sbfx-beams{background:conic-gradient(from 0deg at 50% 0%,var(--mag),transparent 8%,var(--blue) 16%,transparent 24%,var(--green) 32%,transparent 40%,var(--orange) 48%,transparent 56%,var(--cyan) 64%,transparent 72%,var(--red) 80%,transparent 88%,var(--yellow));opacity:.22;mix-blend-mode:screen;animation:sbfx-hue 2s linear infinite}
.sbfx-ball{position:absolute;left:50%;top:-6px;font-size:56px;transform-origin:50% 0;animation:sbfx-swing 1s ease-in-out infinite alternate}
@keyframes sbfx-in{from{opacity:0;transform:scale(2.6) rotate(-10deg)}to{opacity:1;transform:none}}
@keyframes sbfx-pulse{to{scale:1.07}}
@keyframes sbfx-slide{to{background-position:200% 0}}
@keyframes sbfx-flash{50%{opacity:.35}}
@keyframes sbfx-hue{to{filter:hue-rotate(360deg)}}
@keyframes sbfx-swing{from{transform:translateX(-50%) rotate(-12deg)}to{transform:translateX(-50%) rotate(12deg)}}`;
    d.head.appendChild(s);
  }

  // One running instance per effect; starting it again ends the previous one.
  const active = {};
  function effect(name, setup) {
    if (active[name]) active[name]();
    let cleanup = null, done = false;
    const end = () => {
      if (done) return;
      done = true;
      if (active[name] === end) delete active[name];
      if (cleanup) cleanup();
    };
    active[name] = end;
    cleanup = setup(end);
  }

  function layer(cls, z) {
    const el = d.createElement('div');
    el.className = 'sbfx-layer ' + cls;
    el.style.zIndex = z;
    el.setAttribute('aria-hidden', 'true');
    d.body.appendChild(el);
    return el;
  }

  const fadeOut = el => {
    el.classList.add('sbfx-out');
    setTimeout(() => el.remove(), 450);
  };

  function canvasLayer(z) {
    const c = d.createElement('canvas'), g = c.getContext('2d');
    c.className = 'sbfx-layer';
    c.style.zIndex = z;
    c.setAttribute('aria-hidden', 'true');
    const fit = () => {
      const r = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(innerWidth * r);
      c.height = Math.round(innerHeight * r);
      g.setTransform(r, 0, 0, r, 0, 0);
    };
    fit();
    addEventListener('resize', fit);
    d.body.appendChild(c);
    return { c, g, fade() { removeEventListener('resize', fit); fadeOut(c); } };
  }

  function rain(parent, set, n, dur, sway) {
    const W = innerWidth, H = innerHeight;
    for (let i = 0; i < n; i++) {
      const e = d.createElement('span');
      e.className = 'sbfx-e';
      e.textContent = pick(set);
      e.style.fontSize = rnd(16, 34) + 'px';
      parent.appendChild(e);
      const x = rnd(0, W);
      e.animate([
        { transform: `translate(${x}px,-60px) rotate(0deg)` },
        { transform: `translate(${x + rnd(-sway, sway)}px,${H + 60}px) rotate(${rnd(-360, 360)}deg)` }
      ], { duration: rnd(dur * .5, dur), delay: rnd(0, dur * .4), fill: 'both' });
    }
  }

  const strokeLine = (g, x1, y1, x2, y2, c, a) => {
    g.globalAlpha = a;
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };

  // ---------- theme ----------
  const THEMES = {
    tokyo: { bg: '#0f1020', win: 'rgba(22,23,38,.82)', fg: '#c0caf5', dim: '#7f88ad', green: '#9ece6a', yellow: '#e0af68', red: '#f7768e', blue: '#7aa2f7', mag: '#bb9af7', cyan: '#7dcfff', orange: '#ff9e64' },
    dracula: { bg: '#1e1f29', win: 'rgba(40,42,54,.85)', fg: '#f8f8f2', dim: '#9ea8d8', green: '#50fa7b', yellow: '#f1fa8c', red: '#ff5555', blue: '#9580ff', mag: '#ff79c6', cyan: '#8be9fd', orange: '#ffb86c' },
    matrix: { bg: '#000a02', win: 'rgba(0,16,5,.86)', fg: '#3dff6e', dim: '#29a352', green: '#00ff41', yellow: '#b8ff5c', red: '#d0ff4f', blue: '#00d46a', mag: '#59ff9c', cyan: '#7affc4', orange: '#a6f05a' },
    sunset: { bg: '#1b0f1f', win: 'rgba(46,22,42,.82)', fg: '#ffe6d5', dim: '#c89aab', green: '#9be3a7', yellow: '#ffd166', red: '#ff5d73', blue: '#9d8cff', mag: '#ff5fa2', cyan: '#ffb3c1', orange: '#ff9f43' },
    // light theme: every colour below keeps >= 4.5:1 against the near-white window
    paper: { bg: '#e9e4d8', win: 'rgba(252,249,242,.92)', fg: '#24283b', dim: '#5a5f73', green: '#2a6e2d', yellow: '#7a5600', red: '#b3261e', blue: '#1d5fbf', mag: '#8e3fae', cyan: '#00707a', orange: '#a8470a' }
  };
  const VIBES = { tokyo: 'night (default)', dracula: 'vampire chic', matrix: 'all green, no spoon', sunset: 'golden hour on the balcony', paper: 'light mode, for the brave' };
  const NAMES = Object.keys(THEMES);
  let current = 'tokyo';

  const setTheme = name => {
    const t = THEMES[name];
    Object.keys(t).forEach(k => root.style.setProperty('--' + k, t[k]));
    root.style.colorScheme = name === 'paper' ? 'light' : 'dark';
    current = name;
    try { localStorage.setItem('sb-theme', name); } catch (e) { /* private mode */ }
  };
  const swatch = n => ['green', 'yellow', 'red', 'blue', 'mag', 'cyan', 'orange']
    .map(k => `<span style="color:${THEMES[n][k]}">●</span>`).join('');

  try {
    const saved = localStorage.getItem('sb-theme');
    if (NAMES.includes(saved)) setTheme(saved);
  } catch (e) { /* storage blocked */ }

  add('theme', 'switch the colour theme (tokyo, dracula, matrix, sunset, paper)', args => {
    if (!args) {
      return [span('d', 'themes:'),
        ...NAMES.map(n => `  ${swatch(n)} ${n === current ? span('g', n + ' ✓') + ' '.repeat(8 - n.length) : n.padEnd(10)}${span('d', VIBES[n])}`),
        span('d', 'usage: theme &lt;name&gt; · theme random')];
    }
    let name = args.split(' ')[0];
    if (name === 'random') name = pick(NAMES.filter(n => n !== current));
    if (name === 'default' || name === 'reset') name = 'tokyo';
    if (!NAMES.includes(name)) return [span('r', `no theme "${SB.esc(name)}"`) + span('d', ` · try: ${NAMES.join(', ')}`)];
    setTheme(name);
    return [`${span('g', '✓')} theme → ${span('m', name)} ${swatch(name)}`];
  }, { prefix: true, usage: 'theme <name>' });

  // ---------- swarm ----------
  const SWARM_EMO = ['🏃', '🏃‍♀️', '🏃‍♂️', '🚬', '🚬', '💨', '💨', '🔥'];

  function swarmFx(names) {
    effect('swarm', end => {
      const L = layer('', 80);
      L.innerHTML = '<div class="sbfx-flash"></div><div class="sbfx-words"></div><div class="sbfx-balcony">🌇 balcony</div>';
      const words = L.querySelector('.sbfx-words');
      for (let i = 0; i < 3; i++) {
        const w = d.createElement('div');
        w.className = 'sbfx-word';
        w.textContent = 'SWARM';
        w.style.animationDelay = `${i * .22}s,${i * .22}s,0s`;
        words.appendChild(w);
      }
      const W = innerWidth, H = innerHeight, tx = W - 70, ty = H - 40;
      const n = Math.max(24, Math.min(70, Math.round(W * H / 18000)));
      const tags = names.map(p => '🏃 ' + p);
      const items = tags.concat(tags);
      while (items.length < n) items.push(pick(SWARM_EMO));
      items.forEach((txt, i) => {
        const e = d.createElement('span');
        e.className = i < tags.length * 2 ? 'sbfx-e sbfx-tag' : 'sbfx-e';
        if (i >= tags.length * 2) e.style.fontSize = rnd(20, 44) + 'px';
        e.textContent = txt;
        L.appendChild(e);
        const side = i % 4;
        const x = side === 1 ? W + 50 : side === 3 ? -90 : rnd(0, W);
        const y = side === 0 ? -60 : side === 2 ? H + 50 : rnd(0, H);
        const mx = (x + tx) / 2 + rnd(-.2, .2) * W, my = (y + ty) / 2 + rnd(-.2, .2) * H, rot = rnd(-40, 40);
        e.animate([
          { transform: `translate(${x}px,${y}px) rotate(${rot}deg) scale(1.2)`, opacity: 1 },
          { transform: `translate(${mx}px,${my}px) rotate(${-rot}deg) scale(1)`, opacity: 1, offset: .5 },
          { transform: `translate(${tx}px,${ty}px) rotate(0deg) scale(.2)`, opacity: 0 }
        ], { duration: rnd(1300, 2200), delay: rnd(0, 1300), easing: 'ease-in', fill: 'both' });
      });
      SB.shake();
      SB.boostSmoke(20);
      const timers = [
        setTimeout(() => SB.shake(), 1500),
        setTimeout(() => L.classList.add('sbfx-out'), 3500),
        setTimeout(end, 3950)
      ];
      return () => { timers.forEach(clearTimeout); L.remove(); };
    });
  }

  add('swarm', 'SWARM SWARM SWARM: send everyone to the balcony', async () => {
    const names = crew();
    const done = [span('m', 'everyone → balcony') + ' 🚬💨', span('d', `SWARM SWARM SWARM · meeting point: balcony, ${SB.nextBreak().label}`)];
    if (SB.reduce) return names.map(p => `${span('d', '▸')} swarming ${p} ${span('g', '✓')}`).concat(done);
    swarmFx(names);
    for (const p of names) await SB.step(`swarming ${p} `, '✓', 'g', 450);
    return done;
  });

  // ---------- matrix ----------
  const GLYPHS = Array.from('0101::アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン');

  add('matrix', 'digital rain over the page (Esc or tap to stop)', () => {
    if (SB.reduce) return [span('g', 'wake up, neo. the balcony has you.') + ' ' + span('d', '(rain skipped: reduced motion)')];
    effect('matrix', end => {
      const C = canvasLayer(70), g = C.g, fs = 16;
      C.c.style.pointerEvents = 'auto';
      C.c.style.cursor = 'pointer';
      C.c.title = 'tap to stop';
      const green = cssVar('--green', '#00ff41'), hi = cssVar('--yellow', '#ffffff');
      const cols = [];
      const fit = () => {
        for (let i = cols.length, n = Math.ceil(innerWidth / fs); i < n; i++) cols.push({ y: Math.floor(rnd(-30, 0)), q: '' });
      };
      fit();
      addEventListener('resize', fit);
      let raf = 0, last = 0;
      const tick = now => {
        raf = requestAnimationFrame(tick);
        if (now - last < 50) return;
        last = now;
        g.fillStyle = 'rgba(0,0,0,.08)';
        g.fillRect(0, 0, innerWidth, innerHeight);
        g.font = `${fs}px ui-monospace,Consolas,monospace`;
        const n = Math.ceil(innerWidth / fs);
        for (let i = 0; i < n; i++) {
          const p = cols[i];
          if (!p.q && Math.random() < .003) p.q = '11:00';
          g.fillStyle = p.q ? hi : green;
          g.fillText(p.q ? p.q[0] : pick(GLYPHS), i * fs, p.y * fs);
          if (p.q) p.q = p.q.slice(1);
          if (p.y * fs > innerHeight && Math.random() > .975) {
            p.y = 0;
            p.q = Math.random() < .15 ? '11:00' : '';
          } else p.y++;
        }
      };
      raf = requestAnimationFrame(tick);
      const key = e => { if (e.key === 'Escape') end(); };
      addEventListener('keydown', key);
      C.c.addEventListener('pointerdown', end);
      const t = setTimeout(end, 12000);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(t);
        removeEventListener('keydown', key);
        removeEventListener('resize', fit);
        C.fade();
        if (SB.cmd && (!d.activeElement || d.activeElement === d.body)) SB.cmd.focus({ preventScroll: true });
      };
    });
    return [span('g', 'follow the white rabbit 🐇 … to the balcony'), span('d', 'press Esc or tap to stop')];
  });

  // ---------- party ----------
  const TRACKS = ['Smoke on the Water · Deep Purple', 'Light My Fire · The Doors', 'Smoke Gets in Your Eyes · The Platters', 'Ring of Fire · Johnny Cash', "We Didn't Start the Fire · Billy Joel"];
  const DANCES = ['victor is doing the robot 🤖', 'dan has the aux cable 🎧', 'victor and dan: synchronised moonwalk 🕺🕺', 'dan just invented a new dance move 💃', 'grisha brought a disco ball. nobody asked. everyone is grateful 🪩'];

  add('party', '6 seconds of balcony disco', () => {
    if (SB.reduce) return [span('m', '🪩 party mode skipped: reduced motion is on.'), span('d', 'imagine the music. victor is already dancing.')];
    effect('party', end => {
      const beams = layer('sbfx-beams', 55), fx = layer('', 56);
      fx.innerHTML = '<div class="sbfx-ball">🪩</div>';
      rain(fx, ['🎉', '🎊', '✨', '🪩', '💃', '🕺', '🎶', '🚬', '💨'], Math.min(45, Math.round(innerWidth / 25)), 5000, 120);
      const anims = [];
      d.querySelectorAll('.blob').forEach(b => {
        const f = getComputedStyle(b).filter, base = f && f !== 'none' ? f + ' ' : '';
        anims.push(b.animate([
          { filter: base + 'hue-rotate(0deg) saturate(1.4)' },
          { filter: base + 'hue-rotate(360deg) saturate(1.4)' }
        ], { duration: 1600, iterations: Infinity }));
      });
      // individual translate/rotate properties so the window's own transform (centring) is untouched
      if (SB.win) {
        anims.push(SB.win.animate([
          { translate: '0 0', rotate: '0deg' }, { translate: '0 -10px', rotate: '-1deg' }, { translate: '0 0', rotate: '0deg' },
          { translate: '0 -10px', rotate: '1deg' }, { translate: '0 0', rotate: '0deg' }
        ], { duration: 1000, iterations: Infinity, easing: 'ease-in-out' }));
      }
      const t = setTimeout(end, 6000);
      return () => {
        clearTimeout(t);
        anims.forEach(a => a.cancel());
        fadeOut(beams);
        fadeOut(fx);
      };
    });
    return [span('m', '🪩 PARTY MODE') + span('d', ' · 6 s'), `${span('d', 'now playing:')} ${span('y', pick(TRACKS))}`, span('d', pick(DANCES))];
  });

  // ---------- cowsay ----------
  function wrap(text, w) {
    const out = [];
    let line = '';
    for (let word of text.split(/\s+/)) {
      while (word.length > w) {
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, w));
        word = word.slice(w);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= w) line += ' ' + word;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
    return out.length ? out : [''];
  }

  add('cowsay', 'a cow says your thing (default: 11:00?)', (args, ctx) => {
    const lines = wrap(((ctx && ctx.rawArgs) || '').trim() || '11:00?', 36);
    const w = Math.max(...lines.map(l => l.length));
    const pad = l => l + ' '.repeat(w - l.length);
    const last = lines.length - 1;
    const body = lines.length === 1 ? [`< ${lines[0]} >`] : lines.map((l, i) => {
      const [a, b] = i === 0 ? ['/', '\\'] : i === last ? ['\\', '/'] : ['|', '|'];
      return `${a} ${pad(l)} ${b}`;
    });
    return [' ' + '_'.repeat(w + 2), ...body, ' ' + '-'.repeat(w + 2),
      '        \\   ^__^',
      '         \\  (oo)\\_______',
      '            (__)\\       )\\/\\',
      '                ||----w |',
      '                ||     ||'].map(l => SB.esc(l));
  }, { prefix: true, usage: 'cowsay <text>' });

  // ---------- fortune ----------
  const FORTUNES = [
    'A smoke break shared is a meeting avoided.',
    'Your build will go green at exactly 10:59. Coincidence? No.',
    'Victor already has a jacket on. You are late.',
    'Grisha is already outside. Grisha was always already outside.',
    "Dan's \"five minutes\" are measured in balcony time, a different unit entirely.",
    'The best ideas in this office were born on the balcony.',
    'Who breaks alone, merges alone.',
    'A stand-up held outside is called a smoke-up.',
    "Today's forecast: 100% chance of 11:00.",
    'Your pull request will be approved between two puffs.',
    'Fortune favours the one holding the lighter.',
    'Victor and Dan are a distributed system: eventually consistent, always on the balcony.',
    'Rubber duck debugging works better with fresh air.',
    'Code review is just gossip with line numbers. Take it outside.',
    'You will find the bug the moment you step away from the keyboard.',
    'The cookie says: take the break. The cookie is never wrong.',
    'An unexpected colleague will ask "11:00?". Say yes.'
  ];

  add('fortune', 'crack open a smoke-break fortune cookie', () => [
    `🥠 ${span('y', SB.esc(pick(FORTUNES)))}`,
    span('d', `lucky numbers: 11 · 00 · ${1 + Math.floor(Math.random() * 99)}`)
  ]);

  // ---------- fireworks ----------
  add('fireworks', 'celebrate 11:00 with fireworks', () => {
    if (SB.reduce) {
      return [
        span('y', "        .  '  .  '"),
        span('o', "     '  \\   |   /  '"),
        span('m', '   - -   11:00   - -'),
        span('c', '     .  /   |   \\  .'),
        span('g', "        '  .  '  ."),
        span('d', '(static fireworks: reduced motion is on)')];
    }
    effect('fireworks', end => {
      const C = canvasLayer(65), g = C.g;
      const palette = ['--red', '--yellow', '--green', '--cyan', '--blue', '--mag', '--orange'].map(v => cssVar(v, '#ffffff'));
      const cap = innerWidth < 640 ? 250 : 600, G = 400;
      const rockets = [], sparks = [];
      const t0 = performance.now();
      let prev = t0, next = 0, raf = 0;
      const tick = now => {
        raf = requestAnimationFrame(tick);
        const dt = Math.min(.05, Math.max(0, now - prev) / 1000), t = now - t0, W = innerWidth, H = innerHeight;
        prev = now;
        if (t < 3000 && t >= next) {
          next = t + rnd(200, 420);
          rockets.push({ x: rnd(.15, .85) * W, y: H, vx: rnd(-30, 30), vy: -Math.sqrt(2 * G * H * rnd(.5, .8)), c: pick(palette) });
        }
        g.clearRect(0, 0, W, H);
        g.globalCompositeOperation = 'lighter';
        g.lineWidth = 2;
        g.lineCap = 'round';
        for (let i = rockets.length; i--;) {
          const r = rockets[i];
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          r.vy += G * dt;
          strokeLine(g, r.x, r.y, r.x - r.vx * .05, r.y - r.vy * .05, r.c, 1);
          if (r.vy < -20) continue;
          rockets.splice(i, 1);
          const k = Math.min(70, cap - sparks.length), c2 = pick(palette);
          for (let j = 0; j < k; j++) {
            const a = Math.PI * 2 * j / k, s = rnd(60, 240);
            sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(.9, 1.6), age: 0, c: j % 3 ? r.c : c2 });
          }
        }
        const drag = Math.pow(.3, dt);
        for (let i = sparks.length; i--;) {
          const p = sparks[i];
          p.age += dt;
          if (p.age >= p.life) { sparks.splice(i, 1); continue; }
          p.vx *= drag;
          p.vy = p.vy * drag + 90 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          strokeLine(g, p.x, p.y, p.x - p.vx * .04, p.y - p.vy * .04, p.c, 1 - p.age / p.life);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        if ((t > 3000 && !rockets.length && !sparks.length) || t > 8000) end();
      };
      raf = requestAnimationFrame(tick);
      return () => { cancelAnimationFrame(raf); C.fade(); };
    });
    return [span('y', `🎆 ${SB.nextBreak().label} detected, launching celebratory fireworks…`), span('d', 'victor: "ooh". dan: "aah".')];
  });

  // ---------- extras ----------
  add('snow', 'let it snow on the balcony', () => {
    const msg = [span('c', '❄ forecast for 11:00: light snow, heavy smoke.'), span('d', 'bring a jacket to the balcony 🧥')];
    if (SB.reduce) return msg;
    effect('snow', end => {
      const L = layer('', 58);
      L.style.color = 'var(--cyan,#7dcfff)';
      rain(L, ['❄️', '❅', '❆', '❄'], Math.min(60, Math.round(innerWidth / 20)), 8000, 80);
      const t = setTimeout(end, 9000);
      return () => { clearTimeout(t); fadeOut(L); };
    });
    return msg;
  });

  const RAINBOW = ['r', 'o', 'y', 'g', 'c', 'b', 'm'];
  add('rainbow', 'paint some text in rainbow colours', (args, ctx) => {
    const text = ((ctx && ctx.rawArgs) || '').trim() || '11:00? 🚬💨';
    let i = 0;
    return [Array.from(text).map(ch => (ch.trim() ? span(RAINBOW[i++ % 7], SB.esc(ch)) : ch)).join('')];
  }, { prefix: true, usage: 'rainbow <text>' });
})();
