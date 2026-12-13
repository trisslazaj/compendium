import { unzipSync } from "fflate";
import { numberedChapters } from "../../shared/contents";

// Keep the book on this Mac. Only open package and navigation documents, never render markup.
export async function epubContents(file: File): Promise<string> {
	if (file.size > 96 * 1024 * 1024) throw new Error("For books over 96 MB, paste the numbered contents instead.");
	const bytes = new Uint8Array(await file.arrayBuffer());
	let remaining = 3 * 1024 * 1024;
	function read(match: (name: string) => boolean) {
		const docs = unzipSync(bytes, {
			filter: ({ name, originalSize }) => {
				if (!match(name) || originalSize > 1024 * 1024 || originalSize > remaining) return false;
				remaining -= originalSize;
				return true;
			},
		});
		return Object.entries(docs).map(([path, data]) => {
			const xml = new TextDecoder().decode(data);
			if (/<!ENTITY/i.test(xml)) throw new Error("Please paste the numbered contents instead.");
			return { path, doc: new DOMParser().parseFromString(xml, "application/xml") };
		});
	}
	const nav = new Set<string>();
	for (const { path, doc } of read((n) => /\.opf$/i.test(n))) {
		for (const item of doc.getElementsByTagNameNS("*", "item")) {
			if (!item.getAttribute("properties")?.split(/\s+/).includes("nav")) continue;
			const href = item.getAttribute("href");
			if (href) nav.add(decodeURIComponent(new URL(href, "https://epub.invalid/" + path).pathname.slice(1)));
		}
	}
	let best = "";
	let count = 0;
	for (const { doc } of read((n) => nav.has(n) || /\.ncx$|(?:^|\/)(?:nav|toc)\.x?html$/i.test(n))) {
		const toc = Array.from(doc.getElementsByTagNameNS("*", "nav")).find((n) => n.getAttribute("epub:type") === "toc" || n.getAttribute("role") === "doc-toc");
		const nodes = toc ? toc.getElementsByTagNameNS("*", "a") : doc.querySelectorAll("navPoint > navLabel > text");
		const lines = Array.from(nodes, (n) => (n.textContent ?? "").trim().replace(/\s+/g, " "));
		const chapters = numberedChapters(lines);
		if (chapters.length > count) {
			best = chapters.map((p) => p.n + ". " + p.title).join("\n");
			count = chapters.length;
		}
	}
	if (!count) throw new Error("No numbered chapter titles found. Try pasting your contents.");
	return best;
}
