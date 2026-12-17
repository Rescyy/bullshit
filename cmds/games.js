(() => {
  const SB = window.SB;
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
  const FLICK_FAILS = [
    'pfft. sparks. beautiful, useless sparks ✨',
    'click. nothing. it has been "almost out of gas" since March.',
    'a gust of wind appears out of nowhere. indoors.',
    'tiny flame... and gone. blink and you missed it.',
    'your thumb slips. the lighter judges you silently.',
    'click-click-click. it is tapping morse code: G-O O-U-T-S-I-D-E',
    'the flint has opened a Jira ticket: "thumb too gentle".',
    'Victor, from across the room: "other way up."',
    'Dan: "need a hand?" (from 2 floors away)',
    'Grisha hands you a lighter. it is also empty.',
    'it lit! no wait, that was the sun reflecting off your mug.',
  ];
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
    SB.print(`🔥 lighter in hand. type ${s('c', 'f')} + Enter to flick ${s('d', '(q or Esc to give up)')}`);
    for (let i = 1; ; i++) {  // ends by flick 11 at the latest: the chance below reaches 1
      const a = (await SB.ask(s('d', `flick #${i} ›`))).trim().toLowerCase();
      if (isQuit(a)) return [s('d', `you pocket the lighter after ${i - 1} flick(s). someone else will have one. probably.`)];
      if (Math.random() < 0.12 + i * 0.08) {
        SB.boostSmoke(10);
        return [FLAME, s('g', `it lights on flick #${i}! 11:00 is officially go. 💨`)];
      }
      SB.print(s(i % 2 ? 'o' : 'y', '✦ ') + fails[(i - 1) % fails.length]);
    }
  }, { help: 'flick a lighter until it lights (or your thumb gives up)', group: G });

  // ---------- rock paper scissors ----------
  const MOVES = { rock: '🪨', paper: '📄', scissors: '✂️' };
  const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const ALIAS = { r: 'rock', p: 'paper', s: 'scissors' };

  SB.add('rps', async args => {
    let m = args ? args.split(' ')[0] : (await SB.ask(`${s('c', 'rock')}, ${s('c', 'paper')} or ${s('c', 'scissors')}?`)).trim().toLowerCase();
    if (!m) return [s('d', 'match forfeited. nobody buys coffee. sad.')];
    if (Object.hasOwn(ALIAS, m)) m = ALIAS[m];
    if (!Object.hasOwn(MOVES, m)) return [`${s('r', `"${SB.esc(m)}" is not a move.`)} usage: ${s('y', SB.esc('rps <rock|paper|scissors>'))}`];
    const others = crew().filter(p => p !== SB.state.me);
    const foe = cap(pick(others.length ? others : crew()));  // you are in the crew too; play yourself only if alone
    const fm = pick(Object.keys(MOVES));
    await SB.step(`${foe} is thinking really hard `, 'ready', 'y', 600);
    const lines = [`you ${MOVES[m]} ${s('c', m)}   vs   ${s('m', fm)} ${MOVES[fm]} ${foe}`];
    if (fm === m) lines.push(s('y', `draw! you and ${foe} split the next coffee ☕ (half a cup each, very agile)`));
    else if (BEATS[m] === fm) lines.push(s('g', `you win! ${foe} buys the next coffee ☕`));
    else lines.push(s('r', `${foe} wins. you are buying the next coffee ☕ — ask how they take it.`));
    return lines;
  }, { help: 'rock paper scissors vs the crew, loser buys the coffee', usage: 'rps <rock|paper|scissors>', group: G, prefix: true });

  // ---------- magic 8-ball ----------
  const BALL_YES = [
    'It is certain. 11:00. Outside.',
    'Signs point to the smoking area.',
    'Without a doubt. Grab your jacket.',
    'Outlook good. Weather: questionable. Go anyway.',
    'Yes. Victor is already holding the door.',
    'Yes. Dan says "on my way" (true, for once).',
    'Yes. Grisha has already saved you a spot.',
    'The smoke has spoken: yes. 💨',
    'As I see it, yes. I see it through a small cloud.',
  ];
  const BALL_MEH = [
    'Reply hazy. Step outside and ask again.',
    'Ask again after the smoke break.',
    'Cannot predict now. The 8-ball needs fresh air.',
    'Concentrate and ask again, preferably at 11:00.',
  ];
  const BALL_NO = [
    'My sources say no. My sources are indoors. Ignore them.',
    "Very doubtful. But it's 11:00, so... go.",
  ];

  SB.add('8ball', async (args, ctx) => {
    const q = ((ctx && ctx.rawArgs) || args || '').trim() || (await SB.ask(`🎱 ask the ${s('m', 'magic 8-ball')} a yes/no question:`)).trim();
    if (!q) return [s('d', 'the 8-ball stares back. ask it something.')];
    SB.shake();
    await SB.step('shaking the 8-ball ', 'settled', 'm', 800);
    const r = Math.random();
    const [cls, answer] = r < 0.65 ? ['g', pick(BALL_YES)] : r < 0.9 ? ['y', pick(BALL_MEH)] : ['o', pick(BALL_NO)];
    return [`${s('d', 'you asked:')} ${SB.esc(q)}`, `🎱 ${s(cls, answer)}`];
  }, { help: 'ask the magic 8-ball (it has strong opinions about 11:00)', usage: '8ball <question>', group: G, prefix: true });

  // ---------- roll for the lighter ----------
  const DIE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

  SB.add('roll', async () => {
    const me = (SB.state.me || '').trim();
    const names = [...crew()];
    if (me && !names.some(n => n.toLowerCase() === me.toLowerCase())) names.push(me);
    const label = n => cap(n) + (n === me ? s('d', ' (you)') : '');
    SB.print(`🎲 rolling to decide who brings the ${s('o', 'lighter')}... ${s('d', '(lowest roll brings it)')}`);
    let pool = names;
    for (let round = 1; round <= 5; round++) {
      const el = SB.print('');
      const rolls = pool.map(() => 1 + Math.floor(Math.random() * 6));
      await spin(el, 10, () => pool.map(n => `${label(n)} ${pick(DIE)}`).join('    '));
      el.innerHTML = pool.map((n, i) => `${label(n)} ${s('y', `${DIE[rolls[i] - 1]} ${rolls[i]}`)}`).join('    ');
      const min = Math.min(...rolls);
      const losers = pool.filter((_, i) => rolls[i] === min);
      if (losers.length === 1) return [`🔥 ${s('o', label(losers[0]))} brings the lighter. ${s('d', 'no appeals. the dice have spoken.')}`];
      SB.print(s('y', `tie at ${min} between ${losers.map(cap).join(' & ')}! sudden death...`));
      pool = losers;
    }
    return [s('g', 'five ties in a row. everyone brings a lighter. redundancy is good architecture.')];
  }, { help: 'roll dice to decide who brings the lighter', group: G });

  // ---------- quiz ----------
  const QUIZ = [
    { q: 'What time is the smoke break?', o: ['10:59', '11:00', 'whenever the build is green', 'after "one last thing"'], a: 1 },
    { q: 'What does HTTP 418 mean?', o: ["I'm a teapot", 'Smoke detected', 'Gone outside', 'Too many breaks'], a: 0 },
    { q: 'Which of these is NOT a real HTTP method?', o: ['PATCH', 'OPTIONS', 'SMOKE', 'HEAD'], a: 2 },
    { q: 'In JavaScript, typeof NaN is...', o: ["'NaN'", "'undefined'", "'smoke'", "'number'"], a: 3 },
    { q: 'How long is a "quick 5-minute" break?', o: ['5 minutes', '7 minutes', '12 minutes', 'yes'], a: 3 },
    { q: 'Best way to fix a bug found at 10:58?', o: ['hotfix straight to prod', 'go outside at 11:00 and think about it', 'blame the cache', 'rewrite it in Rust'], a: 1 },
    { q: 'Undo your last local commit but keep the changes:', o: ['git push --force', 'git reset --soft HEAD~1', 'rm -rf .git', 'git blame --everyone'], a: 1 },
    { q: 'Which emoji best describes 11:00?', o: ['🚬', '💨', '☕', 'all of them'], a: 3 },
  ];
  const VERDICT = [
    "intern. you're on coffee duty until further notice ☕",
    'junior smoke-break engineer. you get to carry the lighter.',
    'mid-level. promotion review scheduled for 11:00.',
    'Principal Smoke Break Architect 🏆 Victor and Dan salute you.',
  ];

  SB.add('quiz', async () => {
    const qs = shuffle(QUIZ).slice(0, 3);
    let score = 0;
    for (let i = 0; i < qs.length; i++) {
      const { q, o, a } = qs[i];
      const opts = o.map((t, j) => `  ${s('c', 'abcd'[j])}) ${SB.esc(t)}`).join('\n');
      const raw = (await SB.ask(`${s('y', `Q${i + 1}/3`)} ${SB.esc(q)}\n${opts}\n${s('d', 'answer a-d (Esc to quit):')}`)).trim().toLowerCase();
      if (raw === '') return [s('d', `quiz abandoned at ${score}/${i}. the smoke break waits for no one.`)];
      const pickIdx = 'abcd'.indexOf(raw[0]) >= 0 ? 'abcd'.indexOf(raw[0]) : Number(raw) - 1;
      if (pickIdx === a) {
        score++;
        SB.print(s('g', '✔ correct!'));
      } else {
        SB.print(s('r', `✘ nope, it's ${'abcd'[a]}) ${SB.esc(o[a])}`));
      }
    }
    return [`score: ${s('y', `${score}/3`)}`, `verdict: ${s(score === 3 ? 'g' : score ? 'c' : 'o', VERDICT[score])}`];
  }, { help: '3-question smoke-break & dev trivia', group: G });

  // ---------- guess ----------
  const HIGHER = [
    'Dan is still looking for a jacket',
    'Dan is "just finishing one thing"',
    'Dan stopped to say hi to Grisha',
    'the lift is taking the scenic route',
  ];
  const LOWER = [
    'Dan is faster than you think (today)',
    'Dan is already in the lift',
    'Dan took the stairs. two at a time.',
    'Dan can smell 11:00 from here',
  ];

  SB.add('guess', async () => {
    const n = 1 + Math.floor(Math.random() * 60);
    SB.print(`⏱️  how many minutes until ${s('c', 'Dan')} actually shows up? ${s('d', '(1-60, 6 tries, q to quit)')}`);
    for (let t = 1; t <= 6;) {
      const raw = (await SB.ask(s('d', `guess ${t}/6 ›`))).trim().toLowerCase();
      if (isQuit(raw)) return [s('d', `you gave up. it was ${n} minutes. Dan says hi.`)];
      const g = Number(raw);
      if (!Number.isInteger(g) || g < 1 || g > 60) {
        SB.print(s('r', 'a whole number between 1 and 60, please.'));
        continue;
      }
      if (g === n) return [s('g', `🎯 ${n} minutes! you know Dan too well. right on cue.`)];
      SB.print(g < n ? `${s('y', 'higher ⬆')} ${s('d', `— ${pick(HIGHER)}`)}` : `${s('y', 'lower ⬇')} ${s('d', `— ${pick(LOWER)}`)}`);
      t++;
    }
    return [s('o', `out of guesses! it was ${n} minutes. Dan arrives with a 🍩 as an apology.`)];
  }, { help: 'guess how many minutes until Dan actually shows up', group: G });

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
      return [s('g', 'JACKPOT! 🚬🚬🚬 break extended by 5 minutes (not legally binding).')];
    }
    if (same === 1) return [s('y', `triple ${res[0]}! nice, but only 🚬🚬🚬 hits the jackpot.`)];
    if (same === 2) return [s('c', 'two out of three. so close you can smell it.')];
    return [s('d', 'nothing. the house always wins. the house is the 11:00 meeting.')];
  }, { help: 'spin the smoke-break slot machine (🚬🚬🚬 = jackpot)', group: G });

  // ---------- coin ----------
  SB.add('coin', async () => {
    const heads = Math.random() < 0.5;
    const el = SB.print('');
    await spin(el, 12, i => `🪙 flipping ${'◐◓◑◒'[i % 4]}`, 70);
    el.innerHTML = `🪙 ${s('y', heads ? 'HEADS' : 'TAILS')}`;
    return [heads
      ? s('g', 'heads → go now. 💨')
      : s('g', 'tails → go anyway. 💨 ') + s('d', '(the coin was never really in charge)')];
  }, { help: 'flip a coin: heads = go now, tails = go anyway', group: G });
})();
