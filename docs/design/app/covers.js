// Placeholder cover art for the design mock. Real covers come from local files (spec: covers/full, covers/thumb).
export const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
export const hexA = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`; };
export const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; };

export function coverHTML(w, wi){
  const v = w.cv, R = mulberry32(wi * 977 + 13);
  const T = esc(w.ct || w.t);
  const words = (w.ct || w.t).toUpperCase().split(/\s+/).map(esc);
  // shrink heavy titles until the longest word fits the 130px cover width
  const fit = (fs, k = .6) => Math.min(fs, Math.floor(130 / (Math.max(...(w.ct || w.t).split(/\s+/).map(x => x.length)) * k)));
  let h = `<div class="cv" style="background:linear-gradient(${v.ang || 180}deg,${v.a},${v.b})">`;
  switch (v.tpl){
    case 'tower': {
      for (let n = 0; n < 4; n++){ const x = R()*150|0; h += `<i style="left:${x}px;top:0;width:1px;height:${70+R()*130|0}px;background:rgba(18,19,18,.32)"></i>`; }
      for (let n = 0; n < 7; n++){
        const x = R()*126|0, wd = 8 + (R()*30|0), top = 62 + (R()*118|0);
        h += `<i style="left:${x}px;top:${top}px;width:${wd}px;bottom:20px;background:rgba(18,19,18,${(.1+n*.06).toFixed(2)})"></i>`;
      }
      for (let n = 0; n < 3; n++){ h += `<i style="left:0;right:0;top:${96+(R()*90|0)}px;height:2px;background:rgba(18,19,18,.24)"></i>`; }
      h += `<i style="left:0;right:0;bottom:0;height:20px;background:rgba(15,16,15,.5)"></i>`;
      h += `<i style="left:${66+(R()*18|0)}px;bottom:20px;width:2px;height:7px;background:#0d0d0c"></i>`;
      h += `<b class="ct heavy" style="color:${v.ink};font-size:${fit(v.fs||38)}px">${T}</b>`;
      break; }
    case 'sun': {
      h += `<i style="left:40px;top:62px;width:70px;height:70px;border-radius:50%;background:${v.sun};box-shadow:0 0 34px 8px ${v.glow}"></i>`;
      h += `<i style="left:-30px;right:-30px;bottom:-62px;height:132px;border-radius:50%;background:rgba(0,0,0,.55)"></i>`;
      h += `<b class="ct heavy" style="color:${v.ink};font-size:${fit(v.fs||32)}px">${T}</b>`;
      break; }
    case 'field': {
      const hz = v.hz || 64;
      if (v.moon) h += `<i style="right:${v.mx||28}px;top:${v.my||48}px;width:${v.md||18}px;height:${v.md||18}px;border-radius:50%;background:${v.moon};opacity:.85"></i>`;
      const p = () => (R()*16|0) + '%';
      h += `<i style="left:0;right:0;bottom:0;height:${100-hz+6}%;background:${v.g};clip-path:polygon(0 ${p()},18% ${p()},40% ${p()},63% ${p()},82% ${p()},100% ${p()},100% 100%,0 100%)"></i>`;
      h += `<i style="left:0;right:0;bottom:0;height:${100-hz-8}%;background:${v.g}"></i>`;
      h += `<i style="left:${58+(R()*34|0)}px;top:calc(${hz}% - 3px);width:2px;height:7px;background:${v.fig||'rgba(0,0,0,.75)'}"></i>`;
      h += `<b class="ct ${v.serif ? 'serif' : 'spaced'}" style="color:${v.ink}">${T}</b>`;
      break; }
    case 'type': {
      const L = Math.max(...(w.ct || w.t).split(/\s+/).map(x => x.length));
      const fs = Math.min(60, Math.floor(130 / (L * .6)));
      h += `<i style="left:0;right:0;top:15%;height:5px;background:${v.acc || v.ink}"></i>`;
      h += `<i style="left:10px;top:calc(15% + 13px);font:600 7px/1 var(--font);letter-spacing:.22em;color:${v.acc || v.ink}">${esc(w.by.toUpperCase())}</i>`;
      h += `<b class="ct heavy" style="top:auto;bottom:${w.pr ? 32 : 10}px;color:${v.ink};font-size:${fs}px">${words.join('<br>')}</b>`;
      break; }
    case 'ink': {
      for (let n = 0; n < 5; n++){
        const x = -30 + R()*70|0, y = 60 + R()*130|0, wd = 40 + R()*60|0, ht = 8 + R()*36|0, rot = -35 + R()*70|0;
        h += `<i style="left:${x}px;top:${y}px;width:${wd}px;height:${ht}px;border-radius:50% 40% 60% 30%;background:${v.ink};opacity:${(.55+R()*.4).toFixed(2)};filter:blur(${(R()*1.6).toFixed(1)}px);transform:rotate(${rot}deg)"></i>`;
      }
      for (let n = 0; n < 14; n++){ const s = (1 + R()*3.5).toFixed(1); h += `<i style="left:${R()*110|0}px;top:${R()*225|0}px;width:${s}px;height:${s}px;border-radius:50%;background:${v.ink};opacity:.8"></i>`; }
      h += `<b class="ct jpv" style="color:${v.ink}">${esc(w.o || w.t)}</b>`;
      h += `<b class="ct mini" style="color:${v.ink}">${T}</b>`;
      break; }
    case 'noise': {
      const cs = [v.a, v.b, v.acc, v.ink, v.acc];
      for (let n = 0; n < 7; n++){
        const c = cs[n % cs.length], x = -40 + R()*150|0, y = -30 + R()*200|0, s = 60 + R()*110|0;
        h += `<i style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;border-radius:50%;background:radial-gradient(closest-side,${hexA(c,.85)},${hexA(c,0)})"></i>`;
      }
      h += `<b class="ct heavy" style="top:auto;bottom:10px;color:${v.ink};font-size:${fit(v.fs||24)}px">${words.join('<br>')}</b>`;
      break; }
    case 'tech': {
      h += `<i style="inset:0;background:repeating-linear-gradient(90deg,${hexA(v.ink,.07)} 0 1px,transparent 1px 12px),repeating-linear-gradient(0deg,${hexA(v.ink,.07)} 0 1px,transparent 1px 12px)"></i>`;
      const cx = 22 + R()*36|0, cy = 44 + R()*44|0;
      h += `<i style="left:${cx}px;top:${cy}px;width:86px;height:86px;border-radius:50%;border:1px solid ${hexA(v.ink,.45)}"></i>`;
      h += `<i style="left:${cx+43}px;top:${cy-16}px;width:1px;height:118px;background:${hexA(v.ink,.3)}"></i>`;
      h += `<i style="left:${cx-16}px;top:${cy+43}px;width:118px;height:1px;background:${hexA(v.ink,.3)}"></i>`;
      h += `<i style="left:${cx+39}px;top:${cy+39}px;width:9px;height:9px;background:${v.ink}"></i>`;
      if (w.o) h += `<b class="ct jpv sm" style="color:${hexA(v.ink,.85)}">${esc(w.o)}</b>`;
      h += `<b class="ct tech" style="color:${v.ink}">${T}</b>`;
      break; }
    case 'album': {
      if (v.m === 'peaks') h += `<i style="left:0;right:0;bottom:0;height:62%;background:${v.ink};opacity:.88;clip-path:polygon(0 100%,0 58%,12% 30%,22% 52%,37% 6%,50% 48%,63% 20%,77% 56%,90% 34%,100% 50%,100% 100%)"></i>`;
      if (v.m === 'ring')  h += `<i style="left:30px;top:22px;width:90px;height:90px;border-radius:50%;border:2px solid ${v.ink};opacity:.8"></i>`;
      if (v.m === 'dot')   h += `<i style="left:52px;top:44px;width:46px;height:46px;border-radius:50%;background:${v.ink};box-shadow:0 0 30px ${hexA(v.ink,.35)}"></i>`;
      if (v.m === 'block') h += `<i style="left:86px;top:50px;width:44px;height:44px;background:${v.ink}"></i>`;
      h += `<b class="ct alb" style="color:${v.t || v.ink}">${T}<br><span>${esc(w.by)}</span></b>`;
      break; }
  }
  return h + '</div>';
}

