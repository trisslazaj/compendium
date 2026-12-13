/** "The Dark Knight" → "Dark Knight"; leading punctuation goes too ("[Oshi no Ko]" → "Oshi no Ko]"). */
export function titleSortKey(title: string): string {
	const t = title.trim().replace(/^[^\p{L}\p{N}]+/u, "");
	return t.replace(/^(?:the|an|a)\s+(?=\S)/i, "") || t;
}
