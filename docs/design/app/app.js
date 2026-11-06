import { W, CATALOG, CAT, SERIES, MORE_FROM, ADAPT, KIND_NAME, GROUPS, groupOf, STATUS, STATUS_NAME, UNFINISHED, TIER, SOURCE,
         TODAY, TODAY_ISO, libMatch, keySlug, unitWord } from './data.js';
import { coverBox, autoCv, esc, hash, chipText, pillText } from './covers.js';

const $ = s => document.querySelector(s);
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const content = $('#content');
const root = document.documentElement;

/* ───────── formatting ───────── */
const starStr = r => '★'.repeat(r >> 1) + (r & 1 ? '½' : '');
const progLong = pr => pr.tot ? `${chipText(pr)} of ${pr.tot}` : chipText(pr);
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const parts = d => d.split('-').map(Number);
const fmtDate = d => { if (!d) return '—'; const [y, m, dd] = parts(d); return `${MON[m - 1]} ${dd}, ${y}`; };
const shortDate = d => { const [y, m, dd] = parts(d); return `${MON[m - 1]} ${dd}${y !== 2026 ? `, ${y}` : ''}`; };
const daysAgo = d => Math.round((TODAY - new Date(d + 'T12:00:00')) / 864e5);
const rel = d => { if (!d) return ''; const n = daysAgo(d); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? `${n} days ago` : n < 14 ? 'Last week' : n < 45 ? `${Math.round(n / 7)} weeks ago` : shortDate(d); };
const relLower = d => rel(d).replace(/^(Today|Yesterday|Last week|\d+ (days|weeks) ago)$/, m => m.toLowerCase());
const chev = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m2 3.5 3 3 3-3"/></svg>';
const sortChev = up => `<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${up ? 'm2 6.5 3-3 3 3' : 'm2 3.5 3 3 3-3'}"/></svg>`;

/* catalogue items get placeholder covers once */
for (const it of Object.values(CAT)) Object.assign(it, autoCv(it));
const bySlug = s => W.find(w => keySlug(w) === s) || CAT[s];
const keyOf = it => it.id != null ? `w${it.id}` : `c${it.slug}`;
const itemByKey = k => k[0] === 'w' ? W[+k.slice(1)] : CAT[k.slice(1)];
const seedOf = it => it.id != null ? it.id : hash(it.slug);

/* ───────── state ───────── */
const VIEWS = ['home', 'library', 'tiers', 'browse', 'stats', 'import', 'settings'];
const S = {
  lib: {tab:'all', group:null, sort:'updated', mode:'grid', list:{key:'title', dir:1}},
  tiers: {love:false, group:null},
  browse: {group:'ma', sort:'trending', genre:null, decade:null, pages:1},
  stats: {year: 2026},
  pal: {open:false, q:'', scope:null, sel:0, mode:'input', rows:[], searching:false, msg:''},
  q: '', sel: {}, scroll: {}, from: 'library', depth: 0, ql: null, menu: null,
};
let route = parse();

/* ───────── view transitions ───────── */
function vt(kind, update){
  if (RM || !document.startViewTransition){ update(); return; }
  root.dataset.vt = kind;
  const t = document.startViewTransition(update);
  t.finished.finally(() => { if (root.dataset.vt === kind) delete root.dataset.vt; });
}

/* ───────── routing ───────── */
function parse(){
  const [a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (a === 'work' && W[+b]) return {view:'work', id:+b};
  if (a === 'c' && CAT[b]) return {view:'cat', slug:b};
  return {view: VIEWS.includes(a) ? a : 'home'};
}
const rkey = r => r.view === 'work' ? `work/${r.id}` : r.view === 'cat' ? `c/${r.slug}` : r.view;
const isDetail = () => route.view === 'work' || route.view === 'cat';
function go(h){
  if (location.hash === h) return;
  if (!isDetail()) S.from = route.view;
  S.depth++;
  location.hash = h;
}
function back(){
  if (S.depth > 0){ S.depth--; history.back(); }
  else if (isDetail()) location.hash = `#/${S.from}`;
}
addEventListener('hashchange', () => {
  S.scroll[rkey(route)] = content.scrollTop;
  route = parse();              // switch immediately so keys pressed mid-transition act on the new page
  closeMenu(); closeQL(true);
  vt('nav', () => {
    render();
    content.scrollTop = S.scroll[rkey(route)] || 0;
  });
});
const openItem = it => go(it.id != null ? `#/work/${it.id}` : `#/c/${it.slug}`);

/* ───────── shared bits ───────── */
function setToolbar(title, sub = '', tools = ''){
  $('#tbTitle').textContent = title;
  $('#tbSub').textContent = sub;
  $('#tbSub').style.display = sub ? '' : 'none';
  $('#tbTools').innerHTML = tools;
  $('#backBtn').disabled = S.depth === 0 && !isDetail();
}
const setScope = html => { $('#scope').innerHTML = html; };
const setHints = h => { $('#hints').innerHTML = h.map(x => `<span>${x}</span>`).join(''); };
const popBtn = (id, label, value) => `<button class="pop" data-menu="${id}">${label ? `<span class="lbl">${label}</span>` : ''}${esc(value)}${chev}</button>`;
const filtered = (list, q = S.q) => {
  q = q.trim().toLowerCase();
  return q ? list.filter(w => `${w.t} ${w.o || ''} ${w.by}`.toLowerCase().includes(q)) : list;
};

function libCard(w, {sub, bar} = {}){
  const live = w.pr && (w.s === 'in_progress' || w.s === 'caught_up');
  const pct = bar && w.pr && w.pr.tot ? Math.round(w.pr.p / w.pr.tot * 100) : null;
  return `<div class="card" data-key="w${w.id}" style="--c:${w.c}">
    <div class="art">${coverBox(w, w.id, 150, {pills:true, vt:`cv-w${w.id}`})}${live ? `<button class="plus" data-act="bump" data-w="${w.id}" title="+1 (=)">+</button>` : ''}</div>
    ${pct != null ? `<div class="cbar"><i data-bar="${w.id}" style="width:${pct}%"></i></div>` : ''}
    <div style="view-transition-name:mt-w${w.id}"><div class="t">${esc(w.t)}</div>
    <div class="s"><span>${sub || `${KIND_NAME[w.k]} · ${w.y}`}</span>${w.love ? '<span class="love" data-love="' + w.id + '">♥</span>' : `<span class="love" data-love="${w.id}"></span>`}</div></div>
  </div>`;
}

/* ───────── render ───────── */
function render(){
  const v = route.view;
  const navView = isDetail() ? S.from : v;
  document.querySelectorAll('.side .item').forEach(i => i.classList.toggle('on', i.dataset.view === navView));
  $('#navCount').textContent = W.length;
  content.className = 'content';
  content.style.removeProperty('--tint');
  setScope('');
  ({home:renderHome, library:renderLibrary, tiers:renderTiers, browse:renderBrowse, stats:renderStats, import:renderImport,
    settings:renderSettings, work:renderWork, cat:renderCat})[v]();
  restoreSel();
}

/* Home: what you're in the middle of, what you did lately, what's next */
const VERB = {manga:'Read', manhwa:'Read', manhua:'Read', web_novel:'Read', light_novel:'Read', book:'Read', comic:'Read',
  anime:'Watched', show:'Watched', movie:'Watched', game:'Played', album:'Listened to'};
const rewatch = k => ['anime', 'show', 'movie'].includes(k);
function phrase(w, t){
  let m;
  if ((m = t.match(/^Progress → (.+)$/))) return `${VERB[w.k]} ${m[1]}`;
  if (t === 'Completed' || /→ Completed$/.test(t)) return w.k === 'movie' ? 'Watched' : w.k === 'album' ? 'Listened' : 'Finished';
  if (t.startsWith('Completed again')) return rewatch(w.k) ? 'Rewatched' : w.k === 'game' ? 'Replayed' : 'Finished again';
  if ((m = t.match(/^Rated (★+½?)( \(provisional\))?$/))) return `Rated <span class="st">${m[2] ? '~' : ''}${m[1]}</span>`;
  if (t === 'Started reread') return rewatch(w.k) ? 'Started a rewatch' : 'Started a reread';
  if (t.startsWith('Added to Library')) return 'Added';
  return esc(t);
}
const dayLabel = d => { const n = daysAgo(d); if (n <= 0) return 'Today'; if (n === 1) return 'Yesterday';
  if (n < 7) return ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(d + 'T12:00:00').getDay()]; return shortDate(d); };
