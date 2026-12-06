// What the pointer or the keyboard is on, for something elsewhere on the page that follows it: the
// tier a row of Tiers' scale is for, the year a bar of Stats' chart is for. Both feed the wave at
// the top of their page (components/Wave.tsx). It's kept outside React state so that moving along
// the rows or the bars redraws the wave and nothing else.

export interface Peek<T> {
	get(): T | null;
	set(on: T | null): void;
	subscribe(tell: () => void): () => void;
}

export function createPeek<T>(): Peek<T> {
	let on: T | null = null;
	const listeners = new Set<() => void>();
	return {
		get: () => on,
		set(next) {
			if (next === on) return;
			on = next;
			for (const tell of listeners) tell();
		},
		subscribe(tell) {
			listeners.add(tell);
			return () => {
				listeners.delete(tell);
			};
		},
	};
}

/** The tier under the pointer on Tiers, by its id. */
export const tierPeek = createPeek<string>();
/** The year under the pointer on Stats. */
export const yearPeek = createPeek<number>();
