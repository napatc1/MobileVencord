// @ts-nocheck
// Lift Bottom Buttons: stops taps on the Quests / Shop / Nitro / Settings bar on your profile from getting lost,
// and can move that bar up away from the iPhone's swipe-home area.
import { findPressability, fixMissedTaps } from "./misstap.js";
import { scanning, startScan, stopScan } from "./scan.js";

export default function (vendetta) {
    return (() => {
      "use strict";
      let { metro, patcher, plugin } = vendetta;
      let { storage } = plugin;
      let { React: React, ReactNative: ReactNative } = metro.common;
      let { View: View, Text: Text, Pressable: Pressable } = ReactNative;
      let h = React.createElement;
      let COLORS = {
        text: "#E3E8F4",
        sub: "#8592AD",
        accent: "#3673CB",
        border: "#3A4150"
      };
      let safe = (fn, fb) => {
        try {
          let r = fn();
          return r === void 0 ? fb : r;
        } catch (e) {
          return fb;
        }
      };
      let lift = () => typeof storage.lift === "number" ? storage.lift : 0;
      let instant = () => storage.instant !== false;
      let status = {
        hook: "not started",
        draws: 0,
        taps: "not started",
        saved: 0,
        tree: ""
      };
      let typeName = (t) => typeof t === "string" ? t : t && (t.displayName || t.name || t.type && (t.type.displayName || t.type.name) || t.render && (t.render.displayName || t.render.name)) || "?";
      function describe(el, depth, out) {
        if (!el || typeof el !== "object" || depth > 4 || out.length > 40) return out;
        if (Array.isArray(el)) {
          el.forEach((c2) => describe(c2, depth, out));
          return out;
        }
        if (!el.props) return out;
        let fns = Object.keys(el.props).filter((k) => typeof el.props[k] === "function").join(",");
        out.push(`${"  ".repeat(depth)}${typeName(el.type)}${el.key != null ? "#" + el.key : ""}${fns ? " [" + fns + "]" : ""}`);
        describe(el.props.children, depth + 1, out);
        return out;
      }
      let unpatches = [];
      let tapFix = [];
      function hookTaps() {
        if (tapFix.length) return true;
        let P = safe(findPressability, null);
        if (!P) return false;
        tapFix = fixMissedTaps(P, patcher, instant, () => status.saved++);
        status.taps = "ok";
        return true;
      }
      function hook() {
        let mod = safe(() => metro.findByProps("useHasSettingsBadge"), null);
        let comp = mod && mod.default;
        if (!comp) {
          status.hook = "waiting: button bar not loaded yet";
          return false;
        }
        let key = typeof comp.type === "function" ? "type" : typeof comp.render === "function" ? "render" : null;
        let owner = key ? comp : mod;
        let prop = key || "default";
        unpatches.push(patcher.after(prop, owner, (args, res) => {
          if (!res) return res;
          status.draws++;
          if (!status.tree) status.tree = safe(() => describe(res, 0, []).join("\n"), "");
          let out = res;
          if (lift()) out = safe(() => React.cloneElement(out, {
            style: [
              out.props && out.props.style,
              {
                transform: [
                  {
                    translateY: -lift()
                  }
                ]
              }
            ]
          }), out);
          return out;
        }));
        status.hook = "ok";
        return true;
      }
      function Settings() {
        let [, force] = React.useReducer((x2) => x2 + 1, 0);
        let { ScrollView: ScrollView, Switch: Switch } = ReactNative;
        let box = React.useRef(null);
        let toast = (m) => safe(() => vendetta.ui.toasts.showToast(m));
        let button = (label, onPress, color) => h(Pressable, {
          onPress,
          style: { marginTop: 10, padding: 13, borderRadius: 12, backgroundColor: color || COLORS.accent, alignItems: "center" }
        }, h(Text, { style: { color: "#FFFFFF", fontWeight: "700" } }, label));
        let scan = () => {
          let ok = startScan({
            patcher, ReactNative, ref: box.current, seconds: 30,
            info: () => `hook ${status.hook}, draws ${status.draws}, fix ${instant() ? status.taps : "off"}, saved ${status.saved}, lift ${lift()}`,
            done: (text, taps) => {
              storage.scan = text;
              safe(() => metro.common.clipboard.setString(text));
              toast(`Scan done: ${taps} taps. Copied, paste it to Claude`);
            }
          });
          toast(ok ? "Scanning for 30s: go spam the buttons that don't work" : "A scan is already running");
          force();
        };
        return h(ScrollView, {
          style: {
            flex: 1
          },
          contentContainerStyle: {
            padding: 16,
            paddingBottom: 60
          }
        }, h(View, {
          ref: box,
          collapsable: false,
          style: { marginBottom: 20, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border }
        }, h(Text, { style: { color: COLORS.text, fontSize: 16, fontWeight: "700" } }, "Tap scan"),
        h(Text, { style: { color: COLORS.sub, fontSize: 13, lineHeight: 18, marginTop: 2 } },
          "Press Start, then go spam the buttons that don't work. After 30 seconds the result is copied by itself. It lists where you tapped and the names of those buttons, not your messages."),
        button(scanning() ? "Scanning..." : "Start 30-second scan", scan),
        storage.scan ? button("Copy last scan", () => { safe(() => metro.common.clipboard.setString(storage.scan)); toast("Copied - paste it to Claude"); }, COLORS.border) : null,
        storage.scan ? h(Text, { selectable: true, numberOfLines: 8, style: { color: COLORS.sub, fontSize: 11, marginTop: 10, fontFamily: "Menlo" } }, storage.scan) : null), h(View, {
          style: {
            flexDirection: "row",
            alignItems: "center",
            marginBottom: 16
          }
        }, h(View, {
          style: {
            flex: 1
          }
        }, h(Text, {
          style: {
            color: COLORS.text,
            fontSize: 16,
            fontWeight: "700"
          }
        }, "Fix missed taps"), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 13,
            marginTop: 2
          }
        }, "Discord can wrongly think your finger left a button and ignore the tap, mostly on the bar at the bottom of your profile. This stops that.")), h(Switch, {
          value: instant(),
          onValueChange: (v2) => {
            storage.instant = v2;
            force();
          }
        })), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 14,
            lineHeight: 20,
            marginBottom: 12
          }
        }, "Move the bar up (optional). Close and reopen your profile screen to see changes."), h(View, {
          style: {
            flexDirection: "row",
            flexWrap: "wrap"
          }
        }, [
          0,
          16,
          28,
          40,
          56
        ].map((n) => h(Pressable, {
          key: n,
          onPress: () => {
            storage.lift = n;
            force();
          },
          style: {
            paddingVertical: 10,
            paddingHorizontal: 16,
            borderRadius: 12,
            marginRight: 8,
            marginBottom: 8,
            backgroundColor: lift() === n ? COLORS.accent : COLORS.border
          }
        }, h(Text, {
          style: {
            color: "#FFFFFF",
            fontWeight: "700"
          }
        }, n === 0 ? "Off" : `${n}`)))), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 12,
            marginTop: 12
          }
        }, `missed-tap fix: ${status.taps} \xB7 taps saved: ${status.saved} \xB7 bar: ${status.hook}`), h(Pressable, {
          onPress: () => {
            safe(() => metro.common.clipboard.setString(`hook ${status.hook}, draws ${status.draws}, taps ${status.taps}, saved ${status.saved}
${status.tree}`));
            safe(() => vendetta.ui.toasts.showToast("Copied - paste it to Claude"));
          },
          style: {
            marginTop: 12,
            padding: 12,
            borderRadius: 12,
            backgroundColor: COLORS.accent,
            alignItems: "center"
          }
        }, h(Text, {
          style: {
            color: "#FFFFFF",
            fontWeight: "700"
          }
        }, "Copy report")), status.tree ? h(Text, {
          selectable: true,
          style: {
            color: COLORS.sub,
            fontSize: 11,
            marginTop: 12,
            fontFamily: "Menlo"
          }
        }, status.tree) : null);
      }
      let timer2 = null, stopped = false;
      return {
        onLoad() {
          stopped = false;
          let tries = 0, barDone = false;
          let loop = () => {
            if (stopped) return;
            if (!barDone) barDone = safe(hook, false);
            if (safe(hookTaps, false) && barDone) return;
            if (++tries < 60) timer2 = setTimeout(loop, 1e3);
          };
          loop();
        },
        onUnload() {
          stopped = true;
          stopScan();
          if (timer2) clearTimeout(timer2);
          tapFix.splice(0).forEach((u) => safe(u));
          unpatches.splice(0).forEach((u) => safe(u));
        },
        settings: Settings
      };
    })();
}