function diaryHTML(limit){
  const evs = W.flatMap(w => w.hist.map(h => ({...h, w}))).sort((a, b) => b.d.localeCompare(a.d)).slice(0, limit * 2);
  const days = [];
  for (const e of evs){
    const l = dayLabel(e.d);
    if (!days.length || days.at(-1).l !== l) days.push({l, rows:[]});
    const rows = days.at(-1).rows, same = rows.find(r => r.w === e.w);
    if (same) same.p.push(phrase(e.w, e.t)); else rows.push({w:e.w, p:[phrase(e.w, e.t)]});
  }
  let left = limit;   // show at most `limit` lines
  for (const g of days){ g.rows = g.rows.slice(0, Math.max(0, left)); left -= g.rows.length; }
  return `<div class="diary">${days.filter(g => g.rows.length).map(g => `<div class="dgroup"><div class="dday">${g.l}</div><div>${g.rows.map(e =>
    `<div class="drow nav" data-key="w${e.w.id}">${coverBox(e.w, e.w.id, e.w.k === 'album' ? 30 : 22, {dw:false})}<b>${esc(e.w.t)}</b><span class="what">${e.p.reverse().join(' · ')}</span><span class="kind">${KIND_NAME[e.w.k]}</span></div>`
  ).join('')}</div></div>`).join('')}</div>`;
}
function renderHome(){
  setToolbar('Home', `${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][TODAY.getDay()]}, ${MON[TODAY.getMonth()]} ${TODAY.getDate()}`);
  setHints(['Space Quick Look', '↩ Open', '+ Progress']);
  const prog = W.filter(w => w.s === 'in_progress').sort((a, b) => b.updated.localeCompare(a.updated));
  const done = W.filter(w => w.s === 'completed').sort((a, b) => (b.finished || '').localeCompare(a.finished || ''));
  const next = W.filter(w => w.s === 'backlog').sort((a, b) => b.added.localeCompare(a.added));
  const waiting = W.filter(w => ['caught_up', 'hiatus'].includes(w.s));
  const thisYear = done.filter(w => (w.finished || '').startsWith('2026')).length;
  content.innerHTML = `
    <div class="section"><h2 class="sh">Continue</h2>
      <div class="shelf">${prog.map(w => libCard(w, {bar:true,
        sub:`<span class="prog-text" data-w="${w.id}">${w.pr ? progLong(w.pr) : 'Started ' + relLower(w.started)}</span>`})).join('')}</div>
      ${waiting.length ? `<p class="waiting">Waiting on new releases: ${waiting.map(w => `<a class="nav" data-key="w${w.id}">${esc(w.t)}</a>${w.s === 'hiatus' ? ' (on hiatus)' : ''}`).join(', ')}</p>` : ''}</div>
    <div class="section"><h2 class="sh">Lately</h2>${diaryHTML(8)}</div>
    <div class="section"><h2 class="sh">Recently Finished<span>${thisYear} this year</span><a data-go="#/library?completed">Show All</a></h2>
      <div class="shelf">${done.slice(0, 10).map(w => libCard(w, {sub:`${w.r ? `<span class="stars-s">${starStr(w.r)}</span>&nbsp;· ` : ''}${shortDate(w.finished)}`})).join('')}</div></div>
    <div class="section"><h2 class="sh">Up Next<a data-go="#/library?backlog">Show All</a></h2>
      <div class="shelf">${next.map(w => libCard(w, {sub:`Added ${relLower(w.added)}`})).join('')}</div></div>`;
}

/* Library */
const SORTS = {updated:'Recently Updated', title:'Title', rating:'Rating', year:'Year', added:'Date Added'};
const sortFns = {
  updated:(a, b) => (b.updated || '').localeCompare(a.updated || ''), title:(a, b) => a.t.localeCompare(b.t),
  rating:(a, b) => (b.r || 0) - (a.r || 0) || a.t.localeCompare(b.t), year:(a, b) => b.y - a.y, added:(a, b) => (b.added || '').localeCompare(a.added || ''),
};
function libBase(){
  const g = S.lib.group && GROUPS.find(x => x.id === S.lib.group);
  return filtered(W.filter(w => !g || g.kinds.includes(w.k)));
}
function renderLibrary(){
  const L = S.lib, base = libBase();
  const counts = Object.fromEntries(STATUS.map(([id]) => [id, base.filter(w => w.s === id).length]));
  if (L.tab !== 'all' && !counts[L.tab]) L.tab = 'all';
  setToolbar('Library', `${base.length} ${base.length === 1 ? 'work' : 'works'}`,
    `<div class="seg"><button class="${L.mode === 'grid' ? 'on' : ''}" data-act="mode" data-v="grid" title="Grid"><svg viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg></button>` +
    `<button class="${L.mode === 'list' ? 'on' : ''}" data-act="mode" data-v="list" title="List"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11"/></svg></button></div>`);
  setScope(`<div class="tabs">${[['all', 'All', base.length], ...STATUS.filter(([id]) => counts[id]).map(([id, n]) => [id, n, counts[id]])]
      .map(([id, n, c]) => `<button class="tab${L.tab === id ? ' on' : ''}" data-act="tab" data-v="${id}">${n}<span>${c}</span></button>`).join('')}</div>
    <div class="right">${L.mode === 'grid' ? popBtn('libsort', 'Sort:', SORTS[L.sort]) : ''}${popBtn('libmedia', '', L.group ? GROUPS.find(g => g.id === L.group).name : 'All Media')}</div>`);
  setHints(['Space Quick Look', '↩ Open', '+ Progress', 'b s c Status']);
  const items = base.filter(w => L.tab === 'all' || w.s === L.tab);
  if (!items.length){ content.innerHTML = emptyState('No results', `Nothing in your library matches “${esc(S.q)}”.`); return; }
  if (L.mode === 'list'){
    content.classList.add('list');
    const {key, dir} = L.list;
    const val = {title:w => w.t.toLowerCase(), kind:w => KIND_NAME[w.k], status:w => STATUS.findIndex(s => s[0] === w.s),
      progress:w => w.pr ? (w.pr.tot ? w.pr.p / w.pr.tot : 0) : -1, rating:w => w.r || 0, love:w => w.love ? 1 : 0, updated:w => w.updated || ''}[key];
    const rows = [...items].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.t.localeCompare(b.t); });
    const cols = [['title', 'Title'], ['kind', 'Kind'], ['status', 'Status'], ['progress', 'Progress'], ['rating', 'Rating'], ['love', '♥'], ['updated', 'Last Updated']];
    content.innerHTML = `<div class="thead"><span></span>${cols.map(([k, l]) => `<button class="th${k === key ? ' on' : ''}${k === 'updated' ? ' r' : ''}" data-act="lsort" data-v="${k}">${l}${k === key ? sortChev(dir > 0) : ''}</button>`).join('')}</div>` +
      rows.map(w => {
        let tags = '';
        if (w.rr) tags += '<span class="tag">Reread</span>';
        if (w.x > 1) tags += `<span class="tag">×${w.x}</span>`;
        if (w.r === 10 && !w.why) tags += '<span class="tag">Why?</span>';
        return `<div class="tr" data-key="w${w.id}" style="--c:${w.c}">
          ${coverBox(w, w.id, w.k === 'album' ? 32 : 26, {vt:`cv-w${w.id}`})}
          <div class="tt"><b>${esc(w.t)}${tags}</b><span class="muted">${esc(w.by)}</span></div>
          <div class="muted">${KIND_NAME[w.k]}</div><div class="muted">${STATUS_NAME[w.s]}</div>
          <div class="muted prog-text" data-w="${w.id}">${w.pr ? progLong(w.pr) : '—'}</div>
          <div class="muted" title="${w.r ? TIER[w.r] : ''}">${w.r ? (w.prov ? '~' : '') + starStr(w.r) : '—'}</div>
          <div><span class="love" data-love="${w.id}">${w.love ? '♥' : ''}</span></div><div class="muted r">${rel(w.updated)}</div></div>`;
      }).join('');
    return;
  }
  const sections = L.tab === 'all' ? STATUS.map(s => s[0]) : [L.tab];
  content.innerHTML = sections.map(st => {
    const list = items.filter(w => w.s === st).sort(sortFns[L.sort]);
    return list.length ? `<div class="section"><h2 class="sh">${STATUS_NAME[st]}<span>${list.length}</span></h2><div class="grid">${list.map(w => libCard(w)).join('')}</div></div>` : '';
  }).join('');
}

