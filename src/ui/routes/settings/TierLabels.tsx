import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import { libraryMetaQuery } from "../../lib/kinds";
import { Stars } from "../../components/Stars";
import { ErrorText, Group, GroupRow, Heading, InlineField, useSaveSetting } from "./parts";

/** How each rating reads across the app. Each label saves on its own when you leave the field. */
export function TierLabels() {
	const meta = useQuery(libraryMetaQuery);
	const save = useSaveSetting();
	const [error, setError] = useState<string | null>(null);
	const tiers = [...(meta.data?.tiers ?? [])].sort((a, b) => b.rating - a.rating);

	const relabel = (rating: number) => async (label: string) => {
		const err = await save(() => api.saveTiers({ tiers: tiers.map((t) => (t.rating === rating ? { ...t, label } : t)) }));
		setError(err);
		return err;
	};

	return (
		<>
			<Heading hint="How each rating reads across the app.">Tier Labels</Heading>
			<Group>
				{tiers.map((t) => (
					<GroupRow
						key={t.rating}
						label={
							<span className="tracking-[0.03em] text-accent">
								<Stars rating={t.rating} />
							</span>
						}
					>
						<InlineField
							value={t.label}
							onCommit={relabel(t.rating)}
							maxLength={80}
							aria-label={`Label for ${t.rating / 2} stars`}
							className="serif flex-1 text-[14px] italic"
						/>
					</GroupRow>
				))}
			</Group>
			{error && <ErrorText>{error}</ErrorText>}
		</>
	);
}
