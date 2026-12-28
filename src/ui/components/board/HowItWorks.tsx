// "How it works": the six things worth knowing about the board, each shown rather than told.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { closeOverlay, reducedMotion } from "../../lib/motion";
import { Dialog } from "../Dialog";

/** One turn of every little scene. */
const LOOP = { dur: "3.6s", repeatCount: "indefinite" } as const;
const eased = (times: string) => ({ calcMode: "spline" as const, keySplines: Array(times.split(";").length - 1).fill(".4 0 .2 1").join(";") });

const Fade = ({ times, values = "0;0;1;1;0" }: { times: string; values?: string }) => <animate attributeName="opacity" values={values} keyTimes={times} {...LOOP} />;
const Move = ({ to, times }: { to: string; times: string }) => <animateTransform attributeName="transform" type="translate" values={to} keyTimes={times} {...LOOP} {...eased(times)} />;
const Line = ({ d, times, thread }: { d: string; times: string; thread?: boolean }) => (
	<path className={thread ? "line thread" : "line"} d={d.split(";")[0]}>
		<animate attributeName="d" values={d} keyTimes={times} {...LOOP} {...eased(times)} />
	</path>
);
const Card = ({ x, y, as = "card" }: { x: number; y: number; as?: "card" | "spot" | "held" }) => <rect className={as} x={x} y={y} width="22" height="32" rx="2.5" />;
const Pointer = (move: { to: string; times: string }) => (
	<g>
		<path className="hand" d="M0 0v13l3.6-3.2 2.3 5 2.2-1-2.3-4.9h4.7z" />
		<Move {...move} />
	</g>
);

