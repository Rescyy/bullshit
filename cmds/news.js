// Release notes for the smoke-break terminal: `news` lists what changed, and the page says once when there is
// something new since this browser last looked. Add a release at the top of NOTES; its id only has to be new.
// Its title, date and items are news.<key>-title, news.<key>-date and news.<key>.1, .2, ... in i18n/strings.csv.
(() => {
  'use strict';
  const SB = window.SB;
  const tr = L10n.tr;
  const { span, esc } = SB;
  const SEEN = 'sb-news-seen';

  // id, the strings' key, and the command each item is about ('' for none), in the order of news.<key>.1, .2, ...
  const NOTES = [
    ['2026-12-17-live', 'live', ['', 'weather', 'notify', 'news']],
    ['2026-12-17-pins', 'pins', ['login', 'pin', 'logout', 'login']],
    ['2026-12-17-cloud', 'cloud', ['', 'login', 'link', 'notify']],
  ].map(([id, key, cmds]) => {
    const texts = L10n.list('news.' + key);
    return { id, date: tr('news.' + key + '-date'), title: tr('news.' + key + '-title'), items: cmds.map((cmd, i) => [cmd, texts[i] || '']) };
  });

  const stored = () => { try { return localStorage.getItem(SEEN) || ''; } catch { return ''; } };
  const markSeen = () => { try { localStorage.setItem(SEEN, NOTES[0].id); } catch { } };
  // releases newer than the last one this browser saw; a first visit has seen nothing, but everything is new to it anyway
  function unseen() {
    const last = stored(), i = NOTES.findIndex(n => n.id === last);
    return i < 0 ? NOTES : NOTES.slice(0, i);
  }

  function release(n, fresh) {
    return [
      `${span(fresh ? 'g' : 'm', fresh ? '● ' + tr('news.new') : '──')} ${span('o', esc(n.title))} ${span('d', esc(n.date))}`,
      ...n.items.map(([cmd, text]) => `   ${cmd ? span('c', esc(cmd).padEnd(8)) : ' '.repeat(8)} ${esc(text)}`),
    ];
  }

  SB.add(['news', 'changelog', 'whatsnew', 'release-notes'], args => {
    const all = args === 'all', fresh = new Set(unseen().map(n => n.id));
    const show = all ? NOTES : NOTES.slice(0, Math.max(1, fresh.size));
    const lines = [span('m', `── ${tr('news.title')} ──`)];
    for (const n of show) lines.push('', ...release(n, fresh.has(n.id)));
    if (!all && show.length < NOTES.length) lines.push('', span('d', tr('news.older', { cmd: span('c', 'news all') })));
    markSeen();
    return lines;
  }, { group: 'smoke-break', prefix: true, usage: 'news [all]', help: tr('help.news') });

  // after the page has booted: one line when there is news, then quiet until the next release
  const boot = SB.boot;
  SB.boot = async (...args) => {
    await boot(...args);
    const fresh = unseen();
    if (!fresh.length) return;
    const titles = fresh.map(n => n.title).join(' · ');
    SB.print(`${span('g', '📰 ' + tr('news.new-label'))} ${esc(titles)}. ${span('d', tr('news.details', { cmd: span('c', 'news') }))}`);
  };
})();