// recipes for catalogue items that have no hand-made placeholder
const PAL = [
  {a:'#2b3a4a',b:'#0e141b',ink:'#e8dcc4',acc:'#d0703c',g:'rgba(10,14,18,.6)',sun:'#d0703c',glow:'rgba(208,112,60,.4)'},
  {a:'#d9d4c7',b:'#8d877a',ink:'#1a1a18',acc:'#b8362a',g:'rgba(40,36,30,.55)',sun:'#1a1a18',glow:'rgba(0,0,0,0)'},
  {a:'#7a2a22',b:'#250b08',ink:'#f1e2cc',acc:'#f0b44a',g:'rgba(10,3,2,.6)',sun:'#f0b44a',glow:'rgba(240,180,74,.4)'},
  {a:'#1f4a44',b:'#08161a',ink:'#d8efe6',acc:'#e9c46a',g:'rgba(4,12,12,.6)',sun:'#e9c46a',glow:'rgba(233,196,106,.35)'},
  {a:'#e9c46a',b:'#c08a2e',ink:'#1d1408',acc:'#9a2f1f',g:'rgba(70,40,10,.5)',sun:'#9a2f1f',glow:'rgba(0,0,0,0)'},
  {a:'#3c2f57',b:'#120d1f',ink:'#efe4ff',acc:'#ff8fa3',g:'rgba(10,6,18,.6)',sun:'#ff8fa3',glow:'rgba(255,143,163,.35)'},
  {a:'#cfd8dc',b:'#6d7f88',ink:'#1b262c',acc:'#c0392b',g:'rgba(20,30,36,.5)',sun:'#c0392b',glow:'rgba(0,0,0,0)'},
  {a:'#556b2f',b:'#1c2410',ink:'#f0ead2',acc:'#e07a2f',g:'rgba(10,14,6,.6)',sun:'#f0ead2',glow:'rgba(240,234,210,.3)'},
  {a:'#f2efe8',b:'#d9d2c3',ink:'#121212',acc:'#d1352b',g:'rgba(18,18,18,.5)',sun:'#d1352b',glow:'rgba(0,0,0,0)'},
  {a:'#0f2847',b:'#030a16',ink:'#9fd0ff',acc:'#ffd166',g:'rgba(60,110,180,.45)',sun:'#ffd166',glow:'rgba(255,209,102,.35)'},
  {a:'#e07a5f',b:'#7a2e1e',ink:'#fff1e0',acc:'#2a1a12',g:'rgba(60,20,10,.55)',sun:'#2a1a12',glow:'rgba(0,0,0,0)'},
  {a:'#22223b',b:'#0b0b16',ink:'#c9ada7',acc:'#9a8c98',g:'rgba(5,5,12,.6)',sun:'#c9ada7',glow:'rgba(201,173,167,.3)'},
];
const mix = (x, y) => '#' + [1, 3, 5].map(i => Math.round((parseInt(x.slice(i, i + 2), 16) + parseInt(y.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('');
export function autoCv(it){
  const h = hash(it.t + it.k), p = PAL[h % PAL.length];
  if (it.k === 'album') return {cv:{tpl:'album', m:['peaks','ring','dot','block'][(h >>> 4) & 3], ...p, t:p.ink}, c: mix(p.a, p.b)};
  const tpls = it.k === 'book' ? ['field','sun','type','noise'] : it.k === 'movie' || it.k === 'show' ? ['field','sun','tech','noise'] : ['tower','sun','type','tech','noise','field'];
  const tpl = tpls[(h >>> 3) % tpls.length];
  return {cv:{tpl, ...p, serif: it.k === 'book' && h & 1, hz: 60 + (h >>> 7) % 16}, c: mix(p.a, p.b)};
}

// one cover at any size: the art is drawn at 150px and scaled, so every size matches
export function coverBox(w, seed, size, {vt = '', pills = false, badge = '', extra = '', dw = true} = {}){
  const sq = w.k === 'album', h = sq ? size : size * 1.5, r = Math.max(3, Math.round(size * .04));
  let p = '';
  if (pills){
    let b = '';
    if (w.rr) b += '<span class="pill">Reread</span>';
    if (w.x > 1) b += `<span class="pill">×${w.x}</span>`;
    if (w.r === 10 && !w.why) b += '<span class="pill why">Why?</span>';
    if (b) p += `<div class="badges">${b}</div>`;
    if (w.pr) p += `<span class="pill prog" data-w="${w.id}">${pillText(w)}</span>`;
  }
  return `<div class="cover${sq ? ' sq' : ''}${w.prov ? ' prov' : ''}${extra}"${dw && w.id != null ? ` data-cw="${w.id}"` : ''} style="width:${size}px;height:${h}px;--r:${r}px${vt ? `;view-transition-name:${vt}` : ''}">` +
    `<div class="clip"><div class="cvs${sq ? ' sq' : ''}" style="transform:scale(${size / 150})">${coverHTML(w, seed)}</div></div>${p}${badge}</div>`;
}
export const chipText = pr => pr.u === 'EP' ? `S${pr.se} E${pr.p}` : pr.u === 'VOL' ? `Vol. ${pr.p}` : `Ch. ${pr.p}`;
export const pillText = w => (w.pr.tot && w.pr.p >= w.pr.tot ? '✓ ' : '') + chipText(w.pr);