/* Tiers */
function renderTiers(){
  const T = S.tiers, g = T.group && GROUPS.find(x => x.id === T.group);
  const pool = filtered(W.filter(w => (!g || g.kinds.includes(w.k)) && (!T.love || w.love)));
  const rated = pool.filter(w => w.r);
  setToolbar('Tiers', `${rated.length} rated`);
  setScope(`<button class="toggle${T.love ? ' on' : ''}" data-act="tlove"><b>♥</b> Only</button>
    <div class="right">${popBtn('tiermedia', '', g ? g.name : 'All Media')}</div>`);
  setHints(['Space Quick Look', '↩ Open', 'L ♥']);
  const tcard = w => `<div class="tcard" data-key="w${w.id}" style="--c:${w.c}">${coverBox(w, w.id, 100, {vt:`cv-w${w.id}`})}<div class="t2">${esc(w.t)}</div></div>`;
  const rows = list => GROUPS.map(gr => {
    const ws = list.filter(w => gr.kinds.includes(w.k)).sort((a, b) => a.t.localeCompare(b.t));
    return ws.length ? `<div class="trow"><div class="tl">${gr.name}</div><div class="tcovers">${ws.map(tcard).join('')}</div></div>` : '';
  }).join('');
  let html = '';
  for (let r = 10; r >= 2; r--){
    const list = rated.filter(w => w.r === r);
    if (list.length) html += `<div class="tier"><h2 class="sh"><span class="stars-t">${starStr(r)}</span><em>${TIER[r]}</em><span>${list.length}</span></h2>${rows(list)}</div>`;
  }
  const unrated = pool.filter(w => !w.r && w.s === 'completed');
  if (unrated.length) html += `<div class="tier"><h2 class="sh">Unrated<span>${unrated.length}</span></h2>${rows(unrated)}</div>`;
  content.innerHTML = html || emptyState('Nothing here', 'No rated works match these filters.');
}

/* Browse: a search tool, not a feed — 30 per page and a More button */
const BSORTS = {trending:'Trending', popular:'Popular', top:'Top Rated', new:'New'};
const DECADES = {'2020':'2020s', '2010':'2010s', '2000':'2000s', '1990':'1990s', old:'Before 1990'};
function browseItems(){
  const B = S.browse;
  let list = CATALOG[B.group].filter(it => (!B.genre || it.g.includes(B.genre)) &&
    (!B.decade || (B.decade === 'old' ? it.y < 1990 : Math.floor(it.y / 10) * 10 === +B.decade)));
  list = filtered(list);
  const o = {trending:it => hash(it.slug + 't'), popular:it => hash(it.slug + 'p'), top:it => it.rank * 7919 % 101, new:it => -it.y}[B.sort];
  return [...list].sort((a, b) => o(a) - o(b));
}
function renderBrowse(){
  const B = S.browse, all = browseItems(), shown = all.slice(0, B.pages * 30);
  const genres = [...new Set(CATALOG[B.group].flatMap(it => it.g))].sort();
  setToolbar('Browse', `${GROUPS.find(g => g.id === B.group).name} · ${BSORTS[B.sort]}`);
  setScope(`<div class="tabs">${GROUPS.map(g => `<button class="tab${B.group === g.id ? ' on' : ''}" data-act="bgroup" data-v="${g.id}">${g.name}</button>`).join('')}</div>
    <div class="right">${popBtn('bsort', 'Sort:', BSORTS[B.sort])}${popBtn('bgenre', '', B.genre || 'All Genres')}${popBtn('bdecade', '', B.decade ? DECADES[B.decade] : 'Any Year')}</div>`);
  setHints(['Space Quick Look', '↩ Open', 'b s c Add']);
  if (!genres.includes(B.genre)) B.genre = null;
  if (!shown.length){ content.innerHTML = emptyState('No results', 'Try another genre or year.'); return; }
  content.innerHTML = `<div class="grid">${shown.map(it => {
    const w = libMatch(it), x = w || it, key = keyOf(x);
    return `<div class="card" data-key="${key}" style="--c:${x.c}">
      <div class="art">${coverBox(x, seedOf(x), 150, {vt:`cv-${key}`, badge: w ? '<span class="pill lib">✓ In Library</span>' : '', dw: !!w})}${w ? '' : `<button class="addbtn" data-act="add" data-slug="${it.slug}" title="Add to Backlog (b)">+</button>`}</div>
      <div class="t">${esc(x.t)}</div><div class="s"><span>${KIND_NAME[x.k]} · ${x.y}</span></div></div>`;
  }).join('')}</div>${all.length > shown.length ? `<div class="more"><button class="btn" data-act="more">Show ${Math.min(30, all.length - shown.length)} More</button></div>` : ''}`;
}

/* Work detail */
function renderWork(){
  const w = W[route.id];
  setToolbar(viewName(S.from), '');
  setHints(['Esc Back', 'r Rate', 'l ♥', '+ Progress', 'b s c Status']);
  content.classList.add('tinted');
  content.style.setProperty('--tint', w.c);
  content.innerHTML = `<div class="detail" style="--c:${w.c}">
    <div class="dleft">${coverBox(w, w.id, w.k === 'album' ? 300 : 260, {vt:`cv-w${w.id}`, extra:' dcover'})}</div>
    <div class="dright">
      ${heroHTML(w)}
      <div id="panel">${panelHTML(w)}</div>
      ${relatedHTML(w)}
      <div class="dsec"><h2 class="sh">History<span>${w.hist.length}</span></h2>
        <div class="hist" id="hist">${w.hist.map(h => `<div class="hrow"><span class="hd">${fmtDate(h.d)}</span><span>${phrase(w, h.t)}</span></div>`).join('')}</div>
        ${w.hist.length > 4 ? '<button class="linkbtn" data-act="histall">Show All</button>' : ''}</div>
    </div></div>`;
}
function heroHTML(it){
  return `<div class="eyebrow">${KIND_NAME[it.k]} · ${it.y}${it.series ? ` · ${SERIES[it.series.id].name}, ${SERIES[it.series.id].unit} ${it.series.n}` : ''}</div>
    <h1 class="dtitle">${esc(it.t)}</h1>
    <div class="dby">${esc(it.by)}${it.o && it.o !== it.t ? `<span class="alt">${esc(it.o)}</span>` : ''}</div>
    <div class="chips">${(it.g || []).map(g => `<span class="chip">${esc(g)}</span>`).join('')}</div>
    ${it.syn ? `<p class="syn">${esc(it.syn)}</p>` : '<p class="syn" style="color:var(--text-3)">No synopsis from the source.</p>'}
    <div class="links"><a data-act="src">View on ${SOURCE[it.k]} ↗</a></div>`;
}
function starsHTML(r){
  return `<div class="stars" tabindex="0" data-act="stars" title="r to rate · ← → half-stars · 0 clears">${[1, 2, 3, 4, 5].map(i => {
    const f = r ? Math.max(0, Math.min(2, r - (i - 1) * 2)) * 50 : 0;
    return `<span class="star" data-i="${i}" style="--f:${f}%"><i class="l" data-v="${i === 1 ? 2 : i * 2 - 1}"></i><i class="r" data-v="${i * 2}"></i></span>`;
  }).join('')}</div>`;
}
function panelHTML(w){
  const pct = w.pr && w.pr.tot ? Math.round(w.pr.p / w.pr.tot * 100) : null;
  const chk = (act, on, label) => `<button class="chk${on ? ' on' : ''}" data-act="${act}">${on ? '✓ ' : ''}${label}</button>`;
  const dates = [w.started && `Started ${fmtDate(w.started)}`, w.finished && `Finished ${fmtDate(w.finished)}`, `Added ${fmtDate(w.added)}`].filter(Boolean).join(' · ');
  return `<div class="ebar">
      <button class="popbtn" data-menu="status">${STATUS_NAME[w.s]}${chev}</button>
      ${w.pr ? `<span class="stepper"><button data-act="bump" data-w="${w.id}" data-d="-1">−</button><span class="v prog-text" data-w="${w.id}">${progLong(w.pr)}</span><button data-act="bump" data-w="${w.id}" data-d="1">+</button></span>${pct != null ? `<div class="bar"><i data-bar="${w.id}" style="width:${pct}%"></i></div>` : ''}` : ''}
      <span class="rate">${starsHTML(w.r)}<span class="tlabel" id="tlabel">${w.r ? TIER[w.r] : 'Not rated yet'}</span></span>
      <button class="heart${w.love ? ' on' : ''}" data-act="love" title="Love (l)"><span>${w.love ? '♥' : '♡'}</span></button>
    </div>
    ${w.r === 9 ? '<p class="nudge">Would you hand this to someone who doesn’t like the genre?</p>' : ''}
    <div class="emeta"><span>${dates}</span>${chk('prov', w.prov, 'Provisional')}${chk('owned', w.owned, 'Owned')}
      ${w.rr ? '<span class="tag" style="margin:0">Reread</span>' : ''}${w.x > 1 ? `<span class="tag" style="margin:0">×${w.x}</span>` : ''}
      <span class="eact">${w.s === 'completed' ? '<button class="btn small" data-act="reread">Start Reread</button>' : ''}
        <button class="icon-btn" data-act="moremenu" title="More"><svg viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg></button></span>
    </div>
    ${w.r === 10 ? `<div class="jblock"><label class="jlabel" for="why">What did it change?</label><textarea class="journal why" id="why" rows="2" placeholder="Optional. The cover shows “Why?” until you write something.">${esc(w.why)}</textarea></div>` : ''}
    <div class="jblock"><label class="jlabel" for="note">Notes</label><textarea class="journal" id="note" rows="2" placeholder="Anything you want to remember (e)">${esc(w.note)}</textarea></div>`;
}
function stripCard(it, cur, label){
  const w = it.id != null ? it : libMatch(it), x = w || it;
  const sub = label || (w ? `${STATUS_NAME[w.s]}${w.r ? ' · ' + starStr(w.r) : ''}` : 'Not in Library');
  return `<div class="scard nav${cur ? ' cur' : ''}" data-key="${keyOf(x)}" style="--c:${x.c}">${coverBox(x, seedOf(x), 96, {dw:false})}
    <div class="t2">${esc(x.t)}</div><div class="s2">${sub}</div></div>`;
}
function relatedHTML(it){
  let html = '';
  if (it.series){
    const s = SERIES[it.series.id];
    html += `<div class="dsec"><h2 class="sh">${s.name}</h2><div class="strip">${s.items.map((sl, n) => {
      const x = bySlug(sl), w = x.id != null ? x : libMatch(x);
      return stripCard(x, w && w.id === it.id, `${s.unit} ${n + 1} · ${w ? STATUS_NAME[w.s] : 'Not in Library'}`);
    }).join('')}</div></div>`;
  }
  const more = (MORE_FROM[it.by] || []).map(bySlug).filter(x => x && x.t !== it.t);
  if (more.length) html += `<div class="dsec"><h2 class="sh">More from ${esc(it.by)}</h2><div class="strip">${more.map(x => stripCard(x)).join('')}</div></div>`;
  const ad = (ADAPT[it.t] || []).map(bySlug);
  if (ad.length) html += `<div class="dsec"><h2 class="sh">Adaptations</h2>${ad.map(x => {
    const w = libMatch(x);
    return `<div class="arow nav" data-key="${keyOf(w || x)}"><span class="t3">${esc(x.t)}</span><span class="m3">${KIND_NAME[x.k]} · ${x.y}</span>
      ${w ? `<span class="m3">· ${STATUS_NAME[w.s]}</span>` : `<button class="btn" data-act="add" data-slug="${x.slug}">Add</button>`}</div>`;
  }).join('')}</div>`;
  return html;
}

