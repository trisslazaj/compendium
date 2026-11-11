// DEV ONLY. Fills the dev library (never your real one) from your COMPENDIUM note.
//
//   ./hutch run seed            seed an empty dev library
//   ./hutch run seed --reset    wipe the dev library first
//
// Reads fixtures/private/compendium.txt (git-ignored) if it exists, otherwise the synthetic
// fixtures/sample-compendium.txt. Quit the dev app first, then relaunch it to see the result.
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { seedFromCompendium } from "../src/core/import/seed";

const DEV_DIR = join(homedir(), "Library/Application Support/io.github.trisslazaj.compendium/dev");
const ROOT = join(import.meta.dir, "..");
const reset = process.argv.includes("--reset");

if (!DEV_DIR.endsWith("/dev")) throw new Error("Refusing to seed anything but the dev library.");
mkdirSync(DEV_DIR, { recursive: true });
const db = openDatabase(join(DEV_DIR, "compendium.db"));
migrate(db);

const existing = (db.query("SELECT COUNT(*) AS n FROM entries").get() as { n: number }).n;
if (existing > 0 && !reset) {
	console.log(`The dev library already has ${existing} entries. Run with --reset to replace them.`);
	process.exit(0);
}
if (reset) {
	db.exec("DELETE FROM works"); // cascades to entries, events and the works' links to notes
	db.exec("DELETE FROM clips"); // the notes themselves (Commonplace), and their pictures
	rmSync(join(DEV_DIR, "clips"), { recursive: true, force: true });
	console.log(`Cleared ${existing} entries from the dev library.`);
}

const privateNote = join(ROOT, "fixtures/private/compendium.txt");
const source = existsSync(privateNote) ? privateNote : join(ROOT, "fixtures/sample-compendium.txt");
const r = seedFromCompendium(db, await Bun.file(source).text());
db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
db.close();

console.log(`Seeded ${r.items} entries from ${r.lines} lines of ${source.replace(ROOT + "/", "")}.`);
if (r.warnings) console.log(`${r.warnings} entries have parser warnings (kind guesses, possible multi-title lines).`);
for (const s of r.skipped) console.log(`  skipped line ${s.lineNo}: ${s.text} (${s.reason})`);
console.log(`Dev library: ${DEV_DIR}`);
