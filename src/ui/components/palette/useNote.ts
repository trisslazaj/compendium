import { useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { noteMention } from "../../../shared/command";
import type { CommandEffect, CommandNote, CommandRequest, Kind } from "../../../shared/rpc";
import { api } from "../../rpc";
import type { Line } from "./EffectLine";
import { rowKey, rowTitle, type TitleRow } from "./rows";
import type { Runner } from "./useRunner";

// A note in the ⌘K bar, once its `note` chip is settled: everything typed is its words, exactly as
// typed (line breaks too: the field grows to a few lines). Nothing is a title or an amount. Works are
// attached only on purpose: @ and some letters list your library's titles, and ↩ or Tab on one makes
// it a chip. A pasted picture is a chip too. The core plans it like any command (src/core/command.ts):
// the effect line is a rolled-back createClip, and ↩ keeps it with Undo. The picture's bytes go only
// with ↩, never with a plan.

/** A work attached to the note: as its chip shows it. */
export interface NoteWork {
	workId: string;
	title: string;
	kind: Kind;
	thumb: string | null;
}

/** A chip after the `note` chip, in the order they were added: Backspace takes the last one. */
export type Attachment =
	| { type: "work"; work: NoteWork }
	/**
	 * At most one: a note keeps one picture. `data` is the picture read once as a data: URL: the chip
	 * shows it (the window's CSP allows data: images, not blob:) and ↩ sends it as it is. `id` names
	 * it, so the megabytes never become a key.
	 */
	| { type: "picture"; id: number; data: string };

/** The kinds of picture a note keeps (the core checks the bytes; this only catches the obvious early). */
const PICTURE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_PICTURE_BYTES = 15 * 1024 * 1024;

/** Why a file can't be a note's picture, before sending it anywhere; null when it may be one. */
export function pictureProblem(file: File): string | null {
	if (file.type && !PICTURE_TYPES.has(file.type)) {
		const what = /^image\/(.+)$/.exec(file.type)?.[1]?.toUpperCase();
		return `A note can keep a PNG, JPEG, WebP or GIF picture${what ? `, and that one is ${what}` : ", and that isn't one"}.`;
	}
	if (file.size > MAX_PICTURE_BYTES) return "That picture is over 15 MB.";
	return null;
}

/** The first picture in a paste or a drop, if any. */
export function pictureIn(data: DataTransfer | null): File | null {
	if (!data) return null;
	for (const f of Array.from(data.files)) if (f.type.startsWith("image/")) return f;
	for (const item of Array.from(data.items ?? [])) {
		if (item.kind === "file" && item.type.startsWith("image/")) {
			const f = item.getAsFile();
			if (f) return f;
		}
	}
	return null;
}

/** A row under an @: one of your library's works. */
export type CardRow = Extract<TitleRow, { type: "card" }>;

/** The work a picked row attaches. */
export const rowWork = ({ card }: CardRow): NoteWork => ({ workId: card.workId, title: card.title, kind: card.kind, thumb: card.thumb });

type PictureChip = Extract<Attachment, { type: "picture" }>;

export function useNote(o: {
	/** The bar is a note. */
	on: boolean;
	/** The note chip's word, as typed ("note"). */
	word: string;
	body: string;
	attachments: Attachment[];
	/** Where the caret is in the body. */
	caret: number;
	/** An @ that Esc put away (where it starts): it stays plain text. */
	dismissedAt: number | null;
	runner: Runner;
}) {
	const workIds = o.attachments.flatMap((a) => (a.type === "work" ? [a.work.workId] : []));
	const picture = o.attachments.find((a): a is PictureChip => a.type === "picture") ?? null;
	const found = o.on ? noteMention(o.body.slice(0, o.caret)) : null;
	const mention = found && found.at !== o.dismissedAt ? found : null;
	const note: CommandNote = { body: o.body, workIds, picture: picture !== null, mention: mention?.query ?? null };
	const req: CommandRequest = { text: o.word, kinds: null, note };

	// One plan per keystroke, as for commands: the line, and the titles an @ could mean.
	const q = useQuery({
		queryKey: ["palette", "note", note],
		queryFn: () => api.planCommand(req),
		enabled: o.on,
		placeholderData: keepPreviousData,
	});
	const plan = o.on ? (q.data ?? null) : null;

	// The rows under an @ (only while one is being typed), and the one ↑ ↓ picked, by identity.
	const rows: CardRow[] =
		mention && plan ? plan.candidates.filter((c) => !workIds.includes(c.workId)).map((card) => ({ type: "card" as const, group: "In Your Library", card })) : [];
	const [pickKey, setPickKey] = useState<string | null>(null);
	const selIdx = rows.length ? Math.max(0, rows.findIndex((r) => rowKey(r) === pickKey)) : -1;
	const selected = rows[selIdx];

	let line: Line | null = null;
	let subject: TitleRow | null = null;
	if (o.on) {
		if (selected) {
			// ↩ takes the row: the line says so, about that work.
			const effect: CommandEffect = { title: rowTitle(selected), kind: null, changes: [{ text: "attach to the note" }], danger: false };
			line = { tone: "run", effect };
			subject = selected;
		} else if (plan?.effect && !plan.problem) line = { tone: "run", effect: plan.effect };
		else line = { tone: "ask", text: plan?.problem ?? "" };
	}

	// --- running ---------------------------------------------------------------------------
	// What the bar shows, to tell whether it's still the note that ran.
	const shown = useRef("");
	shown.current = JSON.stringify([o.body, workIds, picture?.id ?? null]);

	const run = async () => {
		if (!o.on || selected) return;
		const ran = shown.current;
		const data = picture?.data ?? null;
		await o.runner.run(
			{ text: o.word, kinds: null, note: { ...note, mention: null } },
			{ note: true, current: () => shown.current === ran, image: data ? async () => ({ data }) : undefined },
		);
	};

	return {
		/** The @ being typed, when it lists anything. */
		mention: rows.length ? mention : null,
		rows,
		selIdx,
		selected,
		line,
		subject,
		/** ↩ keeps it: the line is the note's and ends in ↩. */
		runs: !selected && line?.tone === "run",
		run,
		move: (delta: 1 | -1) => {
			const next = rows[Math.min(rows.length - 1, Math.max(0, selIdx + delta))];
			if (next) setPickKey(rowKey(next));
		},
		/** The @ was taken or put away: forget which row was picked. */
		reset: () => setPickKey(null),
	};
}
