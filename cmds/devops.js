(() => {
  'use strict';
  const SB = window.SB;

  const group = 'devops';
  const { esc, pick, span: c } = SB;
  const pad = (s, n) => (s.length > n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
  const raw = ctx => ((ctx && ctx.rawArgs) || '').trim();
  const st = () => SB.state;
  const me = () => st().me || 'guest';
  const people = () => st().people;
  const rsvp = n => st().rsvp[n];
  const usage = s => [c('y', 'usage: ' + s)];

  const at = h => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };
  const dur = ms => { const m = Math.max(0, Math.floor(ms / 6e4)); return m < 60 ? m + 'm' : `${Math.floor(m / 60)}h ${m % 60}m`; };
  const nb = () => SB.nextBreak();
  function tillNextBreak() {
    const b = nb();
    if (b.now) return `it is ${b.label}. GO.`;
    return dur(b.start - new Date() + 59999) + ' till ' + b.label;
  }

  // ---- top / ps / kill ----
  const killed = new Set();
  const PIDS = { 420: 'lighter', 9999: 'standup', 1: 'smoke-break', 13: 'motivation' };
  const pidName = t => (Object.hasOwn(PIDS, t) && PIDS[t]) || (/^\d+$/.test(t) && people()[t - 1100]) || t;
  const mood = n => (rsvp(n) === 'yes' ? 'smoking' : rsvp(n) === 'no' ? 'coding' : 'idle');

  function psTable() {
    const cpu = (lo, hi) => (lo + Math.random() * (hi - lo)).toFixed(1);
    const rows = [
      ...people().map((p, i) => [1100 + i, p, cpu(20, 45), mood(p), p + '.exe', 'g']),
      [420, 'root', cpu(1, 11), 'lit', 'lighter.service', 'o'],
      [9999, 'calendar', '99.9', 'meeting', 'standup.exe', 'r'],
      [1, 'root', '0.0', 'waiting', 'smoke-break', 'y'],
      [13, me(), '0.0', 'zombie', 'motivation.dll', 'd'],
    ].filter(r => !killed.has(pidName(String(r[0]))));
    const row = (pid, user, p, s, cmd) => `${String(pid).padStart(5)} ${esc(pad(user, 8))} ${p.padStart(5)} ${pad(s, 8)} ${esc(cmd)}`;
    return [c('b', row('PID', 'USER', 'CPU%', 'STATE', 'COMMAND')), ...rows.map(r => c(r[5], row(...r)))].join('\n');
  }

  SB.add(['top', 'ps'], async (args, ctx) => {
    const el = SB.print(psTable());
    if (!/^top\b/.test((ctx && ctx.input) || '')) return;
    el.setAttribute('aria-hidden', 'true');  // the live region would read the whole table on every refresh
    for (let i = 0; i < 5; i++) { await SB.sleep(700); el.innerHTML = psTable(); }
    el.removeAttribute('aria-hidden');
    return [c('d', `load: standup.exe · ${tillNextBreak()}`), c('d', 'top exited on its own. it also wants a break.')];
  }, { help: 'who is eating the CPU (spoiler: standup.exe)', group, prefix: true });

  SB.add('kill', args => {
    const t = pidName(args.replace(/^-(9|kill|term)\s*/, '').replace(/\.(exe|dll|service)$/, '').trim());
    if (!t) return usage('kill <process>   (see: ps)');
    if (/^(smoke-?break|smoke|break|11:?00)$/.test(t)) {
      SB.shake();
      return [c('r', 'kill: (1) smoke-break - permission denied'), c('d', 'protected by office tradition since forever.')];
    }
    if (t === 'standup') {
      killed.add('standup');
      return [c('g', '[9999] standup.exe terminated.'), c('d', 'calendar freed up. nobody is upset.')];
    }
    if (t === 'motivation') return [c('y', 'kill: motivation.dll is already a zombie'), c('d', 'it respawns at 11:00.')];
    if (t === 'lighter') return [c('o', 'lighter.service ignored SIGTERM. it just flickers.')];
    if (people().includes(t)) return [c('r', `kill: refusing to kill ${esc(t)}.exe: critical team process`), c('d', `try: ping ${esc(t)}`)];
    return [c('r', `kill: (${esc(t)}) - no such process`)];
  }, { help: 'terminate a process (some are protected)', usage: 'kill <process>', group, prefix: true });

  // ---- ping / ssh ----
  SB.add('ping', async (args, ctx) => {
    const r0 = (raw(ctx).split(/\s+/)[0] || 'victor').replace(/^@/, '');
    const t = r0.toLowerCase();
    const name = esc(r0);
    const PLANS = {
      victor: [[11, ''], [9, 'already by the door'], [11, ''], [11, 'lighter: ready']],
      dan: [[4800, 'probably in a meeting'], [3100, 'still in the meeting'], [1100, 'meeting ran over'], [11, '"omw"']],
      balcony: [[1100, 'it is outside, give it a sec'], [11, ''], [11, ''], [11, 'fresh air: 100%']],
    };
    const self = ['localhost', '127.0.0.1', 'me', 'self', 'you', me().toLowerCase()].includes(t);
    const plan = self ? [[0.01, 'you are here'], [0.01, ''], [0.01, ''], [0.01, 'still you']]
      : (Object.hasOwn(PLANS, t) && PLANS[t]) || (people().includes(t) ? [0, 0, 0, 0].map(() => [Math.round(20 + Math.random() * 400), '']) : null);
    SB.print(c('d', `PING ${name} (10.11.0.0): 56 data bytes`));
    for (let i = 0; i < 4; i++) {
      await SB.sleep(600);
      if (!plan) { SB.print(c('r', `Request timeout for icmp_seq ${i + 1}`)); continue; }
      let [ms, note] = plan[i];
      if (i === 3 && rsvp(t) === 'yes') note = `rsvp: yes, see you at ${nb().label}`;
      if (i === 3 && rsvp(t) === 'no') note = 'auto-reply: busy today, maybe tomorrow';
      const k = ms < 100 ? 'g' : ms < 1000 ? 'y' : 'r';
      SB.print(`64 bytes from ${name}: icmp_seq=${i + 1} time=${c(k, ms + 'ms')}${note ? ' ' + c('d', '· ' + note) : ''}`);
    }
    return [
      c('d', `--- ${name} ping statistics ---`),
      `4 packets transmitted, ${plan ? 4 : 0} received, ${plan ? 0 : 100}% smoke loss`,
      ...(plan ? [] : [c('y', `${name} is offline. maybe not a smoker. maybe wfh.`)]),
    ];
  }, { help: 'check if a colleague is reachable (default: victor)', usage: 'ping <name>', group, prefix: true });

  SB.add('ssh', async (args, ctx) => {
    const r0 = raw(ctx).split(/\s+/)[0];
    if (!r0) return usage('ssh <user@host>   (try: ssh victor@balcony)');
    const m = r0.toLowerCase().match(/^(?:([^@]+)@)?(.+)$/);
    const user = m[1] || '', host = m[2];
    if (host !== 'balcony' || !people().includes(user)) {
      return [c('r', `ssh: connect to host ${esc(host)} port 22: connection refused: not 11:00 yet`)];
    }
    SB.print(c('d', 'Connecting to balcony (10.11.0.0)...'));
    await SB.sleep(700);
    SB.print(c('y', "Warning: Permanently added 'balcony' to the list of known smoking areas."));
    SB.print(c('g', 'Welcome to SmokeOS 11.00 LTS') + c('d', ' · last login: today 11:00 from the kitchen'));
    SB.print(c('d', "type 'help' for commands, 'exit' to go back inside"));
    const prompt = `${c('g', user + '@balcony')}:${c('b', '~')}$`;
    const REPLIES = {
      help: 'ls  pwd  whoami  hostname  smoke  weather  exit',
      ls: 'lighter  ashtray  view.jpg  plant-thirsty',
      pwd: '/home/' + user + '/balcony',
      whoami: user,
      hostname: 'balcony',
      weather: 'cloudy with a chance of smoke',
      'cat view.jpg': 'it is a nice view. go see it in person.',
    };
    for (let i = 0; i < 50; i++) {
      const cmd = (await SB.ask(prompt)).trim().toLowerCase();
      if (!cmd || cmd === 'exit' || cmd === 'logout') break;
      if (/^(smoke|puff|light)/.test(cmd)) { SB.boostSmoke(10); SB.print(c('o', '🚬 *puff*')); continue; }
      if (cmd.startsWith('sudo')) { SB.print(c('y', 'you are on a balcony. there is no sudo here, only vibes.')); continue; }
      SB.print(Object.hasOwn(REPLIES, cmd) ? REPLIES[cmd] : c('r', `bash: ${esc(cmd.split(' ')[0])}: command not found (it's a balcony)`));
    }
    return [c('d', 'Connection to balcony closed. back to work.')];
  }, { help: 'remote into the balcony', usage: 'ssh <user@host>', group, prefix: true });

  // ---- docker / kubectl ----
  SB.add('docker', async args => {
    if (!args) return usage('docker run balcony | docker ps');
    if (/^run\b.*\bbalcony\b/.test(args)) {
      SB.print(c('d', "Unable to find image 'balcony:latest' locally"));
      SB.print('latest: Pulling from library/balcony');
      for (const layer of ['fresh-air', 'lighter', 'small-talk', 'view']) await SB.step(`${layer} `, 'Pull complete', 'g', 400);
      SB.boostSmoke(15);
      return [c('d', 'Status: Downloaded newer image for balcony:latest'), c('g', 'container smoke-1100 started. you are now outside.')];
    }
    if (/^(ps|container ls)\b/.test(args)) {
      const row = (id, img, s, n) => `${pad(id, 9)}${pad(img, 9)}${pad(s, 14)}${esc(pad(n, 14).trim())}`;
      const ids = ['c0ffee11', 'ba1c0ny0', 'f00dcafe', 'deadbeef'];
      const rows = people().map((p, i) => {
        const r = rsvp(p);
        const [img, s, k] = r === 'yes' ? ['balcony', 'Up 11 min', 'g'] : r === 'no' ? ['desk', 'Exited (0)', 'y'] : ['balcony', 'Created', 'd'];
        return c(k, row(ids[i % ids.length], img, s, p));
      });
      if (st().going) rows.push(c('g', row('11000000', 'balcony', 'Up 1 sec', me())));
      return [c('b', row('ID', 'IMAGE', 'STATUS', 'NAMES')), ...rows];
    }
    return [c('r', pick([
      `docker: Error response from daemon: image '${esc(args)}' not found. only 'balcony' ships today.`,
      'docker: Error response from daemon: the coffee machine is out of beans.',
      'docker: Error response from daemon: works on my container.',
    ])), c('d', 'try: docker run balcony')];
  }, { help: 'containerised smoke breaks', usage: 'docker run balcony | ps', group, prefix: true });

  SB.add('kubectl', args => {
    if (/^get (pods?|po)\b/.test(args)) {
      const row = (n, ready, s, cof) => `${esc(pad(n, 15))}${pad(ready, 7)}${pad(s, 11)}${cof}`;
      const pod = (n, s, k) => c(k, row(n, s === 'Pending' ? '0/1' : '1/1', s, 1 + Math.floor(Math.random() * 4)));
      const lines = [c('b', row('NAME', 'READY', 'STATUS', 'COFFEES'))];
      for (const p of people()) {
        const r = rsvp(p);
        lines.push(r === 'yes' ? pod(p + '-7c9f', 'Smoking', 'g') : r === 'no' ? pod(p + '-7c9f', 'Coding', 'y') : pod(p + '-7c9f', 'Pending', 'd'));
      }
      lines.push(st().going ? pod(me().slice(0, 9) + '-1100', 'Running', 'g') : pod(me().slice(0, 9) + '-1100', 'Pending', 'd'));
      return lines;
    }
    const m = args.match(/^scale\s+(?:deployments?\/)?(\S+)\s+--replicas[= ](\d+)/);
    if (m) {
      const n = +m[2], cap = people().length + 1;
      if (!/^(smokers?|smoke-?break|break)$/.test(m[1])) return [c('r', `Error from server (NotFound): deployments.apps "${esc(m[1])}" not found`), c('d', 'try: kubectl scale smokers --replicas=3')];
      if (n === 0) { SB.shake(); return [c('r', 'error: refusing to scale smokers to 0. the balcony would be sad.')]; }
      const crew = [...people(), 'you'].slice(0, n).join(', ');
      return [c('g', `deployment.apps/smokers scaled to ${n}`), c('d', `scheduled: ${esc(crew)}`),
        ...(n > cap ? [c('y', `warning: only ${cap} smokers in the cluster, ${n - cap} replicas Pending (invite someone?)`)] : [])];
    }
    return usage('kubectl get pods | kubectl scale smokers --replicas=3');
  }, { help: 'orchestrate the smokers cluster', usage: 'kubectl get pods | scale', group, prefix: true });

  // ---- npm / make / apt ----
  const VULNS = [c('r', '3 vulnerabilities (1 low, 1 moderate, 1 flammable)'), c('d', 'run `npm audit fix` to fix them, or `npm fund` to buy Victor and Dan a coffee')];

  SB.add('npm', async args => {
    if (!args) return usage('npm install <pkg>   (try: npm install lighter)');
    const m = args.match(/^(?:install|i|add)(?:\s+(\S+))?/);
    if (m) {
      const p = m[1];
      if (!p) return ['up to date, audited 1100 packages in 11s', c('g', 'found 0 vulnerabilities (and 0 lighters)')];
      if (p === 'motivation') return [c('r', 'npm ERR! 404 Not Found - motivation@latest'), c('d', 'npm ERR! motivation is only published at 11:00')];
      if (p === 'coffee') return [c('y', 'npm WARN coffee@4.0.0 requires a peer of sugar@* but none is installed'), 'added 1 package in 4 cups'];
      await SB.progress(`npm install ${esc(p.slice(0, 20))} `);
      if (p === 'lighter') return [c('y', 'npm WARN deprecated matches@1.0.0: use lighter instead'), 'added 1 package, and audited 1100 packages in 11s', ...VULNS];
      return [c('y', `npm WARN deprecated ${esc(p)}: use lighter instead`), 'added 1100 packages from 11 contributors in 11s', c('d', 'node_modules is now heavier than the office plant.')];
    }
    if (args === 'audit') return VULNS;
    if (args === 'start') return [c('g', '> smoke-break@11.0.0 start'), c('d', `> waiting for ${nb().label} (${tillNextBreak()})`)];
    if (args === 'test') return [c('r', 'Error: no test specified. it is a smoke break.')];
    return [c('r', `Unknown command: "${esc(args)}"`), c('d', 'Did you mean: npm install lighter?')];
  }, { help: 'install packages (lighter recommended)', usage: 'npm install <pkg>', group, prefix: true });

  SB.add('make', async (args, ctx) => {
    if (!args) return [c('r', "make: *** No rule to make target 'work'.  Stop.")];
    if (args === 'break') {
      await SB.step('CC break.o ', 'ok');
      await SB.step('LD lighter.o ', 'ok');
      await SB.step(`LD ${people().map(esc).join('.o ')}.o `, 'ok');
      return [c('g', '[100%] Built target break'), c('d', `runs at ${SB.breaks.join(', ')} · ${tillNextBreak()}`)];
    }
    if (args === 'coffee') { SB.shake(); return [c('r', "make: *** [coffee] Error 418: I'm a teapot"), c('d', 'hint: make break')]; }
    if (args === 'love') return [c('m', "make: *** No rule to make target 'love'. Not war?")];
    return [c('r', `make: *** No rule to make target '${esc(raw(ctx))}'.  Stop.`)];
  }, { help: 'build things (try: make break)', usage: 'make <target>', group, prefix: true });

  SB.add(['apt', 'apt-get'], async args => {
    const m = args.match(/^install\s+(\S+)/);
    if (m) {
      const p = m[1];
      SB.print('Reading package lists... Done');
      SB.print('Building dependency tree... Done');
      if (p === 'patience') {
        await SB.progress('Unpacking patience ');
        return [c('g', 'patience (11.00-1) installed.'), c('d', 'warning: patience expires daily at 11:00')];
      }
      if (p === 'motivation') return [c('r', 'E: Package motivation has no installation candidate'), c('d', 'it is fetched from the balcony at 11:00')];
      if (p === 'coffee') return [c('y', 'coffee is already the newest version (4 cups today).')];
      if (p === 'lighter') return [c('g', 'lighter is provided by victor. no install needed.')];
      return [c('r', `E: Unable to locate package ${esc(p)}`), c('d', 'try: apt install patience')];
    }
    if (args === 'update') return ['Hit:1 http://balcony.local smoke InRelease', 'Get:2 http://kitchen.local coffee [11 kB]', 'Fetched 11 kB in 11s', c('y', '1 package can be upgraded: break')];
    if (args === 'upgrade') {
      await SB.step('upgrading break ', '10min → 15min', 'g');
      return [c('d', 'note: upgrade takes effect at 11:00')];
    }
    return usage('apt install <pkg> | apt update | apt upgrade');
  }, { help: 'install life skills (try: apt install patience)', usage: 'apt install <pkg>', group, prefix: true });

  // ---- man / vim / history ----
  SB.add('man', (args, ctx) => {
    if (!args) return ['What manual page do you want?', c('d', 'For example, try: man smoke-break')];
    const h = s => c('y', s);
    if (/^(smoke-?break|smoke|break)$/.test(args)) return [
      c('b', 'SMOKE-BREAK(11)        Office Manual'), '',
      h('NAME'), '       smoke-break - leave the desk, go outside, come back wiser', '',
      h('SYNOPSIS'), `       smoke-break ${people().map(p => `[--with ${esc(p)}]`).join(' ')} [--at 11:00]`, '',
      h('DESCRIPTION'), '       Suspends all work processes for about 10 minutes.', '       The whole crew is summoned automatically.', '       Coffee is optional but recommended.', '',
      h('OPTIONS'), '       --with NAME   bring a colleague', `       --at TIME     ${SB.breaks.join(', ')}`, '       --quick       not implemented', '',
      h('BUGS'), '       Always takes longer than planned.', '',
      h('SEE ALSO'), '       lighter(1), coffee(1), 11:00(7)',
    ];
    if (/^11(:?00)?$/.test(args)) return [
      c('b', '11:00(7)               Office Manual'), '',
      h('NAME'), '       11:00 - the most important time of the day', '',
      h('DESCRIPTION'), '       Occurs once a day, between 10:59 and 11:01.', '       Triggers smoke-break(11) on all hosts.', '',
      h('STATUS'), '       ' + c('o', tillNextBreak()), '',
      h('SEE ALSO'), '       smoke-break(11)',
    ];
    const n = esc(raw(ctx).split(/\s+/)[0]);
    return [
      c('b', `${n.toUpperCase()}(1)        Office Manual`), '',
      h('NAME'), `       ${n} - does ${n}, but only after 11:00`, '',
      h('SYNOPSIS'), `       ${n} [anything] [--please]`, '',
      h('DESCRIPTION'), '       Nobody has read this page. Ask Victor or Dan', `       at 11:00, they know everything about ${n}.`, '',
      h('BUGS'), '       Works on my machine.',
    ];
  }, { help: 'read the manual (try: man smoke-break)', usage: 'man <cmd>', group, prefix: true });

  SB.add('vim', async (args, ctx) => {
    const file = raw(ctx) || 'smoke-break.txt';
    SB.print(c('b', '~\n~\n~\n~'));
    SB.print(`"${esc(file)}" [New] 0L, 0B`);
    const hints = [
      'E492: Not an editor command',
      'still in vim. hint: colon, q, enter → :q',
      'Victor shouts from the balcony: ":q!"',
      'Dan adds: "with the exclamation mark!"',
      'last hint: literally type :q!',
    ];
    for (let i = 0; ; i++) {
      const a = (await SB.ask(c('d', '-- NORMAL --'))).trim().toLowerCase();
      if ([':q', ':q!', ':qa', ':qa!'].includes(a)) return [c('g', 'you escaped vim. achievement unlocked: Freedom 🏆')];
      if ([':wq', ':wq!', ':x', 'zz'].includes(a)) return [c('g', `"${esc(file)}" written. you escaped vim. achievement unlocked 🏆`)];
      if (!a) return [c('y', 'Escape? vim laughs at your Escape...'), c('d', '...but the smoke break waits for no one. vim let you go.')];
      if (a === ':w') { SB.print(c('g', `"${esc(file)}" written.`) + c('d', ' still in vim though.')); continue; }
      if (i >= hints.length) return [c('y', 'vim got bored and closed itself. go to the smoke break.')];
      if (i === 2) SB.shake();
      SB.print(c('r', hints[i]));
    }
  }, { help: 'edit a file. good luck leaving.', usage: 'vim [file]', group, prefix: true });

  SB.add('history', () => {
    const h = SB.history;
    if (!h.length) return [c('d', 'no history yet. make some at 11:00.')];
    return h.map((l, i) => `${c('d', String(i + 1).padStart(4))}  ${esc(l)}`);
  }, { help: 'what you typed so far', group });

  // ---- neofetch / uptime ----
  const W = 16;
  const LOGO = [
    [],
    [['d', '              (']],
    [['d', '               )']],
    [['d', '              (']],
    [['d', '             )']],
    [['d', '              (']],
    [['', ' _____________']],
    [['o', '|▓▓▓'], ['', '|________'], ['r', '▒'], ['y', '*']],
    [],
    [['y', '   ~ 11:00 ~']],
    [],
    [],
  ].map(segs => {
    const text = segs.map(s => s[1]).join('');
    return segs.map(([k, t]) => (k ? c(k, t) : t)).join('') + ' '.repeat(W - text.length);
  });

  SB.add('neofetch', () => {
    const user = pad(me(), 14).trim();
    const L = (k, v) => `${c('c', k)}: ${v}`;
    const crew = people().map(p => {
      const r = rsvp(p);
      return r === 'yes' ? c('g', esc(p) + '✓') : r === 'no' ? c('r', esc(p) + '✗') : c('d', esc(p) + '?');
    }).join(' ');
    const right = [
      `${c('g', esc(user))}@${c('g', 'balcony')}`,
      c('d', '-'.repeat(user.length + 8)),
      L('OS', 'SmokeOS 11.00 LTS'),
      L('Host', 'balcony'),
      L('Uptime', tillNextBreak()),
      L('Shell', 'zsh'),
      L('Packages', '3 lighters'),
      L('Crew', crew),
      L('User', esc(st().me ? user : 'guest')),
      L('Status', st().going ? c('g', 'going') : c('y', 'thinking about it')),
      '',
      ['g', 'y', 'r', 'b', 'm', 'c', 'o', 'd'].map(k => c(k, '███')).join(''),
    ];
    return [right.map((r, i) => (LOGO[i] || ' '.repeat(W)) + '  ' + r).join('\n')];
  }, { help: 'system info, smoke edition', group });

  SB.add('uptime', () => {
    const now = new Date(), since = now - at(9);
    const up = since < 0 ? c('y', 'not booted yet (it is before 09:00)') : `up ${dur(since)} since 09:00`;
    return [`${now.toTimeString().slice(0, 5)} ${up},  1 user,  load average: 0.11, 0.00, 11.00`, c('o', tillNextBreak())];
  }, { help: 'time since 09:00 and until the next break', group });

  // ---- deploy / jira / standup / curl ----
  SB.add('deploy', async (args, ctx) => {
    const target = raw(ctx).slice(0, 24);
    if (!target) return usage('deploy <target>   (try: deploy balcony)');
    const prod = /^(prod|production|live)$/.test(args);
    if (prod) {
      const a = (await SB.ask(c('r', '⚠ deploying yourself to PRODUCTION on a weekday. are you sure? (yes/no)'))).trim().toLowerCase();
      if (!/^(y|yes|yep|sure|da)$/.test(a)) return [c('g', 'deploy cancelled. production is safe. for now.')];
    }
    await SB.step('running tests ', '0 passed, 0 failed', 'g');
    await SB.step('linting excuses ', 'ok', 'g');
    await SB.step('checking pockets for lighter ', st().going ? 'found' : 'borrowing one', st().going ? 'g' : 'y');
    await SB.step(`notifying ${people().map(esc).join(' & ')} `, 'sent', 'g');
    await SB.step(`shipping ${esc(me().slice(0, 14))} to ${esc(target)} `, 'done', 'g', 900);
    SB.boostSmoke(30);
    const out = [c('g', `✔ deployed ${esc(me())}@${esc(target)} (v11.0.0)`)];
    if (prod) out.push(c('y', 'rollback plan: come back inside at 11:15'));
    else if (args !== 'balcony') out.push(c('d', `note: ${esc(target)} has no ashtray. consider: deploy balcony`));
    return out;
  }, { help: 'ship yourself somewhere (balcony recommended)', usage: 'deploy <target>', group, prefix: true });

  function board() {
    const cols = [['TO DO', 'y', ['work']], ['OUTSIDE', 'g', []], ['DONE', 'd', ['standup', 'coffee']]];
    for (const p of people()) {
      const r = rsvp(p);
      if (r === 'yes') cols[1][2].push(p);
      else cols[0][2].push(p + (r === 'no' ? ' (busy)' : ' (?)'));
    }
    if (!people().includes(me())) cols[st().going ? 1 : 0][2].push(me());
    const line = (l, m, r) => c('d', l + cols.map(() => '─'.repeat(14)).join(m) + r);
    const bar = c('d', '│');
    const rows = Math.max(...cols.map(col => col[2].length));
    const out = [line('┌', '┬', '┐'), bar + cols.map(([t]) => c('b', ' ' + pad(t, 13))).join(bar) + bar, line('├', '┼', '┤')];
    for (let i = 0; i < rows; i++) out.push(bar + cols.map(([, k, cards]) => c(k, ' ' + esc(pad(cards[i] || '', 13)))).join(bar) + bar);
    out.push(line('└', '┴', '┘'));
    return out;
  }

  SB.add('jira', async (args, ctx) => {
    if (!args || args === 'board') return board();
    if (/^create\b/.test(args)) {
      let s = raw(ctx).slice(6).trim();
      if (!s) s = (await SB.ask(c('c', 'Summary:'))).trim() || 'Go outside at 11:00';
      await SB.step('creating issue ', 'SMOKE-1100', 'g', 500);
      return [
        `${c('b', 'SMOKE-1100')} ${esc(s)}`,
        c('d', `type: Break · priority: Highest · due: 11:00 · assignee: ${esc(pick(people()))}`),
        c('d', 'sprint: Sprint 11 (ends when the cigarette does)'),
      ];
    }
    return [c('r', `jira: '${esc(args)}' is not a valid transition from 'Waiting for 11:00'`), c('d', 'try: jira board | jira create')];
  }, { help: 'the smoke break kanban', usage: 'jira board | create', group, prefix: true });

  SB.add('standup', async () => {
    SB.print(c('d', 'standup started. timebox: 45 seconds. go.'));
    const UPDATES = {
      victor: 'yesterday: fixed a bug. today: fixing the fix.',
      dan: 'yesterday: meetings. today: a meeting about them.',
    };
    for (const who of new Set([...people(), me()])) {
      await SB.sleep(500);
      const update = Object.hasOwn(UPDATES, who) ? UPDATES[who] : 'yesterday: watched the clock. today: same, harder.';
      SB.print(`${c('c', esc(who))}: ${update}`);
    }
    await SB.sleep(500);
    return [c('r', "blockers: it's not 11:00 yet")];
  }, { help: 'the fastest standup in history', group });

  SB.add('curl', (args, ctx) => {
    if (!args) return usage('curl <url>   (try: curl wttr.in/balcony)');
    const m = args.match(/(?:^|\/\/)wttr\.in\/?(\S*)/);
    if (!m) return [c('r', "HTTP/1.1 418 I'm a teapot"), c('d', 'this terminal only curls the balcony. try: curl wttr.in/balcony')];
    const loc = m[1] || 'balcony';
    const sun = ['    \\   /    ', '     .-.     ', '  - (   ) -  ', "     `-'     ", '    /   \\    '];
    const info = ['Sunny-ish, 11 °C', 'wind: 11 km/h, light breeze', 'visibility: 11 km', 'chance of break: 100%', 'best time to go: 11:00'];
    return [
      `Weather report: ${esc(loc.slice(0, 24))}`,
      ...(loc === 'balcony' ? [] : [c('d', 'unknown location, showing the balcony instead.')]),
      '',
      sun.map((s, i) => c('y', s) + '  ' + info[i]).join('\n'),
    ];
  }, { help: 'fetch a URL (try: curl wttr.in/balcony)', usage: 'curl <url>', group, prefix: true });
})();
