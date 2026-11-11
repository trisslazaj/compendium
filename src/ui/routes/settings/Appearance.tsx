import { useState } from "react";
import { Group, GroupRow, Heading } from "./parts";

type Theme = "dark" | "light";
const THEME_KEY = "compendium-theme";

export function storedTheme(): Theme {
	try {
		return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
	} catch {
		return "dark";
	}
}

/** Dark is the default; light is the "light" class on <html> (theme.css). Native controls follow via color-scheme. */
export function applyTheme(theme: Theme, remember = true) {
	const root = document.documentElement;
	root.classList.toggle("light", theme === "light");
	root.style.colorScheme = theme;
	if (remember) {
		try {
			localStorage.setItem(THEME_KEY, theme);
		} catch {
			// Private storage can refuse; the choice then lasts until the window closes.
		}
	}
}

// The router imports this module (through routes/Settings.tsx) at startup, so the remembered theme
// is on before the first paint of any page, not only once Settings opens.
if (typeof document !== "undefined") applyTheme(storedTheme(), false);

export function Appearance() {
	const [theme, setTheme] = useState<Theme>(() => (document.documentElement.classList.contains("light") ? "light" : "dark"));
	const pick = (t: Theme) => {
		setTheme(t);
		const go = () => applyTheme(t);
		// The whole window cross-fades between themes where view transitions exist.
		const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
		if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(go);
		else go();
	};
	return (
		<>
			<Heading first>Appearance</Heading>
			<Group>
				<GroupRow label="Theme">
					<div className="seg">
						{(["dark", "light"] as const).map((t) => (
							<button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)}>
								{t === "dark" ? "Dark" : "Light"}
							</button>
						))}
					</div>
				</GroupRow>
			</Group>
		</>
	);
}