/* Catalogue item that isn't in the library yet */
function renderCat(){
  const it = CAT[route.slug], w = libMatch(it);
  if (w){ history.replaceState(null, '', `#/work/${w.id}`); route = {view:'work', id:w.id}; renderWork(); return; }
  setToolbar(viewName(S.from), '');
  setHints(['Esc Back', 'b Backlog', 's Start', 'c Completed']);
  content.classList.add('tinted');
  content.style.setProperty('--tint', it.c);
  content.innerHTML = `<div class="detail" style="--c:${it.c}">
    <div class="dleft">${coverBox(it, seedOf(it), it.k === 'album' ? 300 : 260, {vt:`cv-c${it.slug}`, dw:false})}</div>
    <div class="dright">${heroHTML(it)}
      <div class="ebar"><span class="hint">Not in your library</span>
        <button class="btn primary" data-act="add" data-slug="${it.slug}" data-st="backlog">Add to Backlog</button>
        <button class="btn" data-act="add" data-slug="${it.slug}" data-st="in_progress">Start Now</button>
        ${it.k === 'album' ? '' : `<button class="btn" data-act="add" data-slug="${it.slug}" data-st="completed">Mark Completed</button>`}</div>
      ${relatedHTML(it)}
    </div></div>`;
}

/* the rest of the sidebar */
const viewName = v => ({home:'Home', library:'Library', tiers:'Tiers', browse:'Browse', stats:'Stats', import:'Import', settings:'Settings'})[v];
const emptyState = (title, body, icon = '') => `<div class="empty">${icon}<b>${title}</b>${body}</div>`;
function renderStats(){
  const Y = S.stats.year, ys = String(Y);
  const years = [...new Set(W.filter(w => w.finished).map(w => +w.finished.slice(0, 4)))].sort((a, b) => b - a);
  setToolbar('Stats', ys);
  setScope(`<div class="tabs">${years.map(y => `<button class="tab${y === Y ? ' on' : ''}" data-act="year" data-v="${y}">${y}</button>`).join('')}</div>`);
  setHints(['Space Quick Look', '↩ Open']);
  const fin = W.filter(w => (w.finished || '').startsWith(ys)).sort((a, b) => a.finished.localeCompare(b.finished));
  const started = W.filter(w => (w.started || '').startsWith(ys) && !(w.finished || '').startsWith(ys));
  const list = xs => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const byGroup = GROUPS.map(g => [g, fin.filter(w => g.kinds.includes(w.k)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const noun = {ma:['manga or anime', 'manga and anime'], lw:['novel', 'novels'], bk:['book', 'books'], sh:['show', 'shows'], mv:['movie', 'movies'], gm:['game', 'games'], mu:['album', 'albums']};
  const rated = fin.filter(w => w.r), fives = fin.filter(w => w.r === 10), loved = fin.filter(w => w.love);
  const lede = fin.length
    ? `You finished ${plural(fin.length, 'thing', 'things')} in ${Y}: ${list(byGroup.map(([g, n]) => `${n} ${noun[g.id][n === 1 ? 0 : 1]}`))}.`
      + (fives.length ? ` ${list(fives.map(w => `<a class="nav" data-key="w${w.id}">${esc(w.t)}</a>`))} ${fives.length === 1 ? 'got' : 'got'} five stars.` : '')
      + (loved.length ? ` You loved ${plural(loved.length, 'of them', 'of them')}.`.replace('1 of them', 'one of them') : '')
    : `Nothing finished in ${Y} yet.`;
  const lastMonth = Y === TODAY.getFullYear() ? TODAY.getMonth() : 11;
  const FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  let months = '';
  for (let m = lastMonth; m >= 0; m--){
    const mm = String(m + 1).padStart(2, '0');
    const ws = fin.filter(w => w.finished.slice(5, 7) === mm);
    months += `<div class="mrow${ws.length ? '' : ' none'}"><div class="ml">${FULL[m]}</div><div class="tcovers">${ws.length
      ? ws.map(w => `<div class="tcard" data-key="w${w.id}" style="--c:${w.c}">${coverBox(w, w.id, 84, {vt:`cv-w${w.id}`})}<div class="t2">${esc(w.t)}</div><div class="s2">${w.r ? `<span class="stars-s">${starStr(w.r)}</span>` : 'Unrated'}${w.love ? ' <span class="love">♥</span>' : ''}</div></div>`).join('')
      : '<span class="nothing">—</span>'}</div></div>`;
  }
  content.innerHTML = `<div class="year">
    <h1 class="yt">${Y}</h1>
    <p class="lede">${lede}${started.length ? ` You also started ${plural(started.length, 'thing', 'things')} you haven’t finished yet.` : ''}</p>
    <div class="months">${months}</div>
    <p class="alltime">All time: ${plural(W.length, 'work', 'works')} in your library, ${W.filter(w => w.love).length} loved, ${W.filter(w => w.r).length} rated.</p>
  </div>`;
}
function renderImport(){
  setToolbar('Import'); setHints([]);
  content.innerHTML = emptyState('Import isn’t in this mock yet', 'COMPENDIUM text, Letterboxd and Backloggd feed one review queue.', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5M5 7l3 3 3-3"/><path d="M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2"/></svg>');
}
function renderSettings(){
  setToolbar('Settings'); setHints([]);
  const dark = root.dataset.theme !== 'light';
  content.innerHTML = `<div class="settings">
    <h3>Appearance</h3>
    <div class="group"><div class="grow"><span class="gl">Theme</span><span class="gc"><div class="seg">
      <button class="${dark ? 'on' : ''}" data-act="theme" data-v="dark">Dark</button><button class="${dark ? '' : 'on'}" data-act="theme" data-v="light">Light</button></div></span></div></div>
    <h3>Tier Labels</h3>
    <div class="group">${Object.keys(TIER).sort((a, b) => b - a).map(r => `<div class="grow"><span class="gl" style="color:var(--accent)">${starStr(+r)}</span><span class="gc"><span class="tlabel">${TIER[r]}</span></span></div>`).join('')}</div>
    <h3>Data</h3>
    <div class="group"><div class="grow"><span class="gl">Data Folder</span><span class="gc"><span style="color:var(--text-2)">~/Library/Application Support/Compendium</span><button class="btn" data-act="noop" style="margin-left:auto">Reveal in Finder</button></span></div></div>
  </div>`;
}

/* ───────── selection ───────── */
function select(key, scroll = true){
  content.querySelectorAll('[data-key].sel').forEach(e => e.classList.remove('sel'));
  const el = content.querySelector(`[data-key="${key}"]`);
  if (!el) return;
  el.classList.add('sel');
  S.sel[rkey(route)] = key;
  if (scroll) el.scrollIntoView({block:'nearest', behavior: RM ? 'auto' : 'smooth'});
  if (S.ql) refreshQL();
  showInfo();
}
function restoreSel(){
  const els = [...content.querySelectorAll('[data-key]:not(.nav)')];
  if (!els.length){ showInfo(); return; }
  const k = S.sel[rkey(route)];
  select(els.some(e => e.dataset.key === k) ? k : els[0].dataset.key, false);
}
const selKey = () => isDetail() ? (route.view === 'work' ? `w${route.id}` : `c${route.slug}`) : S.sel[rkey(route)];
const selItem = () => { const k = selKey(); return k ? itemByKey(k) : null; };
function neighbour(dir){
  const els = [...content.querySelectorAll('[data-key]:not(.nav)')];
  const cur = content.querySelector('[data-key].sel:not(.nav)');
  if (!cur) return els[0]?.dataset.key;
  const i = els.indexOf(cur);
  const list = content.classList.contains('list');
  if (dir === 'left' || dir === 'right'){
    if (list) return cur.dataset.key;
    return els[Math.max(0, Math.min(els.length - 1, i + (dir === 'right' ? 1 : -1)))].dataset.key;
  }
  if (list) return els[Math.max(0, Math.min(els.length - 1, i + (dir === 'down' ? 1 : -1)))].dataset.key;
  const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, down = dir === 'down';
  const cand = els.map(e => ({e, r:e.getBoundingClientRect()})).filter(({r}) => down ? r.top > c.top + 20 : r.top < c.top - 20);
  if (!cand.length) return cur.dataset.key;
  const edge = down ? Math.min(...cand.map(x => x.r.top)) : Math.max(...cand.map(x => x.r.top));
  const row = cand.filter(x => Math.abs(x.r.top - edge) < 30);
  return row.reduce((a, b) => Math.abs(b.r.left + b.r.width / 2 - cx) < Math.abs(a.r.left + a.r.width / 2 - cx) ? b : a).e.dataset.key;
}

/* status bar */
let noteT = 0, noteSticky = false;
function showInfo(){
  if (noteSticky) return;
  const box = $('#selInfo');
  if (isDetail()){
    const it = selItem(), w = it.id != null ? it : null;
    box.innerHTML = w ? `Added ${fmtDate(w.added)} · Updated ${relLower(w.updated)}` : `${SOURCE[it.k]} · not in your library`;
    return;
  }
  const it = selItem();
  if (!it){ box.textContent = ''; return; }
  const w = it.id != null ? it : libMatch(it);
  if (!w){ box.innerHTML = `<span><b>${esc(it.t)}</b> &nbsp;·&nbsp; ${esc(it.by)} &nbsp;·&nbsp; ${KIND_NAME[it.k]}, ${it.y} &nbsp;·&nbsp; Not in Library</span>`; return; }
  const p = [`<b>${esc(w.t)}</b>`, esc(w.by), w.pr ? `${STATUS_NAME[w.s]}, ${progLong(w.pr)}` : STATUS_NAME[w.s],
    w.r ? `${w.prov ? '~' : ''}${starStr(w.r)} <span class="label">${TIER[w.r]}</span>` : 'Unrated'];
  if (w.love) p.push('<span class="love">♥</span>');
  box.innerHTML = `<span>${p.join(' &nbsp;·&nbsp; ')}</span>`;
}
function notice(msg, action, ms = 2200){
  const box = $('#selInfo');
  box.innerHTML = `<span class="note">${esc(msg)}</span>${action ? `<button class="btn" id="noteAct">${action.label}</button>` : ''}`;
  if (action) $('#noteAct').onclick = () => { noteSticky = false; action.run(); };
  noteSticky = true;
  clearTimeout(noteT);
  noteT = setTimeout(() => { noteSticky = false; showInfo(); }, ms);
}

/* ───────── actions ───────── */
const ev = (w, t) => { w.hist.unshift({d:TODAY_ISO, t}); w.updated = TODAY_ISO; };
function roll(el, text){
  const old = el.dataset.val ?? el.textContent;   // never read a half-rolled odometer
  el.dataset.val = text;
  if (RM || old === text){ el.textContent = text; return; }
  el.innerHTML = `<span class="odo"><span class="o">${esc(old)}</span><span class="n">${esc(text)}</span></span>`;
  clearTimeout(el._t); el._t = setTimeout(() => { el.textContent = text; }, 280);
}
function bump(w, d){
  if (!w || w.id == null) return;
  if (!w.pr){ notice(w.k === 'album' ? 'Albums don’t track progress' : `No progress tracked for ${w.t}`); return; }
  if (d === .5 && w.pr.u === 'EP'){ notice('Half steps are for chapters and volumes'); return; }
  const old = w.pr.p;
  let p = +(old + d).toFixed(1);
  p = Math.max(0, w.pr.tot ? Math.min(p, w.pr.tot) : p);
  if (p === old){ notice(p === w.pr.tot ? `Already at the last ${unitWord(w.pr)}` : 'Nothing to undo'); return; }
  w.pr.p = p; ev(w, `Progress → ${chipText(w.pr)}`);
  document.querySelectorAll(`.prog[data-w="${w.id}"]`).forEach(el => roll(el, pillText(w)));
  document.querySelectorAll(`.prog-text[data-w="${w.id}"]`).forEach(el => roll(el, progLong(w.pr)));
  document.querySelectorAll(`[data-bar="${w.id}"]`).forEach(el => { el.style.width = Math.round(p / w.pr.tot * 100) + '%'; });
  if (w.pr.tot && p === w.pr.tot && (w.s === 'in_progress' || w.s === 'caught_up'))
    notice(`That was the last ${unitWord(w.pr)} of ${w.t}.`, {label:'Mark Completed', run:() => setStatus(w, 'completed')}, 9000);
  else showInfo();
}
function setStatus(w, st){
  if (!w || w.s === st) return;
  vt('update', () => {
    const was = w.s;
    w.s = st;
    if (st === 'in_progress' && !w.started) w.started = TODAY_ISO;
    if (st === 'completed'){ w.finished = TODAY_ISO; w.x = (w.x || 0) + 1; w.rr = 0; w.prov = 0; }
    ev(w, st === 'completed' && w.x > 1 ? `Completed again (×${w.x})` : `${STATUS_NAME[was]} → ${STATUS_NAME[st]}`);
    render();
  });
  notice(`${w.t} → ${STATUS_NAME[st]}`);
}
function toggleLove(w){
  if (!w || w.id == null) return;
  w.love = w.love ? 0 : 1; ev(w, w.love ? 'Loved' : 'Removed ♥');
  document.querySelectorAll(`[data-love="${w.id}"]`).forEach(el => { el.textContent = w.love ? '♥' : ''; pop(el); });
  const h = content.querySelector('.heart');
  if (h && isDetail()){ h.classList.toggle('on', !!w.love); h.querySelector('span').textContent = w.love ? '♥' : '♡'; pop(h.querySelector('span')); }
  if (route.view === 'tiers' && S.tiers.love) vt('update', render);
  showInfo();
}
function pop(el){ if (RM || !el) return; el.classList.remove('pop-anim'); void el.offsetWidth; el.classList.add('pop-anim'); }
function setProv(w, v){
  if (!w || w.id == null) return;
  w.prov = v; ev(w, v ? 'Marked provisional' : 'Rating made final');
  document.querySelectorAll(`[data-cw="${w.id}"]`).forEach(el => el.classList.toggle('prov', !!v));
  if (isDetail()) repaintPanel(w); else if (content.classList.contains('list')) render();
  showInfo();
}
function setRating(w, r){
  if (r !== null) r = Math.max(2, Math.min(10, r));
  const old = w.r || 0;
  if (r === w.r) return;
  w.r = r;
  if (r && !old && UNFINISHED.includes(w.s)) w.prov = 1;  // spec: provisional by default while unfinished
  ev(w, r ? `Rated ${starStr(r)}${w.prov ? ' (provisional)' : ''}` : 'Rating cleared');
  const focused = document.activeElement?.classList.contains('stars');
  repaintPanel(w);
  document.querySelectorAll(`[data-cw="${w.id}"]`).forEach(el => el.classList.toggle('prov', !!w.prov));
  // stars that gained fill pop one after another
  const fill = (v, i) => Math.max(0, Math.min(2, (v || 0) - i * 2));
  let n = 0;
  if (!RM) content.querySelectorAll('.star').forEach((st, i) => {
    if (fill(r, i) > fill(old, i)) setTimeout(() => { st.classList.remove('pop'); void st.offsetWidth; st.classList.add('pop'); }, n++ * 45);
  });
  if (focused) content.querySelector('.stars').focus();
}
function previewStars(v){ content.querySelectorAll('.star').forEach((s, i) => s.style.setProperty('--f', Math.max(0, Math.min(2, (v || 0) - i * 2)) * 50 + '%')); }
function repaintPanel(w){
  const scroll = content.scrollTop;
  $('#panel').innerHTML = panelHTML(w);
  content.scrollTop = scroll;
}
function addFromCatalog(it, st = 'backlog'){
  if (libMatch(it)) return libMatch(it);
  const w = {id:W.length, t:it.t, o:'', by:it.by, y:it.y, k:it.k, s:st, g:it.g, syn:it.syn || '', c:it.c, cv:it.cv,
    r:null, love:0, prov:0, x:st === 'completed' ? 1 : 0, rr:0, owned:0, why:'', note:'', pr:null,
    added:TODAY_ISO, updated:TODAY_ISO, started:st !== 'backlog' ? TODAY_ISO : null, finished:st === 'completed' ? TODAY_ISO : null, hist:[]};
  if (['manga', 'manhwa', 'manhua'].includes(it.k) && st === 'in_progress') w.pr = {u:'CH', p:1};
  if ((it.k === 'anime' || it.k === 'show') && st === 'in_progress') w.pr = {u:'EP', se:1, p:1};
  w.hist.push({d:TODAY_ISO, t:`Added to Library as ${STATUS_NAME[st]}`});
  W.push(w);
  return w;
}
function addAndShow(slug, st){
  const it = CAT[slug];
  if (!it) return;
  if (route.view === 'cat'){
    const w = addFromCatalog(it, st);
    vt('update', () => { history.replaceState(null, '', `#/work/${w.id}`); route = {view:'work', id:w.id}; render(); });
    notice(`Added ${w.t} to ${STATUS_NAME[st]}`);
    if (st === 'completed') setTimeout(() => content.querySelector('.stars')?.focus(), 450);  // spec: c opens with rating focused
    return;
  }
  vt('update', () => {
    const w = addFromCatalog(it, st);
    render();
    if (route.view === 'browse') select(`w${w.id}`, false);
  });
  notice(`Added ${it.t} to ${STATUS_NAME[st]}`);
}

/* ───────── Quick Look (Space) ───────── */
function qlHTML(it){
  const w = it.id != null ? it : libMatch(it), x = w || it, key = keyOf(x);
  const rows = [['Status', w ? (w.pr ? `${STATUS_NAME[w.s]}, ${progLong(w.pr)}` : STATUS_NAME[w.s]) : 'Not in Library']];
  if (w) rows.push(['Rating', w.r ? `<span style="color:var(--accent)">${w.prov ? '~' : ''}${starStr(w.r)}</span> &nbsp;<span class="tlabel">${TIER[w.r]}</span>` : 'Unrated']);
  rows.push(['Genres', (x.g || []).join(', ') || '—']);
  if (w && w.finished) rows.push(['Finished', fmtDate(w.finished)]);
  return `<div class="qlp" style="--c:${x.c}">${coverBox(x, seedOf(x), x.k === 'album' ? 260 : 220, {vt:`cv-${key}`, dw:false})}
    <div style="min-width:0"><div class="eyebrow">${KIND_NAME[x.k]} · ${x.y}</div><h2 class="dtitle">${esc(x.t)}${w && w.love ? ' <span class="love" style="font-size:18px">♥</span>' : ''}</h2>
      <div class="dby">${esc(x.by)}${x.o && x.o !== x.t ? `<span class="alt">${esc(x.o)}</span>` : ''}</div>
      <div class="meta3">${rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>
      ${x.syn ? `<p class="syn">${esc(x.syn)}</p>` : ''}
      <div class="foot">Space or Esc to close · ↩ to open · ← → to flip through</div></div></div>`;
}
function openQL(){
  const key = selKey();
  if (!key || isDetail()) return;
  const src = content.querySelector(`[data-key="${key}"] .cover`);
  vt('ql', () => {
    if (src) src.style.viewTransitionName = 'none';
    $('#ql').innerHTML = qlHTML(itemByKey(key));
    $('#ql').classList.add('open');
    S.ql = {key, src};
  });
}
function refreshQL(){
  const key = selKey();
  if (!S.ql || S.ql.key === key) return;
  if (S.ql.src) S.ql.src.style.viewTransitionName = '';
  const src = content.querySelector(`[data-key="${key}"] .cover`);
  if (src) src.style.viewTransitionName = 'none';
  $('#ql').innerHTML = qlHTML(itemByKey(key));
  S.ql = {key, src};
}
function closeQL(instant){
  if (!S.ql) return;
  const {src} = S.ql;
  const done = () => { $('#ql').classList.remove('open'); $('#ql').innerHTML = ''; if (src) src.style.viewTransitionName = ''; S.ql = null; };
  instant ? done() : vt('ql', done);
}
$('#ql').addEventListener('click', e => { if (e.target.id === 'ql') closeQL(); });

/* ───────── command palette (⌘K): the add flow ───────── */
const PREFIX = {m:'movie', s:'show', a:'anime', mg:'manga', mh:'manhwa', mu:'manhua', ln:'light_novel', wn:'web_novel', b:'book', co:'comic', g:'game', al:'album'};
const pal = $('#pal');
let palTimer = 0;
function palParse(){
  let q = S.pal.q.trimStart(), kinds = S.pal.scope ? GROUPS.find(g => g.id === S.pal.scope).kinds : null, label = S.pal.scope ? GROUPS.find(g => g.id === S.pal.scope).name : 'All';
  const m = q.match(/^([a-z]{1,2}):\s*/i);
  if (m && PREFIX[m[1].toLowerCase()]){ const k = PREFIX[m[1].toLowerCase()]; kinds = [k]; label = KIND_NAME[k]; q = q.slice(m[0].length); }
  return {kinds, label, text: q.trim().toLowerCase()};
}
function palCompute(){
  const {kinds, text} = palParse();
  const ok = it => (!kinds || kinds.includes(it.k)) && (!text || `${it.t} ${it.o || ''} ${it.by}`.toLowerCase().includes(text));
  const rows = [];
  if (!text){
    W.filter(w => w.s === 'in_progress' && ok(w)).sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 6).forEach(w => rows.push({g:'Continue', it:w, w}));
  } else {
    W.filter(ok).slice(0, 5).forEach(w => rows.push({g:'In Your Library', it:w, w}));
    if (!S.pal.searching) Object.values(CAT).filter(ok).slice(0, 7).forEach(it => rows.push({g:'Add', it, w:libMatch(it)}));
    rows.push({g: S.pal.searching ? 'Add' : 'Add', manual:true});
  }
  S.pal.rows = rows;
  S.pal.sel = Math.min(S.pal.sel, Math.max(0, rows.length - 1));
}
function palRow(r, i){
  const on = i === S.pal.sel, res = S.pal.mode === 'results';
  if (r.manual) return `<div class="prow manual${on ? ' on' : ''}" data-i="${i}"><span class="pplus">+</span><span>Add manually: <b>“${esc(palParse().text || S.pal.q)}”</b></span>${on ? '<span class="pkeys">↩</span>' : ''}</div>`;
  const x = r.w || r.it, tick = r.g === 'Add' && r.w;
  const right = r.w ? `${tick ? '<span class="ptick">✓</span>' : ''}<span class="pst">${STATUS_NAME[r.w.s]}${r.w.pr ? ' · ' + chipText(r.w.pr) : ''}</span>` : '';
  const keys = on ? `<span class="pkeys">${res ? '↩ Open <i>b</i> Backlog <i>s</i> Start <i>c</i> Done' : '↩ Open · ↓ for actions'}</span>` : '';
  return `<div class="prow${on ? ' on' : ''}" data-i="${i}">${coverBox(x, seedOf(x), x.k === 'album' ? 30 : 24, {dw:false})}
    <div class="pmain"><div><b>${esc(x.t)}</b> <span class="py">${x.y}</span> <span class="kb">${KIND_NAME[x.k]}</span></div><div class="pby">${esc(x.by)}</div></div>
    ${on ? keys : right}</div>`;
}
function palRender(){
  palCompute();
  const {label} = palParse();
  let html = '', last = '';
  S.pal.rows.forEach((r, i) => { if (r.g !== last){ html += `<div class="pgh">${r.g}${r.g === 'Add' && S.pal.searching ? ' <span class="spin">Searching sources…</span>' : ''}</div>`; last = r.g; } html += palRow(r, i); });
  if (!S.pal.rows.length) html = `<div class="pempty">Nothing matches. Try another word, or press Tab to change the scope.</div>`;
  pal.querySelector('.pres').innerHTML = html;
  pal.querySelector('.pscope').textContent = label;
  pal.querySelector('.pbox').classList.toggle('results', S.pal.mode === 'results');
  pal.querySelector('.pfoot').innerHTML = S.pal.msg ? `<span class="pmsg">${S.pal.msg}</span>` :
    (S.pal.mode === 'results' ? '<span><i>b</i> Backlog</span><span><i>s</i> Start</span><span><i>c</i> Completed</span><span><i>⌘↩</i> Add &amp; open</span><span>Type to search again</span>'
      : '<span><i>Tab</i> Scope</span><span><i>m:</i> <i>a:</i> <i>mg:</i> <i>b:</i> <i>g:</i> <i>al:</i> Prefixes</span><span><i>↓</i> Act on results</span>');
  pal.querySelector('.prow.on')?.scrollIntoView({block:'nearest'});
}
function palOpen(){
  if (S.pal.open) return;
  closeQL(true); closeMenu();
  Object.assign(S.pal, {open:true, q:'', sel:0, mode:'input', searching:false, msg:''});
  pal.innerHTML = `<div class="pbox"><div class="pin"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.8"/><path d="m10.6 10.6 3.4 3.4" stroke-linecap="round"/></svg>
      <input id="palq" placeholder="Search your library or add something" autocomplete="off" spellcheck="false"><span class="pscope"></span></div>
    <div class="pres"></div><div class="pfoot"></div></div>`;
  pal.classList.add('open');
  const inp = $('#palq');
  inp.addEventListener('input', () => { S.pal.q = inp.value; S.pal.sel = 0; S.pal.msg = ''; palSearch(); });
  inp.focus();
  palRender();
}
function palSearch(){  // library results are instant; sources answer after 250 ms (spec)
  clearTimeout(palTimer);
  S.pal.searching = !!palParse().text;
  palRender();
  if (S.pal.searching) palTimer = setTimeout(() => { S.pal.searching = false; if (S.pal.open) palRender(); }, 250);
}
function palClose(){ S.pal.open = false; clearTimeout(palTimer); pal.classList.remove('open'); pal.innerHTML = ''; }
function palAct(r, key, cmd){
  if (!r) return;
  if (r.manual){ palClose(); notice('Manual entry opens an empty work page in the real app'); return; }
  const st = {b:'backlog', s:'in_progress', c:'completed'}[key];
  if (!st){  // open
    if (cmd && !r.w){ const w = addFromCatalog(r.it, 'backlog'); palClose(); go(`#/work/${w.id}`); return; }
    palClose(); openItem(r.w || r.it); return;
  }
  let w = r.w;
  if (w) setStatus(w, st);
  else { w = addFromCatalog(r.it, st); if (route.view === 'library' || route.view === 'home' || route.view === 'browse') vt('update', render); }
  if (st === 'completed'){ palClose(); go(`#/work/${w.id}`); setTimeout(() => content.querySelector('.stars')?.focus(), 500); return; }
  S.pal.msg = `${r.w ? 'Moved' : 'Added'} <b>${esc(w.t)}</b> to ${STATUS_NAME[st]}`;
  palRender();
}
pal.addEventListener('mousedown', e => { if (e.target === pal) palClose(); });
pal.addEventListener('mousemove', e => { const r = e.target.closest('.prow'); if (r && +r.dataset.i !== S.pal.sel){ S.pal.sel = +r.dataset.i; palRender(); } });
pal.addEventListener('click', e => { const r = e.target.closest('.prow'); if (r) palAct(S.pal.rows[+r.dataset.i]); });
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); e.stopImmediatePropagation(); S.pal.open ? palClose() : palOpen(); return; }
  if (!S.pal.open) return;
  e.stopImmediatePropagation();
  const P = S.pal, inp = $('#palq'), k = e.key, n = P.rows.length;
  if (k === 'Escape'){ e.preventDefault(); palClose(); return; }
  if (k === 'Tab'){ e.preventDefault(); const ids = [null, ...GROUPS.map(g => g.id)]; P.scope = ids[(ids.indexOf(P.scope) + (e.shiftKey ? ids.length - 1 : 1)) % ids.length]; P.sel = 0; palSearch(); return; }
  if (k === 'ArrowDown'){ e.preventDefault(); if (P.mode === 'input'){ P.mode = 'results'; inp.blur(); } else P.sel = Math.min(n - 1, P.sel + 1); P.msg = ''; palRender(); return; }
  if (k === 'ArrowUp'){ e.preventDefault(); if (P.mode === 'results'){ if (P.sel === 0){ P.mode = 'input'; inp.focus(); } else P.sel--; } P.msg = ''; palRender(); return; }
  if (k === 'Enter'){ e.preventDefault(); palAct(P.rows[P.sel], null, e.metaKey || e.ctrlKey); return; }
  if (P.mode === 'results'){
    if ('bsc'.includes(k) && k.length === 1 && !e.metaKey && !e.ctrlKey){ e.preventDefault(); palAct(P.rows[P.sel], k); return; }
    // any other printable key goes back to the input and types (spec)
    if ((k.length === 1 || k === 'Backspace') && !e.metaKey && !e.ctrlKey){
      e.preventDefault(); P.mode = 'input'; inp.focus();
      inp.value = k === 'Backspace' ? inp.value.slice(0, -1) : inp.value + k;
      P.q = inp.value; P.sel = 0; P.msg = ''; palSearch();
    }
  }
}, true);
$('#addBtn').onclick = palOpen;

