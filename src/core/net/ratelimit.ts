// One RateLimiter per source (see docs/SPEC.md, "Rate limits"): a token bucket, an optional cap on
// requests in flight and an optional daily cap, in front of a FIFO queue where interactive jobs
// (typing in search, opening a page) go before background work (import matching).

export type Priority = "interactive" | "background";

export interface RateLimiterOpts {
	/** Tokens added per second. */
	perSecond: number;
	/** Bucket size: how many requests may go out back to back. */
	burst: number;
	/** Most jobs running at once. Unlimited when unset. */
	concurrency?: number;
	/** Most jobs per calendar day (UTC). Unlimited when unset. */
	perDay?: number;
	/** Milliseconds clock, injectable for tests. */
	now?: () => number;
	/** Called with the new queue length whenever it changes. */
	onQueue?: (queued: number) => void;
}

/** The source's daily cap is used up; the job was never started. */
export class DailyLimitError extends Error {
	constructor() {
		super("Daily request limit reached.");
		this.name = "DailyLimitError";
	}
}

const abortError = () => new DOMException("The operation was aborted.", "AbortError");

interface Job {
	run: () => void;
	reject: (e: unknown) => void;
	cleanup: () => void;
}

export class RateLimiter {
	private tokens: number;
	private lastRefill: number;
	private running = 0;
	private readonly interactive: Job[] = [];
	private readonly background: Job[] = [];
	private timer: ReturnType<typeof setTimeout> | null = null;
	private day = "";
	private dayCount = 0;
	private readonly now: () => number;

	private readonly opts: RateLimiterOpts;

	constructor(opts: RateLimiterOpts) {
		// A zero or missing rate would stall the queue forever; treat it as very slow instead.
		this.opts = { ...opts, perSecond: opts.perSecond > 0 ? opts.perSecond : 0.1 };
		this.now = opts.now ?? Date.now;
		this.tokens = Math.max(1, opts.burst);
		this.lastRefill = this.now();
	}

	get queued(): number {
		return this.interactive.length + this.background.length;
	}

	get inFlight(): number {
		return this.running;
	}

	/**
	 * Runs fn when a token is free. An aborted signal removes a waiting job from the queue without
	 * spending a token; once started, fn is responsible for honouring the signal itself.
	 */
	schedule<T>(fn: () => Promise<T>, o: { signal?: AbortSignal; priority?: Priority } = {}): Promise<T> {
		const { signal } = o;
		if (signal?.aborted) return Promise.reject(abortError());
		return new Promise<T>((resolve, reject) => {
			const queue = o.priority === "background" ? this.background : this.interactive;
			const onAbort = () => {
				const i = queue.indexOf(job);
				if (i === -1) return; // already started
				queue.splice(i, 1);
				this.emit();
				reject(abortError());
			};
			const job: Job = {
				run: () => {
					this.running++;
					let p: Promise<T>;
					try {
						p = fn();
					} catch (e) {
						p = Promise.reject(e); // a job that throws before its first await
					}
					p.then(resolve, reject)
						.finally(() => {
							this.running--;
							this.pump();
						});
				},
				reject,
				cleanup: () => signal?.removeEventListener("abort", onAbort),
			};
			signal?.addEventListener("abort", onAbort, { once: true });
			queue.push(job);
			this.emit();
			this.pump();
		});
	}

	private emit() {
		this.opts.onQueue?.(this.queued);
	}

	private refill() {
		const t = this.now();
		const elapsed = Math.max(0, t - this.lastRefill);
		this.tokens = Math.min(Math.max(1, this.opts.burst), this.tokens + (elapsed * this.opts.perSecond) / 1000);
		this.lastRefill = t;
	}

	private pump() {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		while (this.queued > 0) {
			if (this.opts.concurrency !== undefined && this.running >= this.opts.concurrency) return; // a finishing job pumps again
			if (this.opts.perDay !== undefined) {
				const today = new Date(this.now()).toISOString().slice(0, 10);
				if (today !== this.day) {
					this.day = today;
					this.dayCount = 0;
				}
				if (this.dayCount >= this.opts.perDay) {
					// Nothing more can go out today: fail everything waiting rather than hang.
					for (const job of [...this.interactive.splice(0), ...this.background.splice(0)]) {
						job.cleanup();
						job.reject(new DailyLimitError());
					}
					this.emit();
					return;
				}
			}
			this.refill();
			if (this.tokens < 1) {
				const wait = Math.ceil(((1 - this.tokens) * 1000) / this.opts.perSecond);
				this.timer = setTimeout(() => {
					this.timer = null;
					this.pump();
				}, Math.max(1, wait));
				return;
			}
			const job = (this.interactive.length ? this.interactive : this.background).shift()!;
			this.tokens -= 1;
			this.dayCount++;
			job.cleanup();
			this.emit();
			job.run();
		}
	}
}
