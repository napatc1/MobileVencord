// Online status and typing updates arrive all the time, and each one makes Discord update the screen.
// This collects them and hands them over together, and waits a bit longer while Discord is busy.
// Nothing is thrown away except updates that a newer one already replaced.
import { intercept } from "@api/flux";
import { findByProps } from "@metro";
import { FluxDispatcher } from "@metro/common";

import { batterySettings } from "./storage";

const WAIT = 1500;
const CHECK = 60; // after WAIT, see if a short timer comes back on time
const MAX_TRIES = 4;

const presences = new Map<string, any>();
const typing = new Map<string, any>();
const ours = new WeakSet<object>();
let timer: any = null;
let off: (() => void) | null = null;
export const groupStats = { held: 0, sent: 0 };

const userOf = (u: any): string | undefined => u?.user?.id ?? u?.userId;
const presenceKey = (guildId: any, userId: any) => `${guildId ?? "@me"}:${userId}`;
const typingKey = (channelId: any, userId: any) => `${channelId}:${userId}`;

function send() {
    timer = null;
    const list: any[] = [];
    if (presences.size) list.push({ type: "PRESENCE_UPDATES", updates: [...presences.values()] });
    for (const t of typing.values()) list.push(t);
    presences.clear();
    typing.clear();
    if (!list.length) return;
    groupStats.sent += list.length;
    const all = () => {
        for (const e of list) {
            ours.add(e);
            try { FluxDispatcher.dispatch(e); } catch (err) { console.error("[Battery Saver] update failed", err); }
        }
    };
    const emitter: any = list.length > 1 ? findByProps("batched", "emitReactOnce") : null;
    if (typeof emitter?.batched === "function") emitter.batched(all);
    else all();
}

function later(tries = 0) {
    timer = setTimeout(() => {
        const began = Date.now();
        timer = setTimeout(() => {
            // the short timer came back late: Discord is busy with something else, so stay out of its way
            if (Date.now() - began > CHECK + 60 && tries < MAX_TRIES) later(tries + 1);
            else send();
        }, CHECK);
    }, tries ? 250 : WAIT);
}

function onEvent(e: any): false | undefined {
    switch (e.type) {
        case "PRESENCE_UPDATES": {
            if (ours.has(e) || !batterySettings.group || !Array.isArray(e.updates) || !e.updates.every(userOf)) return;
            for (const u of e.updates) {
                const key = presenceKey(u.guildId, userOf(u));
                presences.delete(key); // keep the newest one last
                presences.set(key, u);
            }
            break;
        }
        case "TYPING_START":
            if (ours.has(e) || !batterySettings.group || !e.channelId || !e.userId) return;
            typing.set(typingKey(e.channelId, e.userId), { ...e });
            break;
        case "TYPING_STOP":
            typing.delete(typingKey(e.channelId, e.userId));
            return;
        case "MESSAGE_CREATE":
            if (typing.size) typing.delete(typingKey(e.channelId, e.message?.author?.id));
            return;
        // these bring fresher statuses than the ones we're holding
        case "GUILD_MEMBER_LIST_UPDATE":
            if (presences.size) for (const op of e.ops ?? []) for (const i of op?.items ?? (op?.item ? [op.item] : []))
                if (i?.member?.user) presences.delete(presenceKey(e.guildId, i.member.user.id));
            return;
        case "PRESENCES_REPLACE":
        case "CONNECTION_OPEN":
        case "LOGOUT":
            presences.clear();
            if (e.type !== "PRESENCES_REPLACE") typing.clear();
            return;
        default:
            return;
    }
    groupStats.held++;
    if (timer == null) later();
    return false;
}

export function startGrouping() {
    off ??= intercept(onEvent);
}

export function stopGrouping() {
    off?.();
    off = null;
    if (timer != null) clearTimeout(timer);
    send();
}
