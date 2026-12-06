import type { ReactNode } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import type { WorkView } from "../../../shared/rpc";
import { Cover } from "../../components/Cover";
import { isSquare } from "../../lib/kinds";

/** Esc and the back button: return to wherever you came from, or the library on a fresh window. */
export function useBack() {
	const router = useRouter();
	const navigate = useNavigate();
	return () => {
		if (router.history.canGoBack()) router.history.back();
		else navigate({ to: "/library" });
	};
}

/** Big sticky cover on the left, the work's colour tinting the top of the page. */
export function DetailLayout({
	work,
	vtName,
	dashed,
	underCover,
	children,
}: {
	work: WorkView;
	vtName: string;
	dashed?: boolean;
	underCover?: ReactNode;
	children: ReactNode;
}) {
	const tint = work.coverColor ?? "#5b615f";
	const width = isSquare(work.kind) ? 300 : 260;
	return (
		<div
			className="relative min-h-full"
			style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${tint} 26%, var(--color-win)) 0, var(--color-win) 520px)` }}
		>
			{/* .page: the shared 28 px gutter, so the cover starts at the same left edge as every screen. */}
			<div className="page grid max-w-[1120px] grid-cols-[auto_minmax(0,1fr)] gap-10">
				<div className="sticky top-[22px] flex flex-col gap-3.5 self-start" style={{ width }}>
					<Cover
						title={work.title}
						kind={work.kind}
						src={work.cover.full ?? work.cover.thumb}
						width={width}
						dashed={dashed}
						creator={work.creators[0]?.name}
						viewTransitionName={vtName}
						style={{ boxShadow: `0 2px 6px rgba(0,0,0,.3), 0 30px 60px -24px color-mix(in srgb, ${tint} 70%, var(--color-shadow))` }}
					/>
					{underCover}
				</div>
				<div className="min-w-0 pt-1">{children}</div>
			</div>
		</div>
	);
}