/* ───────── menus ───────── */
function openMenu(anchor, items, pick){
  const m = $('#menu');
  m.innerHTML = items.map(i => i === '-' ? '<hr>' : `<button class="${i.on ? 'on' : ''}${i.danger ? ' danger' : ''}" data-v="${i.v}">${esc(i.label)}${i.hint != null ? `<span>${i.hint}</span>` : ''}</button>`).join('');
  m.classList.add('open');
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth;
  m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw > r.left ? r.left : r.right - mw)) + 'px';
  m.style.top = (r.bottom + 4) + 'px';
  S.menu = {pick};
}
function closeMenu(){ $('#menu').classList.remove('open'); S.menu = null; }
$('#menu').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b || !S.menu) return; const pick = S.menu.pick; closeMenu(); pick(b.dataset.v); });
addEventListener('mousedown', e => { if (S.menu && !e.target.closest('#menu') && !e.target.closest('[data-menu],[data-act=moremenu]')) closeMenu(); });
function menuFor(id, anchor){
  const media = (cur, set) => openMenu(anchor, [{label:'All Media', v:'', on:!cur, hint:W.length}, '-',
    ...GROUPS.map(g => ({label:g.name, v:g.id, on:cur === g.id, hint:W.filter(w => g.kinds.includes(w.k)).length}))], v => set(v || null));
  const rerender = () => vt('update', render);
  switch (id){
    case 'libsort': return openMenu(anchor, Object.entries(SORTS).map(([v, label]) => ({label, v, on:S.lib.sort === v})), v => { S.lib.sort = v; rerender(); });
    case 'libmedia': return media(S.lib.group, v => { S.lib.group = v; rerender(); });
    case 'tiermedia': return media(S.tiers.group, v => { S.tiers.group = v; rerender(); });
    case 'bsort': return openMenu(anchor, Object.entries(BSORTS).map(([v, label]) => ({label, v, on:S.browse.sort === v})), v => { S.browse.sort = v; S.browse.pages = 1; rerender(); });
    case 'bgenre': return openMenu(anchor, [{label:'All Genres', v:'', on:!S.browse.genre}, '-', ...[...new Set(CATALOG[S.browse.group].flatMap(it => it.g))].sort().map(g => ({label:g, v:g, on:S.browse.genre === g}))], v => { S.browse.genre = v || null; S.browse.pages = 1; rerender(); });
    case 'bdecade': return openMenu(anchor, [{label:'Any Year', v:'', on:!S.browse.decade}, '-', ...Object.entries(DECADES).map(([v, label]) => ({label, v, on:S.browse.decade === v}))], v => { S.browse.decade = v || null; S.browse.pages = 1; rerender(); });
    case 'status': { const w = W[route.id]; return openMenu(anchor, STATUS.map(([v, label]) => ({label, v, on:w.s === v, hint:{backlog:'b', in_progress:'s', completed:'c'}[v] || ''})), v => setStatus(w, v)); }
  }
}

