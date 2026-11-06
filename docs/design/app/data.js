// Mock data for the design prototype. Shapes loosely follow docs/SPEC.md (works + entries + events).
// Synopses are short placeholder blurbs written for the mock, not source text.

export const TODAY = new Date('2026-11-06T12:00:00');
export const TODAY_ISO = '2026-11-06';

export const KIND_NAME = {manga:'Manga',manhwa:'Manhwa',manhua:'Manhua',anime:'Anime',light_novel:'Light Novel',web_novel:'Web Novel',book:'Book',comic:'Comic',show:'Show',movie:'Movie',game:'Game',album:'Album'};
export const GROUPS = [
  {id:'ma', name:'Manga & Anime',      kinds:['anime','manga','manhwa','manhua']},
  {id:'lw', name:'Light & Web Novels', kinds:['light_novel','web_novel']},
  {id:'bk', name:'Books',              kinds:['book','comic']},
  {id:'sh', name:'Shows',              kinds:['show']},
  {id:'mv', name:'Movies',             kinds:['movie']},
  {id:'gm', name:'Games',              kinds:['game']},
  {id:'mu', name:'Music',              kinds:['album']},
];
export const groupOf = k => GROUPS.find(g => g.kinds.includes(k));
// COMPENDIUM order (spec)
export const STATUS = [['in_progress','In Progress'],['caught_up','Caught Up'],['on_hold','On Hold'],['revisit','Revisit'],['hiatus','Hiatus'],['dropped','Dropped'],['backlog','Backlog'],['completed','Completed']];
export const STATUS_NAME = Object.fromEntries(STATUS);
export const UNFINISHED = ['backlog','in_progress','caught_up','on_hold','revisit','hiatus'];
export const TIER = {10:'changed something in me',9:'great work, not just a great time',8:'excellent at what it’s trying to be',7:'fun, not much to chew on',6:'fine',5:'passable',4:'only some redeemable moments, otherwise bad',3:'slop',2:'disgrace to media'};
export const SOURCE = {manga:'MangaUpdates',manhwa:'MangaUpdates',manhua:'MangaUpdates',web_novel:'MangaUpdates',light_novel:'MangaUpdates',anime:'Source page',book:'Hardcover',comic:'Hardcover',show:'TMDB',movie:'TMDB',game:'IGDB',album:'MusicBrainz'};

