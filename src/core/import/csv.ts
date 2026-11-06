// A small RFC 4180 CSV reader and writer. Letterboxd exports are UTF-8 CSV with CRLF line endings,
// quoted fields that can hold commas, quotes and newlines, and sometimes a byte-order mark.

/** Parses CSV text into rows of fields. Handles quotes, "" escapes, CRLF/LF and a leading BOM. */
export function parseCsv(text: string): string[][] {
	const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	for (let i = 0; i < s.length; i++) {
		const ch = s[i]!;
		if (quoted) {
			if (ch === '"') {
				if (s[i + 1] === '"') {
					field += '"';
					i++;
				} else quoted = false;
			} else field += ch;
			continue;
		}
		if (ch === '"' && field === "") quoted = true;
		else if (ch === ",") {
			row.push(field);
			field = "";
		} else if (ch === "\n" || ch === "\r") {
			if (ch === "\r" && s[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += ch;
	}
	if (field !== "" || row.length) {
		row.push(field);
		rows.push(row);
	}
	// Blank lines (a trailing newline, an empty last row) carry nothing.
	return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/** Parses CSV with a header row into objects keyed by header name. Missing trailing fields become "". */
export function parseCsvObjects(text: string): Record<string, string>[] {
	const [header, ...rows] = parseCsv(text);
	if (!header) return [];
	const keys = header.map((h) => h.trim());
	return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

/** Quotes a field only when it needs it. */
function csvField(v: unknown): string {
	if (v === null || v === undefined) return "";
	const s = String(v);
	return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Writes rows as CSV with CRLF line endings (what spreadsheets expect). */
export function toCsv(header: string[], rows: unknown[][]): string {
	return [header, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}
