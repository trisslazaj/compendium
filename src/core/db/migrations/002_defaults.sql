-- 002_defaults.sql: default settings. INSERT OR IGNORE, so anything you've changed is never overwritten.
-- Every value is JSON and is validated with zod when read (src/core/settings.ts).

-- Tier labels, from ★★★★★ (10) down to ★ (2).
INSERT OR IGNORE INTO settings (key, value) VALUES ('tiers', '[
  {"rating":10,"label":"changed something in me"},
  {"rating":9,"label":"great work, not just a great time"},
  {"rating":8,"label":"excellent at what it''s trying to be"},
  {"rating":7,"label":"fun, not much to chew on"},
  {"rating":6,"label":"fine"},
  {"rating":5,"label":"passable"},
  {"rating":4,"label":"only some redeemable moments, otherwise bad"},
  {"rating":3,"label":"slop"},
  {"rating":2,"label":"disgrace to media"}
]');

-- Medium groups, in COMPENDIUM order. Library chips, Tiers rows, Stats and the export all read this.
INSERT OR IGNORE INTO settings (key, value) VALUES ('medium_groups', '[
  {"id":"manga_anime","name":"Manga & Anime","kinds":["anime","manga","manhwa","manhua"]},
  {"id":"novels","name":"Light & Web Novels","kinds":["light_novel","web_novel"]},
  {"id":"books","name":"Books","kinds":["book","comic"]},
  {"id":"shows","name":"Shows","kinds":["show"]},
  {"id":"movies","name":"Movies","kinds":["movie"]},
  {"id":"games","name":"Games","kinds":["game"]},
  {"id":"music","name":"Music","kinds":["album"]}
]');

-- Abbreviations expanded before searching during import.
INSERT OR IGNORE INTO settings (key, value) VALUES ('aliases', '{
  "TBATE":"The Beginning After the End",
  "JJBA":"JoJo''s Bizarre Adventure",
  "FMAB":"Fullmetal Alchemist: Brotherhood",
  "AoT":"Attack on Titan",
  "ORV":"Omniscient Reader''s Viewpoint",
  "LOTM":"Lord of the Mysteries",
  "JJK":"Jujutsu Kaisen",
  "CSM":"Chainsaw Man",
  "Slime Tensei":"That Time I Got Reincarnated as a Slime"
}');

-- Command palette scope prefixes. The longest matching prefix wins.
INSERT OR IGNORE INTO settings (key, value) VALUES ('palette_prefixes', '{
  "m":"movie","s":"show","a":"anime","mg":"manga","mh":"manhwa","mu":"manhua",
  "ln":"light_novel","wn":"web_novel","b":"book","co":"comic","g":"game","al":"album"
}');

INSERT OR IGNORE INTO settings (key, value) VALUES ('theme', '"dark"');