// ── your library ──
// t title · o original title · by creator · y year · k kind · s status · pr progress · r rating (2–10 half-stars)
// love ♥ · prov provisional · x times completed · rr rereading · why · c cover_color · cv placeholder recipe
const L = [
 {t:'BLAME!',by:'Tsutomu Nihei',y:1997,k:'manga',s:'in_progress',pr:{u:'CH',p:42,tot:65},r:10,love:1,x:1,rr:1,owned:1,
  why:'Made scale itself feel like a story.',g:['Sci-fi','Cyberpunk','Seinen'],
  syn:'A silent wanderer crosses an endless, self-building city, searching for anyone who still carries the gene that could stop it.',
  added:'2019-06-02',started:'2026-10-01',finished:'2019-08-02',updated:'2026-11-04',c:'#9a978f',cv:{tpl:'tower',a:'#dedbd2',b:'#8f8c84',ink:'#121211',fs:40}},
 {t:'Berserk',o:'ベルセルク',by:'Kentaro Miura',y:1989,k:'manga',s:'in_progress',pr:{u:'CH',p:249},r:10,prov:1,
  why:'Proof that a long build-up can pay off.',g:['Dark fantasy','Seinen'],
  syn:'A mercenary with an enormous sword fights his way through a world of demons after being betrayed by the man he followed.',
  added:'2025-06-20',started:'2025-06-20',updated:'2026-11-02',c:'#8a2318',cv:{tpl:'sun',a:'#86241a',b:'#2b0c08',sun:'#140605',glow:'rgba(225,70,35,.6)',ink:'#ecdcc6',fs:36}},
 {t:'Vinland Saga',o:'ヴィンランド・サガ',by:'Makoto Yukimura',y:2005,k:'manga',s:'in_progress',pr:{u:'VOL',p:8,tot:14},r:9,prov:1,love:1,owned:1,g:['Historical','Seinen'],
  syn:'A boy raised on revenge in Viking-age Europe slowly works out what it would mean to have no enemies.',
  added:'2026-08-14',started:'2026-08-14',updated:'2026-10-30',c:'#8fa3ae',cv:{tpl:'field',a:'#d6dee2',b:'#7d909b',g:'rgba(238,242,244,.85)',ink:'#24313a',fig:'#1b2329',hz:66}},
 {t:'The Beginning After the End',by:'TurtleMe',y:2017,k:'web_novel',s:'in_progress',pr:{u:'VOL',p:8.5},r:8,prov:1,g:['Fantasy','Reincarnation'],
  syn:'A king is reborn into a world of magic and has to grow up all over again.',
  added:'2025-12-01',started:'2025-12-01',updated:'2026-10-21',c:'#2b4a6e',cv:{tpl:'tech',a:'#22395a',b:'#0b1320',ink:'#e8c66a'}},
 {t:'Frieren: Beyond Journey’s End',o:'葬送のフリーレン',by:'Madhouse',y:2023,k:'anime',s:'in_progress',pr:{u:'EP',se:2,p:4},r:9,prov:1,love:1,g:['Fantasy','Drama'],
  syn:'After the hero’s party wins, the elf mage who will outlive them all retraces the journey to understand what it meant.',
  added:'2024-01-12',started:'2026-10-10',updated:'2026-11-05',c:'#8fb3a6',cv:{tpl:'field',a:'#e6eee8',b:'#93b7aa',g:'rgba(48,80,70,.55)',ink:'#2a4640',hz:70},ct:'Frieren'},
 {t:'Elden Ring',by:'FromSoftware',y:2022,k:'game',s:'in_progress',r:9,prov:1,owned:1,g:['Action RPG','Open world'],
  syn:'A Tarnished warrior crosses a shattered land to claim the throne of the Elden Ring.',
  added:'2026-09-02',started:'2026-09-02',updated:'2026-11-01',c:'#8a6a2c',cv:{tpl:'noise',a:'#3a2e14',b:'#0c0a06',acc:'#c9a24a',ink:'#ecd9a8',fs:30}},
 {t:'Iron Gold',by:'Pierce Brown',y:2018,k:'book',s:'in_progress',series:{id:'rr',n:4},owned:1,g:['Sci-fi','Space opera'],
  syn:'Ten years after the revolution, the victory Darrow fought for starts to come apart.',
  added:'2026-09-20',started:'2026-10-25',updated:'2026-11-03',c:'#b08a2a',cv:{tpl:'type',a:'#d0aa40',b:'#6a4c12',ink:'#140f05'}},
 {t:'Knights of Sidonia',o:'シドニアの騎士',by:'Tsutomu Nihei',y:2009,k:'manga',s:'in_progress',pr:{u:'VOL',p:3,tot:15},r:8,prov:1,g:['Sci-fi','Mecha','Seinen'],
  syn:'Humanity’s last seed ship drifts through space, and a boy raised in its depths becomes one of its pilots.',
  added:'2026-10-18',started:'2026-10-18',updated:'2026-10-28',c:'#3c4a4f',cv:{tpl:'tower',a:'#3a464d',b:'#0f1315',ink:'#e8e4da',fs:30},ct:'Sidonia'},
 {t:'Sakamoto Days',o:'サカモトデイズ',by:'Yuto Suzuki',y:2020,k:'manga',s:'caught_up',pr:{u:'CH',p:185},r:7,prov:1,g:['Action','Comedy','Shōnen'],
  syn:'A legendary hitman retires to run a corner store, but his past keeps walking through the door.',
  added:'2025-02-11',started:'2025-02-11',updated:'2026-10-27',c:'#e6c02e',cv:{tpl:'type',a:'#f2d54c',b:'#ddb01e',ink:'#161616',acc:'#d0361e'}},
 {t:'Severance',by:'Dan Erickson',y:2022,k:'show',s:'caught_up',pr:{u:'EP',se:2,p:10,tot:10},r:10,prov:1,love:1,
  why:'The best use of an office as horror.',g:['Thriller','Sci-fi'],
  syn:'Office workers have their memories surgically split between work and home.',
  added:'2025-01-17',started:'2025-01-17',updated:'2025-03-21',c:'#2a6260',cv:{tpl:'tech',a:'#1f4e4c',b:'#0a1a1a',ink:'#e6eee8'}},
 {t:'Vagabond',o:'バガボンド',by:'Takehiko Inoue',y:1998,k:'manga',s:'hiatus',pr:{u:'CH',p:328},r:10,love:1,owned:1,
  why:'Taught me what patience on the page looks like.',g:['Historical','Martial arts','Seinen'],
  syn:'A loose retelling of Miyamoto Musashi’s life, from brawling youth to a swordsman searching for meaning.',
  added:'2023-02-03',started:'2023-02-03',updated:'2024-05-10',c:'#cfc9bb',cv:{tpl:'ink',a:'#eeeae0',b:'#d2ccbe',ink:'#151514'}},
 {t:'Chainsaw Man Part 2',o:'チェンソーマン 第二部',by:'Tatsuki Fujimoto',y:2022,k:'manga',s:'revisit',pr:{u:'CH',p:1},r:8,prov:1,g:['Action','Horror','Shōnen'],
  syn:'The second part follows Denji’s world through a new lead, a high-schooler named Asa Mitaka.',
  added:'2024-03-01',started:'2024-03-01',updated:'2026-01-14',c:'#d0561f',cv:{tpl:'type',a:'#e8702e',b:'#a63810',ink:'#140a05'},ct:'Chainsaw Man'},
 {t:'Akira',o:'AKIRA',by:'Katsuhiro Otomo',y:1988,k:'anime',s:'completed',r:10,love:1,x:1,
  why:'Showed me animation could hit like this.',g:['Sci-fi','Cyberpunk'],
  syn:'In Neo-Tokyo, a biker gang member gains terrifying psychic power, and his best friend is the only one who can stop him.',
  added:'2023-07-01',started:'2023-07-08',finished:'2023-07-08',updated:'2023-07-08',c:'#c8261d',cv:{tpl:'type',a:'#f2eee5',b:'#e2dbcd',ink:'#c42a1f',acc:'#1a1a1a'}},
 {t:'Ghost in the Shell',o:'攻殻機動隊',by:'Mamoru Oshii',y:1995,k:'anime',s:'completed',r:9,x:1,g:['Sci-fi','Cyberpunk'],
  syn:'A cyborg agent hunts a hacker called the Puppet Master and starts to question what makes her herself.',
  added:'2023-07-01',started:'2023-07-15',finished:'2023-07-15',updated:'2023-07-15',c:'#2b5a5f',cv:{tpl:'tech',a:'#1d3d41',b:'#071315',ink:'#cfe7e2'}},
 {t:'Blade Runner 2049',by:'Denis Villeneuve',y:2017,k:'movie',s:'completed',r:9,x:1,owned:1,g:['Sci-fi','Neo-noir'],
  syn:'A replicant blade runner uncovers a secret that could erase the line between humans and machines.',
  added:'2024-02-01',started:'2024-02-11',finished:'2024-02-11',updated:'2024-02-11',c:'#d46a2a',cv:{tpl:'field',a:'#f0974a',b:'#b2461c',g:'rgba(80,26,8,.55)',ink:'#fff0dc',hz:72}},
 {t:'Arrival',by:'Denis Villeneuve',y:2016,k:'movie',s:'completed',r:9,love:1,x:1,g:['Sci-fi','Drama'],
  syn:'A linguist is brought in to talk to alien visitors, and learning their language changes how she experiences time.',
  added:'2024-02-01',started:'2024-02-03',finished:'2024-02-03',updated:'2024-02-03',c:'#8a8e8a',cv:{tpl:'field',a:'#d3d4cf',b:'#767b77',g:'rgba(34,38,36,.6)',ink:'#1d1f1e',moon:'#2a2d2b',md:30,mx:60,my:70,hz:74}},
 {t:'Stalker',o:'Сталкер',by:'Andrei Tarkovsky',y:1979,k:'movie',s:'completed',r:10,x:1,g:['Sci-fi','Drama'],
  syn:'A guide leads a writer and a scientist into the Zone, toward a room said to grant your deepest wish.',
  added:'2025-11-20',started:'2025-11-30',finished:'2025-11-30',updated:'2025-11-30',c:'#4e5a3f',cv:{tpl:'field',a:'#66734f',b:'#252c1e',g:'rgba(12,15,10,.65)',ink:'#dcd4b8',hz:62}},
 {t:'Disco Elysium',by:'ZA/UM',y:2019,k:'game',s:'completed',r:10,love:1,x:2,owned:1,
  why:'A game that argued with me and won.',g:['RPG','Detective'],
  syn:'An amnesiac detective tries to solve a murder while piecing together who he used to be.',
  added:'2024-11-02',started:'2026-03-01',finished:'2026-04-19',updated:'2026-04-19',c:'#6f7a5a',cv:{tpl:'noise',a:'#3e6c6a',b:'#c8873b',acc:'#8a3b2a',ink:'#f3e8d2',fs:28}},
 {t:'NieR:Automata',o:'ニーア オートマタ',by:'PlatinumGames',y:2017,k:'game',s:'completed',r:10,love:1,x:1,owned:1,
  why:'Made me care about the ending credits.',g:['Action RPG'],
  syn:'Android soldiers fight machines for humanity’s sake on an abandoned Earth, and nothing is quite what it seems.',
  added:'2024-11-10',started:'2024-11-10',finished:'2024-12-08',updated:'2024-12-08',c:'#8c8a83',cv:{tpl:'tower',a:'#c4c1b7',b:'#64625c',ink:'#1b1b1a',fs:23}},
 {t:'Outer Wilds',by:'Mobius Digital',y:2019,k:'game',s:'completed',r:10,love:1,x:1,g:['Exploration','Puzzle'],
  syn:'Trapped in a 22-minute time loop, you explore a tiny solar system to learn why the sun keeps exploding.',
  added:'2026-01-30',started:'2026-02-01',finished:'2026-02-23',updated:'2026-02-23',c:'#3a4a7a',cv:{tpl:'noise',a:'#1d2b4c',b:'#0b0f1e',acc:'#e2793c',ink:'#f6e6ca',fs:30}},
 {t:'Dune',by:'Frank Herbert',y:1965,k:'book',s:'completed',r:10,x:2,owned:1,
  why:'The book I measure world-building against.',g:['Sci-fi','Epic'],
  syn:'Paul Atreides’ family takes control of a desert planet that is the only source of the most valuable substance in the universe.',
  added:'2021-05-04',started:'2026-01-02',finished:'2026-01-30',updated:'2026-01-30',c:'#c98a4e',cv:{tpl:'field',serif:1,a:'#e8b77c',b:'#a35e2b',g:'rgba(120,58,22,.6)',moon:'#f6e3c4',ink:'#3a1f0e',hz:70}},
 {t:'Red Rising',by:'Pierce Brown',y:2014,k:'book',s:'completed',r:9,x:1,owned:1,series:{id:'rr',n:1},g:['Sci-fi','Dystopian'],
  syn:'A miner on a caste-ruled Mars infiltrates the ruling Golds to bring them down from the inside.',
  added:'2026-05-10',started:'2026-05-12',finished:'2026-06-02',updated:'2026-06-02',c:'#8a1a14',cv:{tpl:'sun',a:'#161313',b:'#0a0606',sun:'#b3221a',glow:'rgba(200,40,30,.35)',ink:'#d8d2c6',fs:34}},
 {t:'Morning Star',by:'Pierce Brown',y:2016,k:'book',s:'completed',r:10,love:1,x:1,owned:1,series:{id:'rr',n:3},
  why:'The ending I didn’t think the series could land.',g:['Sci-fi','Space opera'],
  syn:'Darrow’s rebellion comes to its final, all-out war.',
  added:'2026-07-01',started:'2026-08-20',finished:'2026-09-19',updated:'2026-09-19',c:'#b8902e',cv:{tpl:'sun',a:'#1d160a',b:'#060503',sun:'#e3b44a',glow:'rgba(230,180,70,.4)',ink:'#efe2c0',fs:30}},
 {t:'Planetes',o:'プラネテス',by:'Makoto Yukimura',y:1999,k:'manga',s:'completed',r:9,x:1,g:['Sci-fi','Slice of life','Seinen'],
  syn:'Orbital debris collectors in 2075 dream about going further out.',
  added:'2024-09-20',started:'2024-09-20',finished:'2024-10-12',updated:'2024-10-12',c:'#1d2f5a',cv:{tpl:'field',a:'#0e1a36',b:'#03060f',g:'rgba(70,120,190,.5)',moon:'#dfe8f5',md:8,ink:'#dfe8f5',fig:'#dfe8f5',hz:76}},
 {t:'Kid A',by:'Radiohead',y:2000,k:'album',s:'completed',r:10,love:1,x:1,
  why:'Rewired what I thought a band could sound like.',g:['Art rock','Electronic'],
  syn:'Radiohead’s turn into cold electronics and half-buried vocals.',
  added:'2023-03-01',started:'2023-03-02',finished:'2023-03-02',updated:'2023-03-02',c:'#9fb3c4',cv:{tpl:'album',m:'peaks',a:'#eaf0f3',b:'#a7bacb',ink:'#28323c',t:'#eaf0f3'}},
 {t:'Mezzanine',by:'Massive Attack',y:1998,k:'album',s:'completed',r:9,x:1,g:['Trip hop'],
  syn:'Massive Attack’s darkest, heaviest record.',
  added:'2023-05-14',started:'2023-05-14',finished:'2023-05-14',updated:'2023-05-14',c:'#3a3a3a',cv:{tpl:'album',m:'ring',a:'#181818',b:'#060606',ink:'#bdb7a8'}},
 {t:'Selected Ambient Works 85–92',by:'Aphex Twin',y:1992,k:'album',s:'completed',x:1,g:['Ambient techno'],
  syn:'Early ambient techno, recorded when Aphex Twin was still a teenager.',
  added:'2023-06-01',started:'2023-06-01',finished:'2023-06-01',updated:'2023-06-01',c:'#3a5a4a',cv:{tpl:'album',m:'dot',a:'#22312a',b:'#0c130f',ink:'#d9ddd0'}},
 {t:'Yeezus',by:'Kanye West',y:2013,k:'album',s:'completed',r:9,x:1,g:['Industrial hip hop'],
  syn:'Abrasive, minimal and loud.',
  added:'2023-08-18',started:'2023-08-18',finished:'2023-08-18',updated:'2023-08-18',c:'#b8bab8',cv:{tpl:'album',m:'block',a:'#d9dbd9',b:'#aeb1b0',ink:'#cf2f2a',t:'#2a2c2b'}},
 {t:'Blood Meridian',by:'Cormac McCarthy',y:1985,k:'book',s:'backlog',g:['Western','Literary'],
  syn:'A teenage runaway rides with a gang of scalp hunters through the borderlands in 1849.',
  added:'2026-04-02',updated:'2026-04-02',c:'#9a3a1a',cv:{tpl:'field',serif:1,a:'#c65c2c',b:'#3c1509',g:'rgba(20,8,4,.65)',ink:'#f2dcbc',hz:68}},
 {t:'Biomega',o:'バイオメガ',by:'Tsutomu Nihei',y:2004,k:'manga',s:'backlog',g:['Sci-fi','Action','Seinen'],
  syn:'A synthetic human rides a motorbike through a city overrun by a virus that turns people into drones.',
  added:'2026-08-12',updated:'2026-08-12',c:'#8a8e8b',cv:{tpl:'tower',a:'#cbcdc8',b:'#6e726f',ink:'#121212',fs:32}},
 {t:'Solo Leveling',o:'나 혼자만 레벨업',by:'Chugong',y:2018,k:'manhwa',s:'backlog',g:['Action','Fantasy'],
  syn:'The weakest hunter in a world of dungeons gets a second chance that only he can see.',
  added:'2026-07-01',updated:'2026-07-01',c:'#2a3a7a',cv:{tpl:'tech',a:'#1c2240',b:'#05060f',ink:'#93b3ff'}},
 {t:'Annihilation',by:'Jeff VanderMeer',y:2014,k:'book',s:'backlog',g:['Sci-fi','Horror'],
  syn:'Four women enter Area X, a stretch of coastline that something has quietly rewritten.',
  added:'2026-05-20',updated:'2026-05-20',c:'#4a7a44',cv:{tpl:'noise',a:'#40703b',b:'#18261a',acc:'#d3c25a',ink:'#ece6cc',fs:24}},
];

