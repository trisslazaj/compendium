// Star ratings. Ratings are half-star tiers (2–10), shown as ★ glyphs; the half is half a ★
// (the ½ glyph sits small and thin next to the stars). Colour comes from the parent.

/** ★★★★ plus half a star when the rating is odd; "~" first when it's provisional. */
export function Stars({ rating, provisional, className }: { rating: number | null | undefined; provisional?: boolean; className?: string }) {
	if (!rating) return null;
	return (
		<span className={className}>
			{provisional ? "~" : ""}
			{"★".repeat(Math.floor(rating / 2))}
			{rating % 2 ? <span className="star-half">★</span> : null}
		</span>
	);
}

/** Text that may contain stars ("Rated ★★★½"): each ½ is drawn as half a star. */
export function StarText({ text, starClass }: { text: string; starClass?: string }) {
	return (
		<>
			{text.split(/(~?[★½]+)/).map((part, i) =>
				/^~?[★½]+$/.test(part) ? (
					<span key={i} className={starClass}>
						{[...part].map((ch, j) => (ch === "½" ? <span key={j} className="star-half">★</span> : ch))}
					</span>
				) : (
					part
				),
			)}
		</>
	);
}
