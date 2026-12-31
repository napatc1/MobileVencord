// napatc1: works out how long each plugin's code takes. Only measures while Battery Saver's 20-second test
// is running; the rest of the time it costs a single check.
// The build script gives every folder its own copy of the patcher (see scripts/build.mjs), so we know whose code runs.
import * as patcher from "@api/patcher";

let on = false;
let last = 0;
let stack: string[] = [];
let slice: Record<string, number> = {}; // since the last takeSlice()
let total: Record<string, number> = {};
let calls: Record<string, number> = {};
let searches: Record<string, number> = {};

const clock: () => number = (globalThis as any).nativePerformanceNow ?? (() => globalThis.performance?.now?.() ?? Date.now());

function charge() {
    const now = clock();
    const owner = stack[stack.length - 1];
    if (owner) {
        slice[owner] = (slice[owner] ?? 0) + now - last;
        total[owner] = (total[owner] ?? 0) + now - last;
    }
    last = now;
}

/** Run fn and count its time for owner ("" = Discord's own code, not counted). Time spent in nested calls goes to them. */
export function timed<T>(owner: string, fn: () => T): T {
    if (!on) return fn();
    charge();
    stack.push(owner);
    if (owner) calls[owner] = (calls[owner] ?? 0) + 1;
    const mine = stack;
    try {
        return fn();
    } finally {
        if (on && mine === stack) {
            charge();
            stack.pop();
        }
    }
}

export const isProfiling = () => on;

/** Called when something searches through all of Discord's files, which is slow. */
export function countSearch(what: string) {
    if (!on) return;
    const key = `${stack[stack.length - 1] || "?"}: ${what}`;
    searches[key] = (searches[key] ?? 0) + 1;
}

export function startProfile() {
    stack = [];
    slice = {};
    total = {};
    calls = {};
    searches = {};
    last = clock();
    on = true;
}

const top = (times: Record<string, number>, least: number, max: number) => Object.entries(times)
    .filter(([, ms]) => ms >= least).sort((a, b) => b[1] - a[1]).slice(0, max);

/** The slowest owners since the last call. */
export function takeSlice(): string {
    const out = top(slice, 4, 4).map(([o, ms]) => `${o} ${Math.round(ms)}`).join(", ");
    slice = {};
    return out;
}

export function stopProfile() {
    on = false;
    stack = [];
    return {
        times: top(total, 1, 15).map(([o, ms]) => `${o} ${Math.round(ms)}ms/${calls[o]}x`),
        searches: Object.entries(searches).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${n}x ${k}`),
    };
}

const wrap = (owner: string, cb: Function) => function (this: any, ...args: any[]) {
    return on ? timed(owner, () => cb.apply(this, args)) : cb.apply(this, args);
};

/** The patcher, with every callback's time counted for owner. */
export function patcherFor(owner: string): Pick<typeof patcher, "after" | "before" | "instead"> {
    const simple = (fn: any) => {
        const patch = (name: string, parent: any, cb: Function, once?: boolean) => fn(name, parent, wrap(owner, cb), once);
        return Object.assign(patch, { await: (name: string, parent: any, cb: Function, once?: boolean) => fn.await(name, parent, wrap(owner, cb), once) });
    };
    const inner = (cb: Function) => function (this: any, args: any[], orig: Function) {
        if (!on) return cb.call(this, args, orig);
        // the original function is Discord's own work, so don't count it for the plugin
        const discord = function (this: any, ...a: any[]) { return timed("", () => orig.apply(this, a)); };
        return timed(owner, () => cb.call(this, args, discord));
    };
    const instead = Object.assign(
        (name: string, parent: any, cb: any, once?: boolean) => patcher.instead(name, parent, inner(cb) as any, once),
        { await: (name: string, parent: any, cb: any, once?: boolean) => patcher.instead.await(name, parent, inner(cb) as any, once) },
    );
    return { after: simple(patcher.after), before: simple(patcher.before), instead } as any;
}

export const callbackFor = (owner: string, cb: any) => wrap(owner, cb) as any;