const unitName = {CH:'chapter', VOL:'volume', EP:'episode'};
export const unitWord = pr => unitName[pr.u] || 'part';

function seedHistory(w){
  const h = [];
  const push = (d, t) => d && h.push({d, t});
  push(w.added, 'Added to Library');
  if (w.x > 1) push(w.finished, `Completed again (×${w.x})`);
  else if (w.finished) push(w.finished, 'Completed');
  if (w.rr) push(w.started, 'Started reread');
  else if (w.started && w.started !== w.finished) push(w.started, 'Started');
  if (w.r) push(w.finished || w.updated, `Rated ${'★'.repeat(w.r >> 1)}${w.r & 1 ? '½' : ''}${w.prov ? ' (provisional)' : ''}`);
  if (w.love) push(w.finished || w.updated, 'Loved');
  if (w.pr && w.updated) push(w.updated, `Progress → ${w.pr.u === 'EP' ? `S${w.pr.se} E${w.pr.p}` : w.pr.u === 'VOL' ? `Vol. ${w.pr.p}` : `Ch. ${w.pr.p}`}`);
  return h.sort((a, b) => b.d.localeCompare(a.d));
}

export const W = L.map((w, id) => ({id, o:'', why:'', note:'', owned:0, x:0, rr:0, prov:0, love:0, r:null, pr:null, started:null, finished:null, ...w, hist:null}))
  .map(w => (w.hist = seedHistory(w), w));

