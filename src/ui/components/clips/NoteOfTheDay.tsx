import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { localDate } from "../../../shared/dates";
import { api } from "../../rpc";
import { CLIP_KEYS, clipImageSrc } from "../../lib/clips";
import { isSquare } from "../../lib/kinds";
import { useOpenWork } from "../../lib/selection";
import { Cover } from "../Cover";
import { ENTRY_LABEL } from "./ClipCard";
import { pictureHeight } from "./layout";

// Home's quiet moment: one note from the Commonplace, the same all day and another tomorrow
// (clipOfTheDay). No box and no heading: the words in serif, the work's tiny cover and title
// under them. The words open the Commonplace (an entry's text opens its work); the work opens its
// page. Nothing at all when there's nothing to show.

export function NoteOfTheDay() {
	const day = localDate();
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const q = useQuery({ queryKey: CLIP_KEYS.day(day), queryFn: () => api.clipOfTheDay({ localDate: day }) });
	const clip = q.data;
	if (!clip) return null;
	const work = clip.works[0];
	const more = clip.works.length - 1;
	const openText = () => {
		if (clip.source !== "clip" && work) void openWork(work.workId);
		else void navigate({ to: "/commonplace" });
	};
	const image = clip.image;
	// A picture on its own sits small, about the height of two lines of a shelf caption block.
	const picWidth = image ? Math.min(220, Math.round((150 * image.width) / Math.max(1, image.height))) : 0;

	return (
		<figure className="daynote">
			<button type="button" className="daynote-text" title={clip.source === "clip" ? "Open the Commonplace" : `Open ${work?.title ?? "the work"}`} onClick={openText}>
				{image && (
					<span className="daynote-pic" style={{ width: picWidth, height: pictureHeight(image, picWidth) }}>
						<img src={clipImageSrc(image)} alt="" draggable={false} />
					</span>
				)}
				{clip.body && <span className={`serif daynote-words${clip.source === "entry_why" ? " why" : ""}`}>{clip.body}</span>}
			</button>
			{work && (
				<figcaption>
					<button type="button" className="daynote-work" onClick={() => void openWork(work.workId)}>
						<Cover title={work.title} kind={work.kind} src={work.thumb} width={isSquare(work.kind) ? 18 : 14} className="flat" />
						<span className="daynote-title">{work.title}</span>
						{work.positionText && <span className="daynote-pos">{work.positionText}</span>}
						{clip.source !== "clip" && <span className="daynote-pos">{ENTRY_LABEL[clip.source]}</span>}
					</button>
					{more > 0 && <span className="daynote-pos">and {more} more</span>}
				</figcaption>
			)}
		</figure>
	);
}
