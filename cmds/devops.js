(() => {
  'use strict';
  const SB = window.SB;
  const tr = L10n.tr;

  const group = 'devops';
  const { esc, pick, span: c } = SB;
  const pad = (s, n) => (s.length > n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
  const raw = ctx => ((ctx && ctx.rawArgs) || '').trim();
  const st = () => SB.state;
  const me = () => st().me || tr('common.guest');
  const people = () => st().people;
  const rsvp = n => st().rsvp[n];
  // syntax is the command's own syntax and stays as typed; hint is a sentence from the strings
  const usage = (syntax, hint = '') => [c('y', `${tr('common.usage')} ${esc(syntax)}${hint && '   ' + hint}`)];
  const tryIt = cmd => `(${tr('common.try', { cmd })})`;

  const at = h => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };
  const dur = ms => {
    const m = Math.max(0, Math.floor(ms / 6e4));
    return m < 60 ? tr('time.duration-m', { m }) : tr('time.duration-hm', { h: Math.floor(m / 60), m: m % 60 });
  };
  const nb = () => SB.nextBreak();
  function tillNextBreak() {
    const b = nb();
    if (b.now) return tr('till.now', { time: b.label });
    return tr('till.left', { duration: dur(b.start - new Date() + 59999), time: b.label });
  }

  // ---- top / ps / kill ----
  const killed = new Set();
  const PIDS = { 420: 'lighter', 9999: 'standup', 1: 'smoke-break', 13: 'motivation' };
  const pidName = t => (Object.hasOwn(PIDS, t) && PIDS[t]) || (/^\d+$/.test(t) && people()[t - 1100]) || t;
  const mood = n => (rsvp(n) === 'yes' ? tr('ps.smoking') : rsvp(n) === 'no' ? tr('ps.coding') : tr('ps.idle'));

  function psTable() {
    const cpu = (lo, hi) => (lo + Math.random() * (hi - lo)).toFixed(1);
    const rows = [
      ...people().map((p, i) => [1100 + i, p, cpu(20, 45), mood(p), p + '.exe', 'g']),
      [420, 'root', cpu(1, 11), tr('ps.lit'), 'lighter.service', 'o'],
      [9999, 'calendar', '99.9', tr('ps.meeting'), 'standup.exe', 'r'],
      [1, 'root', '0.0', tr('ps.waiting'), 'smoke-break', 'y'],
      [13, me(), '0.0', tr('ps.zombie'), 'motivation.dll', 'd'],
    ].filter(r => !killed.has(pidName(String(r[0]))));
    const row = (pid, user, p, s, cmd) => `${String(pid).padStart(5)} ${esc(pad(user, 8))} ${p.padStart(5)} ${pad(s, 8)} ${esc(cmd)}`;
    const head = row(tr('ps.head-pid'), tr('ps.head-user'), tr('ps.head-cpu'), tr('ps.head-state'), tr('ps.head-command'));
    return [c('b', head), ...rows.map(r => c(r[5], row(...r)))].join('\n');
  }

  SB.add(['top', 'ps'], async (args, ctx) => {
    const el = SB.print(psTable());
    if (!/^top\b/.test((ctx && ctx.input) || '')) return;
    el.setAttribute('aria-hidden', 'true');  // the live region would read the whole table on every refresh
    for (let i = 0; i < 5; i++) { await SB.sleep(700); el.innerHTML = psTable(); }
    el.removeAttribute('aria-hidden');
    return [c('d', tr('top.load', { proc: 'standup.exe', till: tillNextBreak() })), c('d', tr('top.exited'))];
  }, { help: tr('help.top'), group, prefix: true });

  SB.add('kill', args => {
    const t = pidName(args.replace(/^-(9|kill|term)\s*/, '').replace(/\.(exe|dll|service)$/, '').trim());
    if (!t) return usage('kill <process>', `(${tr('common.see', { cmd: 'ps' })})`);
    if (/^(smoke-?break|smoke|break|11:?00)$/.test(t)) {
      SB.shake();
      return [c('r', tr('kill.denied')), c('d', tr('kill.tradition'))];
    }
    if (t === 'standup') {
      killed.add('standup');
      return [c('g', tr('kill.standup')), c('d', tr('kill.standup-note'))];
    }
    if (t === 'motivation') return [c('y', tr('kill.zombie')), c('d', tr('kill.respawns'))];
    if (t === 'lighter') return [c('o', tr('kill.lighter'))];
    if (people().includes(t)) return [c('r', tr('kill.crew', { name: esc(t) })), c('d', tr('common.try', { cmd: `ping ${esc(t)}` }))];
    return [c('r', tr('kill.none', { name: esc(t) }))];
  }, { help: tr('help.kill'), usage: 'kill <process>', group, prefix: true });

  // ---- ping / ssh ----
  SB.add('ping', async (args, ctx) => {
    const r0 = (raw(ctx).split(/\s+/)[0] || 'victor').replace(/^@/, '');
    const t = r0.toLowerCase();
    const name = esc(r0);
    const PLANS = {
      victor: [[11, ''], [9, tr('ping.victor-door')], [11, ''], [11, tr('ping.victor-lighter')]],
      dan: [[4800, tr('ping.dan-meeting')], [3100, tr('ping.dan-still')], [1100, tr('ping.dan-ran-over')], [11, tr('ping.dan-omw')]],
      balcony: [[1100, tr('ping.balcony-outside')], [11, ''], [11, ''], [11, tr('ping.balcony-air')]],
    };
    const self = ['localhost', '127.0.0.1', 'me', 'self', 'you', me().toLowerCase()].includes(t);
    const plan = self ? [[0.01, tr('ping.self-here')], [0.01, ''], [0.01, ''], [0.01, tr('ping.self-still')]]
      : (Object.hasOwn(PLANS, t) && PLANS[t]) || (people().includes(t) ? [0, 0, 0, 0].map(() => [Math.round(20 + Math.random() * 400), '']) : null);
    SB.print(c('d', tr('ping.header', { host: name })));
    for (let i = 0; i < 4; i++) {
      await SB.sleep(600);
      if (!plan) { SB.print(c('r', tr('ping.timeout', { n: i + 1 }))); continue; }
      let [ms, note] = plan[i];
      if (i === 3 && rsvp(t) === 'yes') note = tr('ping.rsvp-yes', { time: nb().label });
      if (i === 3 && rsvp(t) === 'no') note = tr('ping.rsvp-no');
      const k = ms < 100 ? 'g' : ms < 1000 ? 'y' : 'r';
      SB.print(tr('ping.reply', { host: name, n: i + 1, time: c(k, ms + 'ms') }) + (note ? ' ' + c('d', '· ' + note) : ''));
    }
    return [
      c('d', tr('ping.stats', { host: name })),
      tr('ping.summary', { received: plan ? 4 : 0, loss: plan ? 0 : 100 }),
      ...(plan ? [] : [c('y', tr('ping.offline', { host: name }))]),
    ];
  }, { help: tr('help.ping'), usage: 'ping <name>', group, prefix: true });

  SB.add('ssh', async (args, ctx) => {
    const r0 = raw(ctx).split(/\s+/)[0];
    if (!r0) return usage('ssh <user@host>', tryIt('ssh victor@balcony'));
    const m = r0.toLowerCase().match(/^(?:([^@]+)@)?(.+)$/);
    const user = m[1] || '', host = m[2];
    if (host !== 'balcony' || !people().includes(user)) {
      return [c('r', tr('ssh.refused', { host: esc(host) }))];
    }
    SB.print(c('d', tr('ssh.connecting')));
    await SB.sleep(700);
    SB.print(c('y', tr('ssh.known')));
    SB.print(c('g', tr('ssh.welcome')) + c('d', ' ' + tr('ssh.last-login')));
    SB.print(c('d', tr('ssh.hint')));
    const prompt = `${c('g', user + '@balcony')}:${c('b', '~')}$`;
    const REPLIES = {
      help: 'ls  pwd  whoami  hostname  smoke  weather  exit',
      ls: 'lighter  ashtray  view.jpg  plant-thirsty',
      pwd: '/home/' + user + '/balcony',
      whoami: user,
      hostname: 'balcony',
      weather: tr('ssh.weather'),
      'cat view.jpg': tr('ssh.view'),
    };
    for (let i = 0; i < 50; i++) {
      const cmd = (await SB.ask(prompt)).trim().toLowerCase();
      if (!cmd || cmd === 'exit' || cmd === 'logout') break;
      if (/^(smoke|puff|light)/.test(cmd)) { SB.boostSmoke(10); SB.print(c('o', tr('ssh.puff'))); continue; }
      if (cmd.startsWith('sudo')) { SB.print(c('y', tr('ssh.sudo'))); continue; }
      SB.print(Object.hasOwn(REPLIES, cmd) ? REPLIES[cmd] : c('r', tr('ssh.not-found', { cmd: esc(cmd.split(' ')[0]) })));
    }
    return [c('d', tr('ssh.closed'))];
  }, { help: tr('help.ssh'), usage: 'ssh <user@host>', group, prefix: true });

  // ---- docker / kubectl ----
  SB.add('docker', async args => {
    if (!args) return usage('docker run balcony | docker ps');
    if (/^run\b.*\bbalcony\b/.test(args)) {
      SB.print(c('d', tr('docker.unable')));
      SB.print(tr('docker.pulling'));
      for (const layer of ['fresh-air', 'lighter', 'small-talk', 'view']) await SB.step(`${layer} `, tr('docker.pull-complete'), 'g', 400);
      SB.boostSmoke(15);
      return [c('d', tr('docker.downloaded')), c('g', tr('docker.started'))];
    }
    if (/^(ps|container ls)\b/.test(args)) {
      const row = (id, img, s, n) => `${pad(id, 9)}${pad(img, 9)}${pad(s, 14)}${esc(pad(n, 14).trim())}`;
      const ids = ['c0ffee11', 'ba1c0ny0', 'f00dcafe', 'deadbeef'];
      const rows = people().map((p, i) => {
        const r = rsvp(p);
        const [img, s, k] = r === 'yes' ? ['balcony', tr('docker.up'), 'g'] : r === 'no' ? ['desk', tr('docker.exited'), 'y'] : ['balcony', tr('docker.created'), 'd'];
        return c(k, row(ids[i % ids.length], img, s, p));
      });
      if (st().going) rows.push(c('g', row('11000000', 'balcony', tr('docker.up-now'), me())));
      return [c('b', row(tr('docker.head-id'), tr('docker.head-image'), tr('docker.head-status'), tr('docker.head-names'))), ...rows];
    }
    return [c('r', pick([
      tr('docker.err-image', { image: esc(args) }),
      tr('docker.err-coffee'),
      tr('docker.err-works'),
    ])), c('d', tr('common.try', { cmd: 'docker run balcony' }))];
  }, { help: tr('help.docker'), usage: 'docker run balcony | ps', group, prefix: true });

  SB.add('kubectl', args => {
    if (/^get (pods?|po)\b/.test(args)) {
      const row = (n, ready, s, cof) => `${esc(pad(n, 15))}${pad(ready, 7)}${pad(s, 11)}${cof}`;
      const pod = (n, state, k) => c(k, row(n, state === 'kubectl.status-pending' ? '0/1' : '1/1', tr(state), 1 + Math.floor(Math.random() * 4)));
      const lines = [c('b', row(tr('kubectl.head-name'), tr('kubectl.head-ready'), tr('kubectl.head-status'), tr('kubectl.head-coffees')))];
      for (const p of people()) {
        const r = rsvp(p);
        lines.push(r === 'yes' ? pod(p + '-7c9f', 'kubectl.status-smoking', 'g') : r === 'no' ? pod(p + '-7c9f', 'kubectl.status-coding', 'y') : pod(p + '-7c9f', 'kubectl.status-pending', 'd'));
      }
      lines.push(st().going ? pod(me().slice(0, 9) + '-1100', 'kubectl.status-running', 'g') : pod(me().slice(0, 9) + '-1100', 'kubectl.status-pending', 'd'));
      return lines;
    }
    const m = args.match(/^scale\s+(?:deployments?\/)?(\S+)\s+--replicas[= ](\d+)/);
    if (m) {
      const n = +m[2], cap = people().length + 1;
      if (!/^(smokers?|smoke-?break|break)$/.test(m[1])) return [c('r', tr('kubectl.not-found', { name: esc(m[1]) })), c('d', tr('common.try', { cmd: 'kubectl scale smokers --replicas=3' }))];
      if (n === 0) { SB.shake(); return [c('r', tr('kubectl.zero'))]; }
      const crew = [...people(), tr('common.you')].slice(0, n).join(', ');
      return [c('g', tr('kubectl.scaled', { n })), c('d', tr('kubectl.scheduled', { names: esc(crew) })),
        ...(n > cap ? [c('y', tr('kubectl.pending', { cap, pending: n - cap }))] : [])];
    }
    return usage('kubectl get pods | kubectl scale smokers --replicas=3');
  }, { help: tr('help.kubectl'), usage: 'kubectl get pods | scale', group, prefix: true });

  // ---- npm / make / apt ----
  const VULNS = [c('r', tr('npm.vulns')), c('d', tr('npm.vulns-fix'))];

  SB.add('npm', async args => {
    if (!args) return usage('npm install <pkg>', tryIt('npm install lighter'));
    const m = args.match(/^(?:install|i|add)(?:\s+(\S+))?/);
    if (m) {
      const p = m[1];
      if (!p) return [tr('npm.up-to-date'), c('g', tr('npm.no-vulns'))];
      if (p === 'motivation') return [c('r', tr('npm.motivation-404')), c('d', tr('npm.motivation-note'))];
      if (p === 'coffee') return [c('y', tr('npm.coffee-warn')), tr('npm.coffee-added')];
      await SB.progress(`npm install ${esc(p.slice(0, 20))} `);
      if (p === 'lighter') return [c('y', tr('npm.deprecated', { pkg: 'matches@1.0.0' })), tr('npm.lighter-added'), ...VULNS];
      return [c('y', tr('npm.deprecated', { pkg: esc(p) })), tr('npm.added-many'), c('d', tr('npm.heavier'))];
    }
    if (args === 'audit') return VULNS;
    if (args === 'start') return [c('g', '> smoke-break@11.0.0 start'), c('d', tr('npm.start-waiting', { time: nb().label, till: tillNextBreak() }))];
    if (args === 'test') return [c('r', tr('npm.no-test'))];
    return [c('r', tr('npm.unknown', { cmd: esc(args) })), c('d', tr('npm.did-you-mean', { cmd: 'npm install lighter' }))];
  }, { help: tr('help.npm'), usage: 'npm install <pkg>', group, prefix: true });

  SB.add('make', async (args, ctx) => {
    if (!args) return [c('r', tr('make.no-rule', { target: tr('make.work') }))];
    if (args === 'break') {
      await SB.step('CC break.o ', tr('common.ok'));
      await SB.step('LD lighter.o ', tr('common.ok'));
      await SB.step(`LD ${people().map(esc).join('.o ')}.o `, tr('common.ok'));
      return [c('g', tr('make.built')), c('d', tr('make.runs', { times: SB.breaks.join(', '), till: tillNextBreak() }))];
    }
    if (args === 'coffee') { SB.shake(); return [c('r', tr('make.teapot')), c('d', tr('make.hint', { cmd: 'make break' }))]; }
    if (args === 'love') return [c('m', tr('make.love'))];
    return [c('r', tr('make.no-rule', { target: esc(raw(ctx)) }))];
  }, { help: tr('help.make'), usage: 'make <target>', group, prefix: true });

  SB.add(['apt', 'apt-get'], async args => {
    const m = args.match(/^install\s+(\S+)/);
    if (m) {
      const p = m[1];
      SB.print(tr('apt.reading'));
      SB.print(tr('apt.building'));
      if (p === 'patience') {
        await SB.progress(tr('apt.unpacking', { pkg: 'patience' }) + ' ');
        return [c('g', tr('apt.patience-installed')), c('d', tr('apt.patience-expires'))];
      }
      if (p === 'motivation') return [c('r', tr('apt.motivation')), c('d', tr('apt.motivation-note'))];
      if (p === 'coffee') return [c('y', tr('apt.coffee'))];
      if (p === 'lighter') return [c('g', tr('apt.lighter'))];
      return [c('r', tr('apt.unknown', { pkg: esc(p) })), c('d', tr('common.try', { cmd: 'apt install patience' }))];
    }
    if (args === 'update') return ['Hit:1 http://balcony.local smoke InRelease', 'Get:2 http://kitchen.local coffee [11 kB]', tr('apt.fetched'), c('y', tr('apt.upgradable'))];
    if (args === 'upgrade') {
      await SB.step(tr('apt.upgrading', { pkg: 'break' }) + ' ', '10min → 15min', 'g');
      return [c('d', tr('apt.upgrade-note'))];
    }
    return usage('apt install <pkg> | apt update | apt upgrade');
  }, { help: tr('help.apt'), usage: 'apt install <pkg>', group, prefix: true });

  // ---- man / vim / history ----
  SB.add('man', (args, ctx) => {
    if (!args) return [tr('man.which'), c('d', tr('man.example', { cmd: 'man smoke-break' }))];
    const h = key => c('y', tr(key));  // a section heading
    const indent = lines => lines.map(l => '       ' + l);
    const manual = tr('man.office-manual');
    if (/^(smoke-?break|smoke|break)$/.test(args)) return [
      c('b', `SMOKE-BREAK(11)        ${manual}`), '',
      h('man.section-name'), ...indent([tr('man.smoke-name')]), '',
      h('man.section-synopsis'), `       smoke-break ${people().map(p => `[--with ${esc(p)}]`).join(' ')} [--at 11:00]`, '',
      h('man.section-description'), ...indent(L10n.list('man.smoke-desc')), '',
      h('man.section-options'), ...indent(['--with NAME   ' + tr('man.smoke-with'), `--at TIME     ${SB.breaks.join(', ')}`, '--quick       ' + tr('man.smoke-quick')]), '',
      h('man.section-bugs'), ...indent([tr('man.smoke-bugs')]), '',
      h('man.section-see-also'), '       lighter(1), coffee(1), 11:00(7)',
    ];
    if (/^11(:?00)?$/.test(args)) return [
      c('b', `11:00(7)               ${manual}`), '',
      h('man.section-name'), ...indent([tr('man.1100-name')]), '',
      h('man.section-description'), ...indent(L10n.list('man.1100-desc')), '',
      h('man.section-status'), '       ' + c('o', tillNextBreak()), '',
      h('man.section-see-also'), '       smoke-break(11)',
    ];
    const n = esc(raw(ctx).split(/\s+/)[0]);
    return [
      c('b', `${n.toUpperCase()}(1)        ${manual}`), '',
      h('man.section-name'), ...indent([tr('man.any-name', { cmd: n })]), '',
      h('man.section-synopsis'), `       ${n} [${tr('man.any-anything')}] [--please]`, '',
      h('man.section-description'), ...indent([tr('man.any-desc-1'), tr('man.any-desc-2', { cmd: n })]), '',
      h('man.section-bugs'), ...indent([tr('man.any-bugs')]),
    ];
  }, { help: tr('help.man'), usage: 'man <cmd>', group, prefix: true });

  SB.add('vim', async (args, ctx) => {
    const file = raw(ctx) || 'smoke-break.txt';
    SB.print(c('b', '~\n~\n~\n~'));
    SB.print(tr('vim.new', { file: esc(file) }));
    const hints = L10n.list('vim.hint');
    for (let i = 0; ; i++) {
      const a = (await SB.ask(c('d', tr('vim.normal')))).trim().toLowerCase();
      if ([':q', ':q!', ':qa', ':qa!'].includes(a)) return [c('g', tr('vim.escaped'))];
      if ([':wq', ':wq!', ':x', 'zz'].includes(a)) return [c('g', tr('vim.written-escaped', { file: esc(file) }))];
      if (!a) return [c('y', tr('vim.esc-1')), c('d', tr('vim.esc-2'))];
      if (a === ':w') { SB.print(c('g', tr('vim.written', { file: esc(file) })) + c('d', ' ' + tr('vim.still'))); continue; }
      if (i >= hints.length) return [c('y', tr('vim.bored'))];
      if (i === 2) SB.shake();
      SB.print(c('r', hints[i]));
    }
  }, { help: tr('help.vim'), usage: 'vim [file]', group, prefix: true });

  SB.add('history', () => {
    const h = SB.history;
    if (!h.length) return [c('d', tr('history.empty'))];
    return h.map((l, i) => `${c('d', String(i + 1).padStart(4))}  ${esc(l)}`);
  }, { help: tr('help.history'), group });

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
    const L = (k, v) => `${c('c', tr(k))}: ${v}`;
    const crew = people().map(p => {
      const r = rsvp(p);
      return r === 'yes' ? c('g', esc(p) + '✓') : r === 'no' ? c('r', esc(p) + '✗') : c('d', esc(p) + '?');
    }).join(' ');
    const right = [
      `${c('g', esc(user))}@${c('g', 'balcony')}`,
      c('d', '-'.repeat(user.length + 8)),
      L('neofetch.os', 'SmokeOS 11.00 LTS'),
      L('neofetch.host', 'balcony'),
      L('neofetch.uptime', tillNextBreak()),
      L('neofetch.shell', 'zsh'),
      L('neofetch.packages', tr('neofetch.packages-value')),
      L('neofetch.crew', crew),
      L('neofetch.user', esc(st().me ? user : tr('common.guest'))),
      L('neofetch.status', st().going ? c('g', tr('neofetch.going')) : c('y', tr('neofetch.thinking'))),
      '',
      ['g', 'y', 'r', 'b', 'm', 'c', 'o', 'd'].map(k => c(k, '███')).join(''),
    ];
    return [right.map((r, i) => (LOGO[i] || ' '.repeat(W)) + '  ' + r).join('\n')];
  }, { help: tr('help.neofetch'), group });

  SB.add('uptime', () => {
    const now = new Date(), since = now - at(9);
    const up = since < 0 ? c('y', tr('uptime.not-booted')) : tr('uptime.up', { duration: dur(since) });
    return [`${now.toTimeString().slice(0, 5)} ${up},  ${tr('uptime.load')}`, c('o', tillNextBreak())];
  }, { help: tr('help.uptime'), group });

  // ---- deploy / jira / standup / curl ----
  SB.add('deploy', async (args, ctx) => {
    const target = raw(ctx).slice(0, 24);
    if (!target) return usage('deploy <target>', tryIt('deploy balcony'));
    const prod = /^(prod|production|live)$/.test(args);
    if (prod) {
      const a = (await SB.ask(c('r', tr('deploy.prod-ask')))).trim().toLowerCase();
      if (!/^(y|yes|yep|sure|da)$/.test(a)) return [c('g', tr('deploy.cancelled'))];
    }
    await SB.step(tr('deploy.tests') + ' ', tr('deploy.tests-result'), 'g');
    await SB.step(tr('deploy.lint') + ' ', tr('common.ok'), 'g');
    await SB.step(tr('deploy.pockets') + ' ', st().going ? tr('deploy.found') : tr('deploy.borrowing'), st().going ? 'g' : 'y');
    await SB.step(tr('deploy.notifying', { names: people().map(esc).join(' & ') }) + ' ', tr('deploy.sent'), 'g');
    await SB.step(tr('deploy.shipping', { who: esc(me().slice(0, 14)), target: esc(target) }) + ' ', tr('common.done'), 'g', 900);
    SB.boostSmoke(30);
    const out = [c('g', tr('deploy.deployed', { who: esc(me()), target: esc(target) }))];
    if (prod) out.push(c('y', tr('deploy.rollback')));
    else if (args !== 'balcony') out.push(c('d', tr('deploy.no-ashtray', { target: esc(target), cmd: 'deploy balcony' })));
    return out;
  }, { help: tr('help.deploy'), usage: 'deploy <target>', group, prefix: true });

  function board() {
    const cols = [
      [tr('jira.col-todo'), 'y', [tr('jira.card-work')]],
      [tr('jira.col-outside'), 'g', []],
      [tr('jira.col-done'), 'd', [tr('jira.card-standup'), tr('jira.card-coffee')]],
    ];
    for (const p of people()) {
      const r = rsvp(p);
      if (r === 'yes') cols[1][2].push(p);
      else cols[0][2].push(r === 'no' ? tr('jira.card-busy', { name: p }) : p + ' (?)');
    }
    if (!people().includes(me())) cols[st().going ? 1 : 0][2].push(me());
    const line = (l, m, r) => c('d', l + cols.map(() => '─'.repeat(14)).join(m) + r);
    const bar = c('d', '│');
    const rows = Math.max(...cols.map(col => col[2].length));
    const out = [line('┌', '┬', '┐'), bar + cols.map(([t]) => c('b', ' ' + esc(pad(t, 13)))).join(bar) + bar, line('├', '┼', '┤')];
    for (let i = 0; i < rows; i++) out.push(bar + cols.map(([, k, cards]) => c(k, ' ' + esc(pad(cards[i] || '', 13)))).join(bar) + bar);
    out.push(line('└', '┴', '┘'));
    return out;
  }

  SB.add('jira', async (args, ctx) => {
    if (!args || args === 'board') return board();
    if (/^create\b/.test(args)) {
      let s = raw(ctx).slice(6).trim();
      if (!s) s = (await SB.ask(c('c', tr('jira.summary')))).trim() || tr('jira.default-summary');
      await SB.step(tr('jira.creating') + ' ', 'SMOKE-1100', 'g', 500);
      return [
        `${c('b', 'SMOKE-1100')} ${esc(s)}`,
        c('d', tr('jira.meta', { who: esc(pick(people())) })),
        c('d', tr('jira.sprint')),
      ];
    }
    return [c('r', tr('jira.invalid', { cmd: esc(args) })), c('d', tr('common.try', { cmd: 'jira board | jira create' }))];
  }, { help: tr('help.jira'), usage: 'jira board | create', group, prefix: true });

  SB.add('standup', async () => {
    SB.print(c('d', tr('standup.start')));
    for (const who of new Set([...people(), me()])) {
      await SB.sleep(500);
      // a crew member's own update, when the strings have one
      SB.print(`${c('c', esc(who))}: ${L10n.has('standup.update-' + who) ? tr('standup.update-' + who) : tr('standup.default')}`);
    }
    await SB.sleep(500);
    return [c('r', tr('standup.blockers'))];
  }, { help: tr('help.standup'), group });

  SB.add('curl', (args, ctx) => {
    if (!args) return usage('curl <url>', tryIt('curl wttr.in/balcony'));
    const m = args.match(/(?:^|\/\/)wttr\.in\/?(\S*)/);
    if (!m) return [c('r', tr('curl.teapot')), c('d', tr('curl.only-balcony', { cmd: 'curl wttr.in/balcony' }))];
    const loc = m[1] || 'balcony';
    const sun = ['    \\   /    ', '     .-.     ', '  - (   ) -  ', "     `-'     ", '    /   \\    '];
    const info = L10n.list('curl.info');
    return [
      tr('curl.report', { place: esc(loc.slice(0, 24)) }),
      ...(loc === 'balcony' ? [] : [c('d', tr('curl.unknown'))]),
      '',
      sun.map((s, i) => c('y', s) + '  ' + (info[i] || '')).join('\n'),
    ];
  }, { help: tr('help.curl'), usage: 'curl <url>', group, prefix: true });
})();
