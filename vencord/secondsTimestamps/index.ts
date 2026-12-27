/*
 * Seconds Timestamps - a Vencord user plugin
 * Adds seconds to the time next to every message: "1:57 PM" -> "1:57:32 PM",
 * "Today at 1:57 PM" -> "Today at 1:57:32 PM". Works by reading each message's exact send time
 * (Discord's <time datetime="..."> element), so it keeps working across Discord updates.
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";

const settings = definePluginSettings({
    hour24: {
        type: OptionType.BOOLEAN,
        description: "Use 24-hour time (13:57:32 instead of 1:57:32 PM)",
        default: false,
    },
});

// a clock time like 1:57, 01:57 PM or 13:57 - but not one that already has seconds
const CLOCK = /\b\d{1,2}[:.]\d{2}(?![:.]\d)(\s?[AaPp]\.?[Mm]\.?)?/;
const SELECTOR = 'time[id^="message-timestamp-"]';

function withSeconds(d: Date) {
    return d.toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        hour12: !settings.store.hour24,
    });
}

function fix(el: Element) {
    const iso = el.getAttribute("datetime");
    if (!iso) return;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return;
    const time = withSeconds(d);
    // change only the text that shows the clock time; leave "Today at", separators etc. alone
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.nodeValue ?? "";
        if (text.includes(time)) return; // already done
        if (CLOCK.test(text)) {
            n.nodeValue = text.replace(CLOCK, time);
            return;
        }
    }
}

let observer: MutationObserver | null = null;
let queued = new Set<Element>();
let frame = 0;

function flush() {
    frame = 0;
    const els = queued;
    queued = new Set();
    els.forEach(fix);
}

function queue(el: Element) {
    queued.add(el);
    if (!frame) frame = requestAnimationFrame(flush);
}

export default definePlugin({
    name: "SecondsTimestamps",
    description: "Shows seconds in message times (1:57:32 PM).",
    authors: [{ name: "napatc1", id: 0n }],
    settings,

    start() {
        document.querySelectorAll(SELECTOR).forEach(queue);
        observer = new MutationObserver(muts => {
            for (const m of muts) {
                const target = m.target instanceof Element ? m.target : m.target.parentElement;
                // Discord redrew a timestamp's text: put the seconds back
                const own = target?.closest?.(SELECTOR);
                if (own) queue(own);
                m.addedNodes.forEach(n => {
                    if (!(n instanceof Element)) return;
                    if (n.matches(SELECTOR)) queue(n);
                    n.querySelectorAll(SELECTOR).forEach(queue);
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    },

    stop() {
        observer?.disconnect();
        observer = null;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        // put Discord's own times back
        document.querySelectorAll(SELECTOR).forEach(el => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                n.nodeValue = (n.nodeValue ?? "").replace(/(\d{1,2}[:.]\d{2})[:.]\d{2}/, "$1");
            }
        });
    },
});
