// Times Discord's own parts while the 20-second test runs: every event, every store (a part that keeps data),
// and the screen updates that follow. Everything is put back when the test ends.
import { findByProps } from "@metro";
import { FluxDispatcher } from "@metro/common";

const clock: () => number = (globalThis as any).nativePerformanceNow ?? (() => globalThis.performance?.now?.() ?? Date.now());
type Times = Record<string, { ms: number; n: number; }>;

let events: Times = {}, stores: Times = {}, screens: Times = {}, slice: Record<string, number> = {};
let undo: (() => void)[] = [];
let memory: any = null;

const stats = () => {
    try { return (globalThis as any).HermesInternal?.getInstrumentedStats?.() ?? null; } catch { return null; }
};
const add = (to: Times, key: string, ms: number) => {
    const t = to[key] ??= { ms: 0, n: 0 };
    t.ms += ms;
    t.n++;
};

/** Run fn and count only its own time: whatever runs inside it is counted separately. */
let inner = 0;
function measure<T>(fn: () => T, done: (ms: number) => void): T {
    const before = inner;
    inner = 0;
    const began = clock();
    try {
        return fn();
    } finally {
        const all = clock() - began;
        done(all - inner);
        inner = before + all;
    }
}
const note = (key: string, ms: number) => { slice[key] = (slice[key] ?? 0) + ms; };
const nameOf = (s: any): string => {
    try { return String(s?.getName?.() ?? "?"); } catch { return "?"; }
};

function replace(obj: any, name: string, make: (orig: Function) => Function) {
    const orig = obj?.[name];
    if (typeof orig !== "function") return;
    const own = Object.prototype.hasOwnProperty.call(obj, name);
    const mine = make(orig);
    try { obj[name] = mine; } catch { return; }
    undo.push(() => {
        if (obj[name] !== mine) return; // someone else changed it after us: leave it alone
        if (own) obj[name] = orig;
        else delete obj[name];
    });
}

export function startInside() {
    stopInside();
    events = {}; stores = {}; screens = {}; slice = {}; inner = 0;
    memory = stats();
    replace(FluxDispatcher, "_dispatch", orig => function (this: any, action: any, trace: any, ...rest: any[]) {
        if (typeof trace !== "function") return orig.call(this, action, trace, ...rest);
        const type = String(action?.type);
        return orig.call(this, action, (name: string, fn: () => any) => trace(name, () => measure(fn, ms => {
            add(events, type, ms);
            add(stores, name, ms);
            note(type, ms);
        })), ...rest);
    });
    const emitter: any = findByProps("batched", "emitReactOnce");
    for (const [name, set] of [["emitNonReactOnce", "changedStores"], ["emitReactOnce", "reactChangedStores"]]) {
        replace(emitter, name, orig => function (this: any, ...args: any[]) {
            const names: string[] = [];
            try { for (const s of this[set]) if (names.length < 3) names.push(nameOf(s)); } catch { }
            const key = names.join("+") || "other";
            return measure(() => orig.apply(this, args), ms => {
                add(screens, key, ms);
                note(`screen:${key}`, ms);
            });
        });
    }
}

export function stopInside() {
    for (const u of undo.splice(0)) u();
}

const top = (t: Times, max: number) => Object.entries(t).filter(([, v]) => v.ms >= 3).sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, max).map(([k, v]) => `${k} ${Math.round(v.ms)}ms/${v.n}x`).join(", ") || "none";

/** Discord's slowest parts since the last call. */
export function insideSlice(): string {
    const out = Object.entries(slice).filter(([, ms]) => ms >= 15).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([k, ms]) => `${k} ${Math.round(ms)}`).join(", ");
    slice = {};
    return out;
}

export function insideReport(): string[] {
    const sum = (t: Times) => Math.round(Object.values(t).reduce((n, v) => n + v.ms, 0));
    const lines = [
        `discord data ${sum(events)}ms: ${top(events, 10)}`,
        `discord stores: ${top(stores, 10)}`,
        `discord screen updates ${sum(screens)}ms: ${top(screens, 8)}`,
    ];
    const now = stats();
    if (now) {
        const diff = (k: string) => Number(now[k] ?? 0) - Number(memory?.[k] ?? 0);
        lines.push(`memory: ${Math.round(Number(now.js_allocatedBytes ?? 0) / 1048576)} of ${Math.round(Number(now.js_heapSize ?? 0) / 1048576)} MB, cleanups ${diff("js_numGCs")} taking ${Math.round(diff("js_gcTime") * 1000)}ms`);
    }
    return lines;
}
