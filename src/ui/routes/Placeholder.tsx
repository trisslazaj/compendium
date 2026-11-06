export function Placeholder({ title, milestone, blurb }: { title: string; milestone: string; blurb: string }) {
	return (
		<section className="px-10 py-9">
			<h1 className="text-3xl tracking-wide">{title}</h1>
			<p className="mt-2 text-ash">{blurb}</p>
			<p className="mt-8 inline-block border border-seam px-3 py-1 font-mono text-xs text-ash-dim">
				arrives in {milestone}
			</p>
		</section>
	);
}
