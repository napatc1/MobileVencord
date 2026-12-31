// napatc1: remembers which of Discord's files are loaded, and tells plugins the moment one they need loads.
// Without this, plugins have to search through every file again and again.
import type { Metro } from "@metro/types";

type Test = string | string[] | RegExp;
type Listener = (path: string, exports: any) => void;

const loaded = new Map<string, Metro.ModuleID>();
const listeners = new Set<{ matches: (path: string) => boolean; cb: Listener; }>();

const exportsOf = (id: Metro.ModuleID) => {
    const m = window.modules[id];
    return m?.isInitialized && !m.hasError ? m.publicModule.exports : null;
};

/** Called by Rain's module loader when one of Discord's files has finished loading. */
export function pathLoaded(path: string, id: Metro.ModuleID) {
    loaded.set(path, id);
    if (!listeners.size) return;
    for (const l of [...listeners]) {
        if (!l.matches(path)) continue;
        try {
            l.cb(path, exportsOf(id));
        } catch (e) {
            console.error("[napatc1] file listener failed:", path, e);
        }
    }
}

/** Exports of a Discord file, or null if it isn't loaded yet. Never loads anything. */
export function exportsByPath(path: string): any {
    const id = loaded.get(path);
    return id === undefined ? null : exportsOf(id);
}

/** Run cb each time a matching file loads from now on. Returns a function that stops it. */
export function onPathLoaded(test: Test, cb: Listener): () => void {
    const set = typeof test === "string" ? new Set([test]) : Array.isArray(test) ? new Set(test) : null;
    const entry = { matches: set ? (p: string) => set.has(p) : (p: string) => (test as RegExp).test(p), cb };
    listeners.add(entry);
    return () => void listeners.delete(entry);
}
