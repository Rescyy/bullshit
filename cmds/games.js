(() => {
  const SB = window.SB;
  const tr = L10n.tr;
  const G = 'games';
  const { pick, span: s } = SB;
  const cap = n => SB.esc(n.charAt(0).toUpperCase() + n.slice(1));
  const crew = () => SB.state.people;
  const isQuit = a => a === '' || a === 'q' || a === 'quit' || a === 'exit';
  const shuffle = a => {
    const r = [...a];
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  };
  // hidden from screen readers while it animates, so the live region reads only the final frame
  const spin = async (el, frames, render, ms = 70) => {
    el.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < frames; i++) {
      el.innerHTML = render(i);
      await SB.sleep(ms);
    }
    el.removeAttribute('aria-hidden');
  };

  // ---------- lighter ----------
  const FLICK_FAILS = L10n.list('lighter.fail');
  const FLAME = [
    s('y', '     )'),
    s('o', '    ( )'),
    s('r', '   ( ( )'),
    s('o', '    \\_/'),
    s('d', '    |=|'),
    s('d', '    | |'),
    s('d', "    '-'"),
  ].join('\n');

  SB.add('lighter', async () => {
    const fails = shuffle(FLICK_FAILS);
    SB.print(`🔥 ${tr('lighter.start', { key: s('c', 'f') })} ${s('d', tr('lighter.give-up'))}`);
    for (let i = 1; ; i++) {  // ends by flick 11 at the latest: the chance below reaches 1
      const a = (await SB.ask(s('d', tr('lighter.flick', { n: i })))).trim().toLowerCase();
      if (isQuit(a)) return [s('d', tr('lighter.pocket', { n: i - 1 }))];
      if (Math.random() < 0.12 + i * 0.08) {
        SB.boostSmoke(10);
        return [FLAME, s('g', tr('lighter.lit', { n: i }))];
      }
      SB.print(s(i % 2 ? 'o' : 'y', '✦ ') + fails[(i - 1) % fails.length]);
    }
  }, { help: tr('help.lighter'), group: G });

  // ---------- rock paper scissors ----------
  const MOVES = { rock: '🪨', paper: '📄', scissors: '✂️' };
  const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const ALIAS = { r: 'rock', p: 'paper', s: 'scissors' };

  SB.add('rps', async args => {
    let m = args ? args.split(' ')[0] : (await SB.ask(tr('rps.ask', { rock: s('c', 'rock'), paper: s('c', 'paper'), scissors: s('c', 'scissors') }))).trim().toLowerCase();
    if (!m) return [s('d', tr('rps.forfeit'))];
    if (Object.hasOwn(ALIAS, m)) m = ALIAS[m];
    if (!Object.hasOwn(MOVES, m)) return [`${s('r', tr('rps.bad-move', { move: SB.esc(m) }))} ${tr('common.usage')} ${s('y', SB.esc('rps <rock|paper|scissors>'))}`];
    const others = crew().filter(p => p !== SB.state.me);
    const foe = cap(pick(others.length ? others : crew()));  // you are in the crew too; play yourself only if alone
    const fm = pick(Object.keys(MOVES));
    await SB.step(tr('rps.thinking', { name: foe }) + ' ', tr('rps.ready'), 'y', 600);
    const lines = [`${tr('common.you')} ${MOVES[m]} ${s('c', m)}   vs   ${s('m', fm)} ${MOVES[fm]} ${foe}`];
    if (fm === m) lines.push(s('y', tr('rps.draw', { name: foe })));
    else if (BEATS[m] === fm) lines.push(s('g', tr('rps.win', { name: foe })));
    else lines.push(s('r', tr('rps.lose', { name: foe })));
    return lines;
  }, { help: tr('help.rps'), usage: 'rps <rock|paper|scissors>', group: G, prefix: true });

  // ---------- magic 8-ball ----------
  const BALL_YES = L10n.list('ball.yes');
  const BALL_MEH = L10n.list('ball.meh');
  const BALL_NO = L10n.list('ball.no');

  SB.add('8ball', async (args, ctx) => {
    const q = ((ctx && ctx.rawArgs) || args || '').trim() || (await SB.ask(`🎱 ${tr('ball.ask', { ball: s('m', tr('ball.name')) })}`)).trim();
    if (!q) return [s('d', tr('ball.empty'))];
    SB.shake();
    await SB.step(tr('ball.shaking') + ' ', tr('ball.settled'), 'm', 800);
    const r = Math.random();
    const [cls, answer] = r < 0.65 ? ['g', pick(BALL_YES)] : r < 0.9 ? ['y', pick(BALL_MEH)] : ['o', pick(BALL_NO)];
    return [`${s('d', tr('ball.you-asked'))} ${SB.esc(q)}`, `🎱 ${s(cls, answer)}`];
  }, { help: tr('help.8ball'), usage: '8ball <question>', group: G, prefix: true });

  // ---------- roll for the lighter ----------
  const DIE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

  SB.add('roll', async () => {
    const me = (SB.state.me || '').trim();
    const names = [...crew()];
    if (me && !names.some(n => n.toLowerCase() === me.toLowerCase())) names.push(me);
    const label = n => cap(n) + (n === me ? s('d', ' ' + tr('common.you-paren')) : '');
    SB.print(`🎲 ${tr('roll.start', { lighter: s('o', tr('roll.lighter')) })} ${s('d', tr('roll.lowest'))}`);
    let pool = names;
    for (let round = 1; round <= 5; round++) {
      const el = SB.print('');
      const rolls = pool.map(() => 1 + Math.floor(Math.random() * 6));
      await spin(el, 10, () => pool.map(n => `${label(n)} ${pick(DIE)}`).join('    '));
      el.innerHTML = pool.map((n, i) => `${label(n)} ${s('y', `${DIE[rolls[i] - 1]} ${rolls[i]}`)}`).join('    ');
      const min = Math.min(...rolls);
      const losers = pool.filter((_, i) => rolls[i] === min);
      if (losers.length === 1) return [`🔥 ${tr('roll.loser', { name: s('o', label(losers[0])) })} ${s('d', tr('roll.no-appeals'))}`];
      SB.print(s('y', tr('roll.tie', { n: min, names: losers.map(cap).join(' & ') })));
      pool = losers;
    }
    return [s('g', tr('roll.five-ties'))];
  }, { help: tr('help.roll'), group: G });

  // ---------- quiz ----------
  // options that are code or times stay literal; a is the index of the right option
  const QUIZ = [
    { q: tr('quiz.time'), o: ['10:59', '11:00', tr('quiz.time-3'), tr('quiz.time-4')], a: 1 },
    { q: tr('quiz.418'), o: [tr('quiz.418-1'), tr('quiz.418-2'), tr('quiz.418-3'), tr('quiz.418-4')], a: 0 },
    { q: tr('quiz.method'), o: ['PATCH', 'OPTIONS', 'SMOKE', 'HEAD'], a: 2 },
    { q: tr('quiz.nan'), o: ["'NaN'", "'undefined'", "'smoke'", "'number'"], a: 3 },
    { q: tr('quiz.quick'), o: [tr('quiz.quick-1'), tr('quiz.quick-2'), tr('quiz.quick-3'), tr('quiz.quick-4')], a: 3 },
    { q: tr('quiz.bug'), o: [tr('quiz.bug-1'), tr('quiz.bug-2'), tr('quiz.bug-3'), tr('quiz.bug-4')], a: 1 },
    { q: tr('quiz.undo'), o: ['git push --force', 'git reset --soft HEAD~1', 'rm -rf .git', 'git blame --everyone'], a: 1 },
    { q: tr('quiz.emoji'), o: ['🚬', '💨', '☕', tr('quiz.emoji-4')], a: 3 },
  ];
  const VERDICT = L10n.list('quiz.verdict');  // one per score, 0 to 3

  SB.add('quiz', async () => {
    const qs = shuffle(QUIZ).slice(0, 3);
    let score = 0;
    for (let i = 0; i < qs.length; i++) {
      const { q, o, a } = qs[i];
      const opts = o.map((t, j) => `  ${s('c', 'abcd'[j])}) ${SB.esc(t)}`).join('\n');
      const raw = (await SB.ask(`${s('y', `Q${i + 1}/3`)} ${SB.esc(q)}\n${opts}\n${s('d', tr('quiz.answer-hint'))}`)).trim().toLowerCase();
      if (raw === '') return [s('d', tr('quiz.abandoned', { score, total: i }))];
      const pickIdx = 'abcd'.indexOf(raw[0]) >= 0 ? 'abcd'.indexOf(raw[0]) : Number(raw) - 1;
      if (pickIdx === a) {
        score++;
        SB.print(s('g', tr('quiz.correct')));
      } else {
        SB.print(s('r', tr('quiz.wrong', { answer: `${'abcd'[a]}) ${SB.esc(o[a])}` })));
      }
    }
    return [tr('quiz.score', { score: s('y', `${score}/3`) }),
      tr('quiz.verdict-label', { verdict: s(score === 3 ? 'g' : score ? 'c' : 'o', VERDICT[score] || '') })];
  }, { help: tr('help.quiz'), group: G });

  // ---------- guess ----------
  const HIGHER = L10n.list('guess.higher');
  const LOWER = L10n.list('guess.lower');

  SB.add('guess', async () => {
    const n = 1 + Math.floor(Math.random() * 60);
    SB.print(`⏱️  ${tr('guess.start', { dan: s('c', 'Dan') })} ${s('d', tr('guess.rules'))}`);
    for (let t = 1; t <= 6;) {
      const raw = (await SB.ask(s('d', tr('guess.prompt', { n: t })))).trim().toLowerCase();
      if (isQuit(raw)) return [s('d', tr('guess.gave-up', { n }))];
      const g = Number(raw);
      if (!Number.isInteger(g) || g < 1 || g > 60) {
        SB.print(s('r', tr('guess.invalid')));
        continue;
      }
      if (g === n) return [s('g', tr('guess.right', { n }))];
      SB.print(g < n ? `${s('y', tr('guess.higher-label'))} ${s('d', `— ${pick(HIGHER)}`)}` : `${s('y', tr('guess.lower-label'))} ${s('d', `— ${pick(LOWER)}`)}`);
      t++;
    }
    return [s('o', tr('guess.out', { n }))];
  }, { help: tr('help.guess'), group: G });

  // ---------- slots ----------
  const REELS = ['🚬', '💨', '🔥', '☕', '🍩'];

  SB.add('slots', async () => {
    // ponytail: 8% forced jackpot so people actually see it; fair odds would be 1/125
    const res = Math.random() < 0.08 ? ['🚬', '🚬', '🚬'] : [pick(REELS), pick(REELS), pick(REELS)];
    const frame = stop => `🎰 [ ${res.map((r, i) => (i < stop ? r : pick(REELS))).join(' | ')} ]`;
    const el = SB.print('');
    for (let stop = 0; stop < 3; stop++) await spin(el, 7, () => frame(stop), 60);
    el.innerHTML = frame(3);
    const same = new Set(res).size;
    if (same === 1 && res[0] === '🚬') {
      SB.shake();
      SB.boostSmoke(20);
      return [s('g', tr('slots.jackpot'))];
    }
    if (same === 1) return [s('y', tr('slots.triple', { symbol: res[0] }))];
    if (same === 2) return [s('c', tr('slots.two'))];
    return [s('d', tr('slots.nothing'))];
  }, { help: tr('help.slots'), group: G });

  // ---------- coin ----------
  SB.add('coin', async () => {
    const heads = Math.random() < 0.5;
    const el = SB.print('');
    await spin(el, 12, i => `🪙 ${tr('coin.flipping', { face: '◐◓◑◒'[i % 4] })}`, 70);
    el.innerHTML = `🪙 ${s('y', heads ? tr('coin.heads') : tr('coin.tails'))}`;
    return [heads
      ? s('g', tr('coin.heads-go'))
      : s('g', tr('coin.tails-go') + ' ') + s('d', tr('coin.not-in-charge'))];
  }, { help: tr('help.coin'), group: G });
})();
