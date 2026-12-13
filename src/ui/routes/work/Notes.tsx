import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ClipView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useCollection } from "../../components/Intent";
import { ClipText } from "../../components/clips/ClipText";
import { WorkLine } from "../../components/clips/ClipRow";
import { Composer, XIcon } from "../../components/clips/Composer";
import { Lightbox } from "../../components/clips/Lightbox";
import { useClipActions } from "../../components/clips/useClipActions";
import { CLIP_KEYS, clipImageSrc } from "../../lib/clips";
import { relDay } from "../../lib/format";
import { useOpenWork } from "../../lib/selection";
import { RelatedGlyph } from "../../components/clips/related";
import { commonplaceFor, commonplaceMapFor } from "../../components/clips/route";

// The work page's Notes: the Commonplace notes attached to this work, in reading order, each with
// where you were when you wrote it ("Ch. 249") in the margin; and a one-line field, always open,
// that keeps a new one on ↩ (a pasted picture too), attached to this work and stamped where you are.
// Not the entry's own one-liner ("Your take…", in the entry panel further up): that's one line about the
// whole thing; these are as many as you like, along the way.

export function WorkNotes({ workId, position }: { workId: string; position: string | null }) {
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const actions = useClipActions();
	const notes = useQuery({ queryKey: CLIP_KEYS.work(workId), queryFn: () => api.clipsForWork({ workId }) });
	const [editing, setEditing] = useState<string | null>(null);
	const [big, setBig] = useState<NonNullable<ClipView["image"]> | null>(null);
	// The reason is already shown alongside the entry.
	const reasonId = useCollection().data?.cards.find(c => c.workId === workId)?.reasonId;
	const list = notes.data?.filter(n => n.id !== reasonId) ?? [];
	const open = useCallback((id: string) => void openWork(id), [openWork]);

	return (
		<section className="wnotes">
			<h2 className="sh">
				Notes
				{list.length > 0 && <span>{list.length}</span>}
				{list.length > 0 && (
					<button type="button" className="sh-link" onClick={() => void navigate(commonplaceFor(workId))}>
						Open in Commonplace
					</button>
				)}
			</h2>
			<Composer
				variant="line"
				fixedWorkId={workId}
				placeholder={position ? `Add a note at ${position}…` : "Add a note…"}
				onSave={async (d) => Boolean(await actions.create(d))}
			/>
			{list.length > 0 && (
				<ol className="wnotes-list">
					{list.map((n) =>
						editing === n.id ? (
							<li key={n.id} className="wnote editing">
								<span className="wnote-pos">{positionOn(n, workId)}</span>
								<Composer
									variant="edit"
									autoFocus
									selfId={n.id}
									placeholder="Something worth keeping…"
									initial={{ body: n.body, works: n.works, image: n.image, related: n.related }}
									onSave={async (d) => {
										const ok = await actions.update(n.id, d);
										if (ok) setEditing(null);
										return ok;
									}}
									onCancel={() => setEditing(null)}
									onDelete={() => {
										setEditing(null);
										void actions.remove(n);
									}}
								/>
							</li>
						) : (
							<WorkNote
	key={n.id}
	note={n}
	workId={workId}
	onEdit={() => setEditing(n.id)}
	onOpenWork={open}
	onPicture={setBig}
	onDelete={() => void actions.remove(n)}
	onLink={(url) => void actions.openLink(n.id, url)}
	onRelated={() => void navigate(commonplaceMapFor(n.id))}
/>
						),
					)}
				</ol>
			)}
			{big && <Lightbox image={big} onClose={() => setBig(null)} />}
		</section>
	);
}

/** A picture in the list: its own shape, at most 300 px tall and 420 px wide. */
function pictureBox(image: { width: number; height: number }) {
	let height = Math.min(300, image.height);
	let width = (height * image.width) / Math.max(1, image.height);
	if (width > 420) [width, height] = [420, (420 * image.height) / image.width];
	return { width: Math.round(width), height: Math.round(height) };
}

/** Where you were in this work when the note was attached to it. */
const positionOn = (n: ClipView, workId: string) => n.works.find((w) => w.workId === workId)?.positionText ?? "";

function WorkNote({
	note,
	workId,
	onEdit,
	onOpenWork,
	onPicture,
	onDelete,
	onLink,
	onRelated,
}: {
	note: ClipView;
	workId: string;
	onEdit: () => void;
	onOpenWork: (workId: string) => void;
	onPicture: (image: NonNullable<ClipView["image"]>) => void;
	onDelete: () => void;
	onLink: (url: string) => void;
	/** "2 related": show the note on the Commonplace's map. */
	onRelated: () => void;
}) {
	const others = note.works.filter((w) => w.workId !== workId);
	const image = note.image;
	const activate = () => {
		if (!window.getSelection()?.toString()) onEdit();
	};
	return (
		<li
			className="wnote"
			tabIndex={0}
			aria-description="Return edits the note"
			onClick={activate}
			onKeyDown={(e) => {
				if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
				e.preventDefault();
				activate();
			}}
		>
			<span className="wnote-pos">{positionOn(note, workId)}</span>
			<div className="wnote-main">
				{image && (
					<button
						type="button"
						className="wnote-pic"
						style={pictureBox(image)}
						aria-label="Show the picture large"
						onClick={(e) => {
							e.stopPropagation();
							onPicture(image);
						}}
					>
						<img src={clipImageSrc(image)} alt="" loading="lazy" decoding="async" draggable={false} />
					</button>
				)}
				{note.body && <ClipText text={note.body} lines={8} className="wnote-text serif" onLink={onLink} />}
				<div className="wnote-meta">
					{others.map((w) => (
						<WorkLine key={w.workId} work={w} onOpen={onOpenWork} />
					))}
					{note.related.length > 0 && (
	<button
		type="button"
		className="clip-related"
		title="Show on the Commonplace's map"
		onClick={(e) => {
			e.stopPropagation();
			onRelated();
		}}
	>
		<RelatedGlyph />
		{note.related.length} related
	</button>
)}
<span className="wnote-when">{relDay(note.createdAt)}</span>
				</div>
			</div>
			<button
				type="button"
				className="clip-del"
				title="Delete"
				aria-label="Delete note"
				onClick={(e) => {
					e.stopPropagation();
					onDelete();
				}}
			>
				<XIcon />
			</button>
		</li>
	);
}
