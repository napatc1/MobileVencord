// @ts-nocheck
// Tap scanner: for a few seconds, writes down every touch and what became of it, so we can see why a button ignores taps.
// It only listens. React Native reports each raw touch (also cancelled ones) on RawEventEmitter.
let active = null;
const safe = (fn, fb) => { try { const r = fn(); return r === undefined ? fb : r; } catch { return fb; } };

/** Looks through files Discord has already opened. Never opens new ones. */
function findLoaded(test) {
  const mods = window.modules;
  for (const id in mods) {
    const m = mods[id];
    if (!m || !m.isInitialized || m.hasError) continue;
    const e = safe(() => m.publicModule.exports, null);
    if (!e || (typeof e !== "object" && typeof e !== "function")) continue;
    const hit = safe(() => test(e), null);
    if (hit) return hit;
  }
  return null;
}
const ownValue = (e, k) => { const d = Object.getOwnPropertyDescriptor(e, k); return d && ("value" in d ? d.value : undefined); };

/** From any drawn view, get to the top of the screen tree. */
function rootOf(ref) {
  if (!ref) return null;
  const keys = [...Object.getOwnPropertyNames(ref), ...Object.getOwnPropertySymbols(ref)];
  for (const k of keys) {
    let f = safe(() => ref[k], null);
    if (!f || typeof f !== "object" || !("return" in f) || !("memoizedProps" in f)) continue;
    while (f.return) f = f.return;
    return f.stateNode && f.stateNode.current ? f.stateNode : null;
  }
  return null;
}

const tagOf = (f) => { const s = f.stateNode; return s && ((s.canonical && s.canonical.nativeTag) || s._nativeTag); };
function fiberByTag(root, tag) {
  if (!root || tag == null) return null;
  const top = root.current;
  let f = top, steps = 0;
  while (f && steps++ < 60000) {
    if (typeof f.type === "string" && tagOf(f) === tag) return f;
    if (f.child) { f = f.child; continue; }
    while (f && f !== top && !f.sibling) f = f.return;
    if (!f || f === top) return null;
    f = f.sibling;
  }
  return null;
}

const nameOf = (t) => typeof t === "string" ? t : t && (t.displayName || t.name || (t.type && nameOf(t.type)) || (t.render && (t.render.displayName || t.render.name))) || "";
function describe(f) {
  const out = [];
  let label = "";
  for (let i = 0; f && i < 60 && out.length < 9; i++, f = f.return) {
    const p = f.memoizedProps;
    const n = nameOf(f.type);
    const marks = [];
    if (p && typeof p === "object") {
      if (!label && typeof p.accessibilityLabel === "string") label = p.accessibilityLabel.slice(0, 24);
      if (typeof p.onPress === "function") marks.push("press");
      if (p.gesture) marks.push("gesture");
      if (p.disabled) marks.push("disabled");
      if (p.pointerEvents && p.pointerEvents !== "auto") marks.push("pe=" + p.pointerEvents);
    }
    if ((n && !/^(RCT|View$|Text$|Context|Provider|anonymous|_c)/.test(n)) || marks.length) out.push((n || "?").slice(0, 30) + (marks.length ? `(${marks.join(",")})` : ""));
  }
  return (label ? `"${label}" ` : "") + out.join(" < ");
}

export const scanning = () => !!active;
/** Called by the plugin when it opens a button itself. */
export const noteOpened = () => { if (active) active.note("LIFT-OPENED"); };