// ── the source catalogue (Browse + related) ──
// [title, creator, year, kind, genres]
const C = {
 ma: [
  ['Monster','Naoki Urasawa',1994,'manga','Thriller,Mystery'],
  ['BLAME!','Tsutomu Nihei',1997,'manga','Sci-fi,Cyberpunk'],
  ['Berserk','Kentaro Miura',1989,'manga','Dark fantasy'],
  ['Vagabond','Takehiko Inoue',1998,'manga','Historical'],
  ['20th Century Boys','Naoki Urasawa',1999,'manga','Mystery,Sci-fi'],
  ['Pluto','Naoki Urasawa',2003,'manga','Sci-fi,Mystery'],
  ['Vinland Saga','Makoto Yukimura',2005,'manga','Historical'],
  ['Dorohedoro','Q Hayashida',2000,'manga','Dark fantasy,Comedy'],
  ['Goodnight Punpun','Inio Asano',2007,'manga','Drama'],
  ['Land of the Lustrous','Haruko Ichikawa',2012,'manga','Fantasy'],
  ['Witch Hat Atelier','Kamome Shirahama',2016,'manga','Fantasy'],
  ['Delicious in Dungeon','Ryoko Kui',2014,'manga','Fantasy,Comedy'],
  ['Frieren','Kanehito Yamada',2020,'manga','Fantasy,Drama'],
  ['Mushishi','Yuki Urushibara',1999,'manga','Supernatural'],
  ['Dandadan','Yukinobu Tatsu',2021,'manga','Action,Comedy'],
  ['Jujutsu Kaisen','Gege Akutami',2018,'manga','Action,Supernatural'],
  ['Kaiju No. 8','Naoya Matsumoto',2020,'manga','Action,Sci-fi'],
  ['Blue Period','Tsubasa Yamaguchi',2017,'manga','Drama'],
  ['Akira','Katsuhiro Otomo',1982,'manga','Sci-fi,Cyberpunk'],
  ['Ghost in the Shell','Masamune Shirow',1989,'manga','Sci-fi,Cyberpunk'],
  ['NOiSE','Tsutomu Nihei',2000,'manga','Sci-fi'],
  ['Abara','Tsutomu Nihei',2005,'manga','Sci-fi,Horror'],
  ['Sakamoto Days','Yuto Suzuki',2020,'manga','Action,Comedy'],
  ['Nausicaä of the Valley of the Wind','Hayao Miyazaki',1982,'manga','Sci-fi,Fantasy'],
  ['Akira','Katsuhiro Otomo',1988,'anime','Sci-fi,Cyberpunk'],
  ['Ghost in the Shell','Mamoru Oshii',1995,'anime','Sci-fi,Cyberpunk'],
  ['Frieren: Beyond Journey’s End','Madhouse',2023,'anime','Fantasy,Drama'],
  ['Vinland Saga','Wit Studio',2019,'anime','Historical,Action'],
  ['Cowboy Bebop','Sunrise',1998,'anime','Sci-fi,Noir'],
  ['Neon Genesis Evangelion','Gainax',1995,'anime','Sci-fi,Mecha'],
  ['Serial Experiments Lain','Triangle Staff',1998,'anime','Sci-fi,Psychological'],
  ['Mob Psycho 100','Bones',2016,'anime','Action,Comedy'],
  ['Solo Leveling','A-1 Pictures',2024,'anime','Action,Fantasy'],
  ['Solo Leveling','Chugong',2018,'manhwa','Action,Fantasy'],
  ['Tower of God','SIU',2010,'manhwa','Fantasy,Action'],
  ['Omniscient Reader’s Viewpoint','Sleepy-C',2020,'manhwa','Fantasy,Action'],
  ['Mushishi','Artland',2005,'anime','Supernatural'],
 ],
 lw: [
  ['The Beginning After the End','TurtleMe',2017,'web_novel','Fantasy'],
  ['Lord of the Mysteries','Cuttlefish That Loves Diving',2018,'web_novel','Fantasy,Mystery'],
  ['Shadow Slave','Guiltythree',2022,'web_novel','Fantasy,Action'],
  ['Omniscient Reader’s Viewpoint','Sing Shong',2018,'web_novel','Fantasy'],
  ['Spice and Wolf','Isuna Hasekura',2006,'light_novel','Fantasy,Romance'],
  ['Overlord','Kugane Maruyama',2012,'light_novel','Fantasy'],
  ['Re:Zero','Tappei Nagatsuki',2014,'light_novel','Fantasy,Drama'],
  ['All You Need Is Kill','Hiroshi Sakurazaka',2004,'light_novel','Sci-fi,Action'],
 ],
 bk: [
  ['Red Rising','Pierce Brown',2014,'book','Sci-fi'],
  ['Golden Son','Pierce Brown',2015,'book','Sci-fi'],
  ['Morning Star','Pierce Brown',2016,'book','Sci-fi'],
  ['Iron Gold','Pierce Brown',2018,'book','Sci-fi'],
  ['Dark Age','Pierce Brown',2019,'book','Sci-fi'],
  ['Light Bringer','Pierce Brown',2023,'book','Sci-fi'],
  ['Dune','Frank Herbert',1965,'book','Sci-fi'],
  ['Blood Meridian','Cormac McCarthy',1985,'book','Western,Literary'],
  ['The Road','Cormac McCarthy',2006,'book','Literary'],
  ['Annihilation','Jeff VanderMeer',2014,'book','Sci-fi,Horror'],
  ['Roadside Picnic','Arkady & Boris Strugatsky',1972,'book','Sci-fi'],
  ['Hyperion','Dan Simmons',1989,'book','Sci-fi'],
  ['The Left Hand of Darkness','Ursula K. Le Guin',1969,'book','Sci-fi'],
  ['Neuromancer','William Gibson',1984,'book','Sci-fi,Cyberpunk'],
  ['Piranesi','Susanna Clarke',2020,'book','Fantasy,Literary'],
  ['Project Hail Mary','Andy Weir',2021,'book','Sci-fi'],
 ],
 sh: [
  ['Severance','Dan Erickson',2022,'show','Thriller,Sci-fi'],
  ['Andor','Tony Gilroy',2022,'show','Sci-fi,Drama'],
  ['Twin Peaks','Mark Frost & David Lynch',1990,'show','Mystery,Drama'],
  ['The Leftovers','Damon Lindelof',2014,'show','Drama'],
  ['Dark','Baran bo Odar & Jantje Friese',2017,'show','Sci-fi,Mystery'],
  ['Mr. Robot','Sam Esmail',2015,'show','Thriller'],
  ['Shōgun','Rachel Kondo & Justin Marks',2024,'show','Historical,Drama'],
  ['Pluribus','Vince Gilligan',2025,'show','Sci-fi,Drama'],
 ],
 mv: [
  ['Blade Runner 2049','Denis Villeneuve',2017,'movie','Sci-fi,Neo-noir'],
  ['Arrival','Denis Villeneuve',2016,'movie','Sci-fi,Drama'],
  ['Stalker','Andrei Tarkovsky',1979,'movie','Sci-fi,Drama'],
  ['Dune: Part One','Denis Villeneuve',2021,'movie','Sci-fi'],
  ['Dune: Part Two','Denis Villeneuve',2024,'movie','Sci-fi'],
  ['Sicario','Denis Villeneuve',2015,'movie','Thriller'],
  ['Annihilation','Alex Garland',2018,'movie','Sci-fi,Horror'],
  ['Ex Machina','Alex Garland',2014,'movie','Sci-fi'],
  ['Children of Men','Alfonso Cuarón',2006,'movie','Sci-fi,Drama'],
  ['Blade Runner','Ridley Scott',1982,'movie','Sci-fi,Neo-noir'],
  ['Solaris','Andrei Tarkovsky',1972,'movie','Sci-fi,Drama'],
  ['In the Mood for Love','Wong Kar-wai',2000,'movie','Romance,Drama'],
  ['Mad Max: Fury Road','George Miller',2015,'movie','Action'],
 ],
 gm: [
  ['Elden Ring','FromSoftware',2022,'game','Action RPG'],
  ['Disco Elysium','ZA/UM',2019,'game','RPG'],
  ['NieR:Automata','PlatinumGames',2017,'game','Action RPG'],
  ['Outer Wilds','Mobius Digital',2019,'game','Exploration'],
  ['Hollow Knight','Team Cherry',2017,'game','Metroidvania'],
  ['Hades','Supergiant Games',2020,'game','Roguelike'],
  ['Sekiro: Shadows Die Twice','FromSoftware',2019,'game','Action'],
  ['Bloodborne','FromSoftware',2015,'game','Action RPG'],
  ['Death Stranding','Kojima Productions',2019,'game','Action'],
  ['Return of the Obra Dinn','Lucas Pope',2018,'game','Puzzle,Detective'],
  ['Pentiment','Obsidian Entertainment',2022,'game','RPG,Detective'],
  ['Signalis','rose-engine',2022,'game','Horror'],
 ],
 mu: [
  ['Kid A','Radiohead',2000,'album','Art rock'],
  ['Mezzanine','Massive Attack',1998,'album','Trip hop'],
  ['Selected Ambient Works 85–92','Aphex Twin',1992,'album','Ambient'],
  ['Yeezus','Kanye West',2013,'album','Hip hop'],
  ['In Rainbows','Radiohead',2007,'album','Art rock'],
  ['To Pimp a Butterfly','Kendrick Lamar',2015,'album','Hip hop,Jazz'],
  ['Blonde','Frank Ocean',2016,'album','R&B'],
  ['Madvillainy','Madvillain',2004,'album','Hip hop'],
  ['Loveless','My Bloody Valentine',1991,'album','Shoegaze'],
  ['Music Has the Right to Children','Boards of Canada',1998,'album','Electronic'],
  ['Untrue','Burial',2007,'album','Electronic'],
  ['Endtroducing.....','DJ Shadow',1996,'album','Hip hop,Electronic'],
 ],
};
const slug = (t, k) => `${k}-${t}`.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
export const CATALOG = Object.fromEntries(Object.entries(C).map(([g, rows]) =>
  [g, rows.map(([t, by, y, k, gs], n) => ({slug: slug(t, k), t, by, y, k, g: gs.split(','), rank: n}))]));