/* ───────── input: clicks ───────── */
document.querySelectorAll('.side .item').forEach(i => i.addEventListener('click', () => go(`#/${i.dataset.view}`)));
$('#backBtn').addEventListener('click', back);
$('#fwdBtn').addEventListener('click', () => history.forward());
$('#search').addEventListener('input', e => {
  S.q = e.target.value;
  if (!['library', 'tiers', 'browse'].includes(route.view)){ go('#/library'); return; }
  render();
});
document.addEventListener('click', e => {
  const m = e.target.closest('[data-menu]');
  if (m){ e.stopPropagation(); S.menu ? closeMenu() : menuFor(m.dataset.menu, m); return; }
  const g = e.target.closest('[data-go]');
  if (g){ const [h, arg] = g.dataset.go.split('?');
    if (h === '#/library' && arg) S.lib.tab = arg;
    if (h === '#/tiers') S.tiers.love = arg === 'love';
    go(h); return; }
  const a = e.target.closest('[data-act]');
  if (a){ act(a, e); return; }
  const card = e.target.closest('#content [data-key]');
  if (card){
    const key = card.dataset.key;
    if (card.classList.contains('nav') || card.classList.contains('opens') || e.detail >= 2) openItem(itemByKey(key));
    else select(key, false);
  }
});
function act(a, e){
  const w = isDetail() && route.view === 'work' ? W[route.id] : null;
  switch (a.dataset.act){
    case 'bump': e.stopPropagation(); bump(W[+a.dataset.w], +(a.dataset.d || 1));
      if (!RM) { a.classList.remove('bump-anim'); void a.offsetWidth; a.classList.add('bump-anim'); } break;
    case 'mode': S.lib.mode = a.dataset.v; content.scrollTop = 0; vt('update', render); break;
    case 'tab': S.lib.tab = a.dataset.v; content.scrollTop = 0; vt('update', render); break;
    case 'lsort': { const k = a.dataset.v, s = S.lib.list; S.lib.list = s.key === k ? {key:k, dir:-s.dir} : {key:k, dir:['title', 'kind', 'status'].includes(k) ? 1 : -1}; vt('update', render); break; }
    case 'tlove': S.tiers.love = !S.tiers.love; vt('update', render); break;
    case 'bgroup': S.browse.group = a.dataset.v; S.browse.genre = null; S.browse.pages = 1; content.scrollTop = 0; vt('update', render); break;
    case 'more': S.browse.pages++; vt('update', render); break;
    case 'add': e.stopPropagation(); addAndShow(a.dataset.slug, a.dataset.st || 'backlog'); break;
    case 'love': toggleLove(w); break;
    case 'prov': setProv(w, w.prov ? 0 : 1); break;
    case 'owned': w.owned = w.owned ? 0 : 1; ev(w, w.owned ? 'Marked owned' : 'Marked not owned'); repaintPanel(w); break;
    case 'reread': vt('update', () => { w.s = 'in_progress'; w.rr = 1; if (w.pr) w.pr.p = 0; w.started = TODAY_ISO; ev(w, 'Started reread'); render(); }); notice(`Reread started — your rating stays`); break;
    case 'histall': $('#hist').classList.toggle('all'); a.textContent = $('#hist').classList.contains('all') ? 'Show Less' : 'Show All'; break;
    case 'moremenu': openMenu(a, [{label:'Edit Work…', v:'edit'}, {label:'Rematch…', v:'rematch'}, {label:'Refresh Metadata', v:'refresh'}, '-', {label:'Delete Entry…', v:'delete', danger:true}],
      v => notice({edit:'Editing isn’t part of this mock', rematch:'Rematch isn’t part of this mock', refresh:'Refreshed from the source', delete:'Delete asks first in the real app'}[v])); break;
    case 'theme': setTheme(a.dataset.v); render(); break;
    case 'year': S.stats.year = +a.dataset.v; vt('update', render); break;
    case 'src': notice('Opens the source page in your browser'); break;
    case 'noop': notice('Opens Finder in the real app'); break;
  }
}
// star rating: hover previews, click sets (left half of star 1 = ★)
content.addEventListener('mousemove', e => { const h = e.target.closest('.star i'); if (h) previewStars(+h.dataset.v); });
content.addEventListener('mouseout', e => { if (e.target.closest('.stars') && !e.relatedTarget?.closest?.('.stars') && route.view === 'work') previewStars(W[route.id].r); });
content.addEventListener('click', e => { const h = e.target.closest('.star i'); if (h && route.view === 'work'){ e.stopPropagation(); setRating(W[route.id], +h.dataset.v); } }, true);
content.addEventListener('input', e => {
  if (route.view !== 'work') return;
  const w = W[route.id];
  if (e.target.id === 'note') w.note = e.target.value;
  if (e.target.id === 'why'){ w.why = e.target.value; document.querySelectorAll(`[data-cw="${w.id}"] .pill.why`).forEach(p => p.remove()); }
});