export function startScan({ patcher, ReactNative, ref, seconds, info, done }) {
  if (active) return false;
  const emitter = findLoaded((e) => "RawEventEmitter" in e ? e.RawEventEmitter : typeof safe(() => ownValue(e, "default").addListener) === "function" && safe(() => ownValue(e, "default").constructor.name) === "RawEventEmitter" ? e.default : null);
  const Press = findLoaded((e) => { const d = ownValue(e, "default"); return d && d.prototype && typeof d.prototype._receiveSignal === "function" ? d : null; });
  const root = safe(() => rootOf(ref), null);
  const { height, width } = ReactNative.Dimensions.get("window");
  const began = Date.now();
  const taps = [], subs = [];
  let cur = null, fastest = Infinity, slowest = 0, lastBeat = Date.now();
  const now = () => globalThis.performance && performance.now ? performance.now() : Date.now();
  const note = (what) => { if (cur && Date.now() - cur.at < 1500 && cur.what.length < 14) cur.what.push(`+${Date.now() - cur.at} ${what}`); };

  function onRaw(ev) {
    const type = ev && ev.eventName, e = ev && ev.nativeEvent;
    if (!type || !e) return;
    if (/^topTouch(Start|End|Cancel)$/.test(type)) {
      const t = (e.changedTouches && e.changedTouches[0]) || e;
      if (type === "topTouchStart") {
        const ts = Number(t.timestamp || e.timestamp);
        const wait = ts ? now() - ts : NaN;
        if (wait < fastest) fastest = wait;
        cur = { at: Date.now(), x: t.pageX, y: t.pageY, wait, what: [], end: "no end seen", under: "" };
        if (taps.length < 60) taps.push(cur);
        cur.under = safe(() => describe(fiberByTag(root, t.target != null ? t.target : e.target)), "") || "?";
      } else if (cur) {
        cur.end = (type === "topTouchEnd" ? "lifted" : "CANCELLED") + ` after ${Date.now() - cur.at}ms`;
        const dx = Math.abs(t.pageX - cur.x), dy = Math.abs(t.pageY - cur.y);
        if (dx + dy > 3) cur.end += ` moved ${Math.round(dx)},${Math.round(dy)}`;
      }
    } else if (/gesture/i.test(type)) note(`${type.replace(/^(top|on)/, "")} ${e.oldState != null ? e.oldState + ">" : ""}${e.state != null ? e.state : ""}`);
  }
  if (emitter) subs.push(safe(() => { const s = emitter.addListener("*", onRaw); return () => s.remove(); }, null));
  if (Press) subs.push(patcher.before("_receiveSignal", Press.prototype, function (args) {
    safe(() => note(`${String(args[0]).replace("RESPONDER_", "")}${this && this._config && this._config.disabled ? " (disabled)" : ""}`));
  }));
  ["onGestureHandlerStateChange"].forEach((n) => subs.push(safe(() => {
    const s = ReactNative.DeviceEventEmitter.addListener(n, (e) => note(`gesture#${e.handlerTag} ${e.oldState}>${e.state}`));
    return () => s.remove();
  }, null)));

  // how long Discord's code was stuck, since a stuck app can't react to taps
  const beat = setInterval(() => { const n = Date.now(); slowest = Math.max(slowest, n - lastBeat - 50); lastBeat = n; }, 50);
  const end = setTimeout(() => stop(true), seconds * 1000);
  function stop(finished) {
    if (!active) return;
    active = null;
    clearInterval(beat);
    clearTimeout(end);
    subs.forEach((u) => u && safe(u));
    if (!finished) return;
    const lines = taps.map((t, i) => `${i + 1}. ${((t.at - began) / 1000).toFixed(1)}s x${Math.round(t.x)} up${Math.round(height - t.y)} ${t.end}${t.wait - fastest > 60 ? ` LATE ${Math.round(t.wait - fastest)}ms` : ""} [${t.what.join(", ") || "nothing reacted"}] ${t.under}`);
    // same button again: don't repeat its whole description
    let prev = "";
    const short = lines.map((l, i) => { const u = taps[i].under, r = u === prev ? l.slice(0, l.length - u.length) + "same" : l; prev = u; return r; });
    done([
      `Tap scan ${seconds}s · ${taps.length} taps · ${taps.filter((t) => t.end.startsWith("CANCELLED")).length} cancelled · screen ${Math.round(width)}x${Math.round(height)} · longest stuck ${Math.max(0, Math.round(slowest))}ms`,
      `hooks: touches ${emitter ? "ok" : "MISSING"}, buttons ${Press ? "ok" : "MISSING"}, names ${root ? "ok" : "MISSING"} · ${info()}`,
      ...short,
    ].join("\n"), taps.length);
  }
  active = { note, stop };
  return true;
}
export const stopScan = () => { if (active) active.stop(false); };