export const CAT = Object.fromEntries(Object.values(CATALOG).flat().map(it => [it.slug, it]));
export const libMatch = it => W.find(w => w.t === it.t && w.k === it.k);

// series in reading order; entries are library titles or catalogue slugs
export const SERIES = {
  rr: {name:'Red Rising Saga', unit:'Book', items:['book-red-rising','book-golden-son','book-morning-star','book-iron-gold','book-dark-age','book-light-bringer']},
};
// "more from" strips, keyed by creator
export const MORE_FROM = {
  'Tsutomu Nihei':   ['manga-blame','manga-knights-of-sidonia','manga-biomega','manga-noise','manga-abara'],
  'Makoto Yukimura': ['manga-vinland-saga','manga-planetes'],
  'Denis Villeneuve':['movie-blade-runner-2049','movie-arrival','movie-dune-part-one','movie-dune-part-two','movie-sicario'],
  'Naoki Urasawa':   ['manga-monster','manga-20th-century-boys','manga-pluto'],
  'Andrei Tarkovsky':['movie-stalker','movie-solaris'],
  'Cormac McCarthy': ['book-blood-meridian','book-the-road'],
  'Radiohead':       ['album-kid-a','album-in-rainbows'],
  'FromSoftware':    ['game-elden-ring','game-sekiro-shadows-die-twice','game-bloodborne'],
};
// adaptations, keyed by library title
export const ADAPT = {
  'Akira':['manga-akira'], 'Ghost in the Shell':['manga-ghost-in-the-shell'], 'Vinland Saga':['anime-vinland-saga'],
  'Frieren: Beyond Journey’s End':['manga-frieren'], 'Dune':['movie-dune-part-one','movie-dune-part-two'],
  'Annihilation':['movie-annihilation'], 'Stalker':['book-roadside-picnic'], 'Solo Leveling':['anime-solo-leveling'],
};
export const keySlug = w => slug(w.t, w.k);
