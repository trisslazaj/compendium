import { Aliases } from "./settings/Aliases";
import { Appearance } from "./settings/Appearance";
import { CommandBar } from "./settings/CommandBar";
import { AboutSection, DataSection } from "./settings/Data";
import { FindPlaces } from "./settings/FindPlaces";
import { MediumGroups } from "./settings/Groups";
import { MediaKinds } from "./settings/Kinds";
import { PalettePrefixes } from "./settings/Prefixes";
import { Sources } from "./settings/Sources";
import { StartAgain } from "./settings/StartAgain";
import { TierLabels } from "./settings/TierLabels";

// Settings, laid out like macOS System Settings: headed groups of rows, edited in place. Each
// section lives in its own file under settings/. Importing Appearance applies the remembered theme
// at startup (the router imports this module before the first paint).

export { applyTheme } from "./settings/Appearance";

export function SettingsPage() {
	return (
		<div className="max-w-[700px] px-9 pb-16 pt-7">
			<h1 className="serif text-[28px] font-semibold leading-tight">Settings</h1>
			<Appearance />
			<Sources />
			<TierLabels />
			<MediaKinds />
			<MediumGroups />
			<CommandBar />
			<PalettePrefixes />
			<Aliases />
			<FindPlaces />
			<StartAgain />
			<DataSection />
			<AboutSection />
		</div>
	);
}
