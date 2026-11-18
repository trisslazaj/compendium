import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { placesFor } from "../../shared/find";
import type { Kind } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { Menu, type MenuItem } from "./Dialog";

export const findPlacesQuery = { queryKey: ["findPlaces"], queryFn: () => api.getFindPlaces({}), staleTime: 60_000 };

/** Set just before going to Settings, so the page opens on its Where to Find section (settings/FindPlaces.tsx). */
export const findJump = { pending: false };

const EDIT = "\u0000edit";

/**
 * "Where to Find": a menu of the places that might have this work (Settings → Where to Find), each
 * opening its own search for the title in your browser. The core builds the link from the stored
 * place; this only says which place and which work.
 */
export function WhereToFind({ kind, title, creator, year, className = "text-accent hover:underline" }: { kind: Kind; title: string; creator?: string | null; year?: number | null; className?: string }) {
	const places = useQuery(findPlacesQuery);
	const navigate = useNavigate();
	const { toast } = useUiActions();
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const offered = placesFor(places.data?.places ?? [], kind);

	const items: MenuItem[] = [...offered.map((p) => ({ label: p.name, value: p.name })), ...(offered.length ? (["-"] as const) : []), { label: "Edit Places…", value: EDIT }];
	const pick = async (value: string) => {
		if (value === EDIT) {
			findJump.pending = true;
			return void navigate({ to: "/settings" });
		}
		try {
			const r = await api.openFindPlace({ place: value, title, creator: creator ?? null, year: year ?? null });
			if (!r.ok) toast(r.error, "error");
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
		}
	};

	return (
		<>
			<button type="button" className={className} aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
				Where to Find
			</button>
			{anchor && <Menu anchor={anchor} items={items} onPick={(v) => void pick(v)} onClose={() => setAnchor(null)} />}
		</>
	);
}