/* ───────── input: keys ───────── */
function setTheme(t){ root.dataset.theme = t; localStorage.setItem('compendium-mock-theme', t); }
setTheme(location.search.includes('light') ? 'light' : localStorage.getItem('compendium-mock-theme') || 'dark');
addEventListener('keydown', e => {
  const el = document.activeElement;
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  const mod = e.metaKey || e.ctrlKey, k = e.key;
  if (mod && /^[1-7]$/.test(k)){ e.preventDefault(); go(`#/${VIEWS[+k - 1]}`); return; }
  if (mod && k === '['){ e.preventDefault(); back(); return; }
  if (mod && k === ']'){ e.preventDefault(); history.forward(); return; }
  if (mod && e.shiftKey && k.toLowerCase() === 'l'){ e.preventDefault(); setTheme(root.dataset.theme === 'light' ? 'dark' : 'light'); if (route.view === 'settings') render(); return; }
  // Esc: leave a field, then close an overlay, then go back (spec)
  if (k === 'Escape'){
    if (typing || el?.classList.contains('stars')){ el.blur(); return; }
    if (S.menu){ closeMenu(); return; }
    if (S.ql){ closeQL(); return; }
    if (isDetail()) back();
    return;
  }
  if (typing){ if (k === 'Enter' && el.id === 'search') el.blur(); return; }
  if (mod || e.altKey) return;
  const it = selItem(), w = it && (it.id != null ? it : null);
  if (el?.classList.contains('stars') && route.view === 'work'){
    const cur = W[route.id].r || 0;
    if (k === 'ArrowRight'){ e.preventDefault(); setRating(W[route.id], cur ? cur + 1 : 2); return; }
    if (k === 'ArrowLeft'){ e.preventDefault(); setRating(W[route.id], cur <= 2 ? null : cur - 1); return; }
    if (k === '0'){ setRating(W[route.id], null); return; }
    if (k === 'Enter'){ el.blur(); notice('Rating saved'); return; }
  }
  if (k === '/'){ e.preventDefault(); $('#search').focus(); return; }
  if (k === ' '){ e.preventDefault(); S.ql ? closeQL() : openQL(); return; }
  const dir = {ArrowLeft:'left', ArrowRight:'right', ArrowUp:'up', ArrowDown:'down', h:'left', l:'right', k:'up', j:'down'}[k];
  if (dir && !isDetail()){ e.preventDefault(); const n = neighbour(dir); if (n) select(n); return; }
  if (k === 'Enter' && it){ if (S.ql) closeQL(true); openItem(it); return; }
  if (e.code === 'Equal' || k === '=' || k === '+'){ e.preventDefault(); bump(w, 1); return; }
  if (k === '.'){ bump(w, .5); return; }
  if (k === '-'){ bump(w, -1); return; }
  if (k === 'L' || (k === 'l' && isDetail())){ toggleLove(w); return; }
  if (k === 'p' && w){ setProv(w, w.prov ? 0 : 1); return; }
  if ('bsc'.includes(k) && k.length === 1 && it){
    const st = {b:'backlog', s:'in_progress', c:'completed'}[k];
    if (w) setStatus(w, st); else addAndShow(it.slug, st);
    return;
  }
  if (k === 'r' && route.view === 'work'){ e.preventDefault(); content.querySelector('.stars')?.focus(); return; }
  if (k === 'e' && route.view === 'work'){ e.preventDefault(); $('#note')?.focus(); return; }
});

/* ───────── go ───────── */
if (!location.hash) history.replaceState(null, '', '#/home');
route = parse();
render();
