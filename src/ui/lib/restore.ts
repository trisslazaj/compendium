// Restoring the library from a file (a JSON backup or an "Export everything" ZIP), shared by Import
// and Home's welcome. See docs/SPEC.md, "Restore".
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../rpc";
import { plural } from "./format";

/** The line after a restore: plain, and honest about covers still on their way after a JSON backup. */
export const restoredText = (r: { coversDownloading?: number }) =>
	r.coversDownloading ? `Restored. ${plural(r.coversDownloading, "cover")} downloading in the background.` : "Restored.";

/** Runs a restore and refreshes every view when it lands. `onDone` gets the sentence to show. */
export function useRestore(onDone: (text: string, ok: boolean) => void) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (path: string) => api.restoreBackup({ path }),
		onSuccess: (r) => {
			onDone(r.ok ? restoredText(r) : r.error, r.ok);
			if (r.ok) void qc.invalidateQueries();
		},
		onError: (e) => onDone(String(e), false),
	});
}
