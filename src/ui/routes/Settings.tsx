import { Link } from "@tanstack/react-router";
import { Aliases } from "./settings/Aliases";
import { Appearance } from "./settings/Appearance";
import { CommandBar } from "./settings/CommandBar";
import { AboutSection } from "./settings/About";
import { DataSection } from "./settings/Data";
import { FindPlaces } from "./settings/FindPlaces";
import { MediumGroups } from "./settings/Groups";
import { MediaKinds } from "./settings/Kinds";
import { Group } from "./settings/parts";
import { PalettePrefixes } from "./settings/Prefixes";
import { Sources } from "./settings/Sources";
import { StartAgain } from "./settings/StartAgain";
import { TierLabels } from "./settings/TierLabels";

// Settings, laid out like macOS System Settings: headed groups of rows, edited in place. The
// editors you rarely open (tier labels, groups, kinds, prefixes, abbreviations, where to find,
// presets) are folded into rows of one group, each with a count. Each section lives in its own file under settings/. Importing
// Appearance applies the remembered theme at startup (the router imports this module before the
// first paint).

export { applyTheme } from "./settings/Appearance";

export function SettingsPage() {
	return (
		<div className="page">
			<div className="measure">
				<Appearance />
				<Sources />
				<CommandBar />
				<Group className="mt-10">
					<TierLabels />
					<MediumGroups />
					<MediaKinds />
					<PalettePrefixes />
					<Aliases />
					<FindPlaces />
					<StartAgain />
				</Group>
				<Link className="thread-link" to="/import">Import a library ↗</Link>
				<DataSection />
				<AboutSection />
			</div>
		</div>
	);
}
