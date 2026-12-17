// Release notes for the smoke-break terminal: `news` lists what changed, and the page says once when there is
// something new since this browser last looked. Add a release at the top of NOTES; its id only has to be new.
(() => {
  'use strict';
  const SB = window.SB;
  const { span, esc } = SB;
  const SEEN = 'sb-news-seen';

  const NOTES = [
    {
      id: '2026-12-17-live', date: 'Dec 17', title: 'live updates + balcony weather',
      items: [
        ['', 'chat, pokes and who-is-typing arrive instantly over one connection, no more checking every 2 seconds'],
        ['weather', 'balcony forecast for the coming breaks: temperature, rain, wind, lighter difficulty, jacket advice, best break ⭐'],
        ['notify', 'the break-start notification now says what to wear'],
        ['news', 'this list. it shows up once when something is new'],
      ],
    },
    {
      id: '2026-12-17-pins', date: 'Dec 17', title: 'PINs',
      items: [
        ['login', 'a new name asks for a 4-digit PIN; it logs you in anywhere. 5 wrong tries lock it for an hour'],
        ['pin', 'set a new PIN from a browser that is logged in (also how a forgotten one gets replaced)'],
        ['logout', 'logs you out in every browser at once'],
        ['login', 'a name nobody used for 30 days is free again'],
      ],
    },
    {
      id: '2026-12-17-cloud', date: 'Dec 17', title: 'on the internet',
      items: [
        ['', 'the terminal lives on Cloudflare now, for everyone, no laptop running serve.py'],
        ['login', 'this browser stays logged in, and nobody else can post as you'],
        ['link', 'a one-time code to log in on another device'],
        ['notify', 'browser notifications for pokes, chat, who is going and break time'],
      ],
    },
  ];

  const stored = () => { try { return localStorage.getItem(SEEN) || ''; } catch { return ''; } };
  const markSeen = () => { try { localStorage.setItem(SEEN, NOTES[0].id); } catch { } };
  // releases newer than the last one this browser saw; a first visit has seen nothing, but everything is new to it anyway
  function unseen() {
    const last = stored(), i = NOTES.findIndex(n => n.id === last);
    return i < 0 ? NOTES : NOTES.slice(0, i);
  }

  function release(n, fresh) {
    return [
      `${span(fresh ? 'g' : 'm', fresh ? '● new' : '──')} ${span('o', esc(n.title))} ${span('d', esc(n.date))}`,
      ...n.items.map(([cmd, text]) => `   ${cmd ? span('c', esc(cmd).padEnd(8)) : ' '.repeat(8)} ${esc(text)}`),
    ];
  }

  SB.add(['news', 'changelog', 'whatsnew', 'release-notes'], args => {
    const all = args === 'all', fresh = new Set(unseen().map(n => n.id));
    const show = all ? NOTES : NOTES.slice(0, Math.max(1, fresh.size));
    const lines = [span('m', '── release notes ──')];
    for (const n of show) lines.push('', ...release(n, fresh.has(n.id)));
    if (!all && show.length < NOTES.length) lines.push('', span('d', `older: ${span('c', 'news all')}`));
    markSeen();
    return lines;
  }, { group: 'smoke break', prefix: true, usage: 'news [all]', help: "what's new in this terminal" });

  // after the page has booted: one line when there is news, then quiet until the next release
  const boot = SB.boot;
  SB.boot = async (...args) => {
    await boot(...args);
    const fresh = unseen();
    if (!fresh.length) return;
    const titles = fresh.map(n => n.title).join(' · ');
    SB.print(`${span('g', '📰 new:')} ${esc(titles)}. ${span('d', 'type')} ${span('c', 'news')} ${span('d', 'for the details.')}`);
  };
})();