const WAYS: { title: string; text: string; scene: ReactNode }[] = [
	{
		title: "Add what’s next",
		text: "Pull the dot under a cover. Pull it again to split.",
		scene: (
			<>
				<Card x={99} y={8} />
				<circle className="dot" cx="110" cy="47" r="3" />
				<Line d="M110 47C110 47 110 47 110 47;M110 47C110 47 110 47 110 47;M110 47C110 62 150 52 150 68;M110 47C110 62 150 52 150 68" times="0;.2;.55;1" />
				<g opacity="0">
					<Fade times="0;.5;.56;.94;1" />
					<Card x={139} y={71} as="spot" />
				</g>
				<Pointer to="112 48;112 48;152 70;152 70;112 48" times="0;.2;.55;.92;1" />
			</>
		),
	},
	{
		title: "Go off to the side",
		text: "Pull a dot from either side for something that goes with it. Neither one waits for the other.",
		scene: (
			<>
				<Card x={52} y={40} />
				<circle className="dot" cx="83" cy="56" r="3" />
				<Line thread d="M83 56C83 56 83 56 83 56;M83 56C83 56 83 56 83 56;M83 56C100 56 118 56 135 56;M83 56C100 56 118 56 135 56" times="0;.2;.55;1" />
				<g opacity="0">
					<Fade times="0;.5;.56;.94;1" />
					<Card x={140} y={40} as="spot" />
				</g>
				<Pointer to="85 57;85 57;137 57;137 57;85 57" times="0;.2;.55;.92;1" />
			</>
		),
	},
	{
		title: "Move a line",
		text: "Drag either end to another cover. Click a line to cut it or write on it.",
		scene: (
			<>
				<Card x={99} y={6} />
				<Card x={49} y={74} />
				<Card x={149} y={74} />
				<Line
					d="M110 44C110 58 60 54 60 70;M110 44C110 58 60 54 60 70;M110 44C110 66 112 62 112 74;M110 44C110 58 160 54 160 70;M110 44C110 58 160 54 160 70"
					times="0;.2;.38;.56;1"
				/>
				<Pointer to="62 68;62 68;114 74;162 68;162 68;62 68" times="0;.2;.38;.56;.92;1" />
			</>
		),
	},
	{
		title: "Bring several together",
		text: "Drag a box around them, then click the spot that appears. Or stack them into one.",
		scene: (
			<>
				<Card x={55} y={14} />
				<Card x={99} y={14} />
				<Card x={143} y={14} />
				<rect className="box" x="44" y="6" width="0" height="0" rx="2">
					<animate attributeName="width" values="0;0;132;132;132" keyTimes="0;.12;.42;.5;1" {...LOOP} />
					<animate attributeName="height" values="0;0;47;47;47" keyTimes="0;.12;.42;.5;1" {...LOOP} />
					<Fade values="1;1;0;0" times="0;.48;.54;1" />
				</rect>
				<g opacity="0">
					<Fade times="0;.5;.58;.94;1" />
					<path className="line" d="M66 50C66 64 110 56 110 71M110 50V71M154 50C154 64 110 56 110 71" />
					<Card x={99} y={74} as="spot" />
				</g>
				<Pointer to="44 6;44 6;176 53;114 88;114 88;44 6" times="0;.12;.42;.7;.94;1" />
			</>
		),
	},
	{
		title: "Name an area",
		text: "Put its name anywhere. Pull the corner to make it bigger, or the edge to make it wider.",
		scene: (
			<>
				<rect className="edge" x="70" y="36" width="80" height="64" rx="5" fill="none" />
				<Card x={84} y={52} />
				<Card x={114} y={52} />
				<g>
					<text>
						December
						<animate attributeName="font-size" values="13;13;13;21;21;13" keyTimes="0;.4;.52;.76;.94;1" {...LOOP} {...eased("0;.4;.52;.76;.94;1")} />
					</text>
					<Move to="72 30;72 30;8 24;8 24;8 24;72 30" times="0;.14;.4;.52;.94;1" />
				</g>
				<Pointer to="100 28;100 28;36 22;64 26;98 30;98 30;100 28" times="0;.14;.4;.52;.76;.94;1" />
			</>
		),
	},
	{
		title: "Use what you’ve saved",
		text: "Drag a cover up from Saved. It tells you where it’ll land.",
		scene: (
			<>
				<Card x={99} y={6} />
				<path className="edge" d="M0 86H220" />
				{[29, 59, 119, 149, 179].map((x) => (
					<Card key={x} x={x} y={94} />
				))}
				<path className="line" d="M110 44V50" opacity="0">
					<Fade times="0;.42;.5;.94;1" />
				</path>
				<g>
					<Card x={-11} y={0} as="held" />
					<Move to="100 94;100 94;110 52;110 52;100 94" times="0;.16;.5;.94;1" />
				</g>
				<Pointer to="104 100;104 100;114 66;114 66;104 100" times="0;.16;.5;.94;1" />
			</>
		),
	},
];

export function HowItWorks({ onClose }: { onClose: () => void }) {
	const ways = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		// Held still, each scene shows how it ends.
		if (reducedMotion())
			for (const scene of ways.current!.querySelectorAll("svg")) {
				scene.setCurrentTime(2.7);
				scene.pauseAnimations();
			}
	}, []);
	return (
		<Dialog
			title="How it works"
			width={760}
			onClose={onClose}
			footer={
				<button type="button" className="btn-primary" data-autofocus onClick={() => closeOverlay(onClose)}>
					Got it
				</button>
			}
		>
			<div className="bd-ways" ref={ways}>
				{WAYS.map((w) => (
					<div key={w.title}>
						<svg viewBox="0 0 220 112" aria-hidden="true">
							{w.scene}
						</svg>
						<b>{w.title}</b>
						<p>{w.text}</p>
					</div>
				))}
			</div>
			<p className="bd-more">
				Drop one cover on another to stack them, and click a stack to open it. The bar at the bottom adds titles, words, drawings and named areas anywhere on the board. Click anything
				for what else you can do with it. Move an area by its edge. Scroll to move around, pinch to zoom, and undo with ⌘Z.
			</p>
		</Dialog>
	);
}
