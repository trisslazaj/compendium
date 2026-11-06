/** A quiet stand-in for a screen that isn't built yet. */
export function Placeholder({ title, milestone, blurb }: { title: string; milestone: string; blurb: string }) {
	return (
		<section className="px-9 py-[120px] text-center">
			<h1 className="serif text-[20px] font-semibold text-text">{title}</h1>
			<p className="mx-auto mt-1 max-w-[420px] text-text-2">{blurb}</p>
			<p className="mt-4 text-[12px] text-text-3">Arrives in {milestone}.</p>
		</section>
	);
}
