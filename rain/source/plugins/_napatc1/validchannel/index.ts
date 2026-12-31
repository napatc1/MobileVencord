// ValidChannel - the channel version of ValidUser: fixes channel mentions that show as #unknown
// (usually threads/forum posts Discord hasn't loaded) by looking them up and redrawing the message.
// Long-press a message → "Fix #Channels".
import { findAssetId } from "@api/assets";
import { after, before } from "@api/patcher";
import { showToast } from "@api/ui/toasts";
import findInReactTree from "@lib/utils/findInReactTree";
import { findByPropsLazy, findByStoreNameLazy } from "@metro";
import { React } from "@metro/common";
import { definePlugin } from "@plugins";

const ActionSheet = findByPropsLazy("openLazy", "hideActionSheet");
const ActionSheetRowModule = findByPropsLazy("ActionSheetRow");
const Dispatcher = findByPropsLazy("dispatch", "subscribe");
const RestAPI = findByPropsLazy("get", "post", "del", "patch");
const ChannelStore = findByStoreNameLazy("ChannelStore");

const CHANNEL_REGEX = /<#(\d{17,20})>/g;
const THREAD_TYPES = new Set([10, 11, 12]);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function idsInText(text?: string): string[] {
    return text ? [...text.matchAll(CHANNEL_REGEX)].map(m => m[1]) : [];
}

function idsInComponents(list: any[]): string[] {
    const out: string[] = [];
    for (const c of Array.isArray(list) ? list : []) {
        if (!c) continue;
        if (typeof c.content === "string") out.push(...idsInText(c.content));
        if (Array.isArray(c.components)) out.push(...idsInComponents(c.components));
    }
    return out;
}

function unknownChannelIds(message: any): string[] {
    const ids: string[] = [...idsInText(message.content)];
    for (const e of message.embeds ?? []) {
        ids.push(...idsInText(e.rawTitle), ...idsInText(e.rawDescription));
        for (const f of e.fields ?? []) ids.push(...idsInText(f.rawName), ...idsInText(f.rawValue));
    }
    ids.push(...idsInComponents(message.components));
    for (const s of message.messageSnapshots ?? []) if (s?.message) ids.push(...idsInText(s.message.content));
    return [...new Set(ids)].filter(id => !ChannelStore.getChannel(id));
}

async function fetchChannel(id: string): Promise<"ok" | "no-access" | "error"> {
    try {
        const res = await RestAPI.get({ url: `/channels/${id}` });
        const ch = res?.body;
        if (!ch?.id) return "error";
        if (THREAD_TYPES.has(ch.type)) Dispatcher.dispatch({ type: "THREAD_CREATE", channel: ch, isNewlyCreated: false });
        else Dispatcher.dispatch({ type: "CHANNEL_CREATE", channel: ch });
        return ChannelStore.getChannel(id) ? "ok" : "error";
    } catch (e: any) {
        return e?.status === 403 || e?.status === 404 ? "no-access" : "error";
    }
}

async function refreshMessage(message: any) {
    const channelId = message.channelId ?? message.channel_id;
    if (!channelId || !message.id) return;
    // nudge the message so Discord redraws its mentions, then put the real content back
    Dispatcher.dispatch({ type: "MESSAGE_UPDATE", message: { id: message.id, channel_id: channelId, content: (message.content ?? "") + "\u200b" } });
    await sleep(110);
    Dispatcher.dispatch({ type: "MESSAGE_UPDATE", message: { id: message.id, channel_id: channelId, content: message.content ?? "" } });
}

async function fixChannels(message: any, ids: string[]) {
    let ok = 0, noAccess = 0;
    for (let i = 0; i < ids.length; i++) {
        const r = await fetchChannel(ids[i]);
        if (r === "ok") ok++;
        else if (r === "no-access") noAccess++;
        if (i < ids.length - 1) await sleep(ids.length > 10 ? 600 : 200);
    }
    if (ok) await refreshMessage(message);
    const parts = [`Fixed ${ok}/${ids.length}`];
    if (noAccess) parts.push(`${noAccess} you can't see (no access or deleted)`);
    showToast(parts.join(" · "), findAssetId("ic_channel_text"));
}

let unpatches: (() => void)[] = [];

export default definePlugin({
    name: "ValidChannel",
    description: "Fixes channel mentions that show as #unknown (threads/forum posts not loaded yet). Long-press a message → Fix #Channels.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "napatc1.validchannel",
    version: "1.0.0",
    start() {
        unpatches.push(before("openLazy", ActionSheet, ([comp, key, msg]: any[]) => {
            if (key !== "MessageLongPressActionSheet" || !msg?.message) return;
            const message = msg.message;
            const ids = unknownChannelIds(message);
            if (!ids.length) return;

            comp.then((instance: any) => {
                const unpatch = after("default", instance, (_: any, component: any) => {
                    React.useEffect(() => () => { unpatch(); }, []);
                    const groups: any[] = findInReactTree(component, (c: any) => Array.isArray(c) && c[0]?.type?.name === "ActionSheetRowGroup");
                    if (!groups?.length) return;
                    const { ActionSheetRow } = ActionSheetRowModule;
                    const button = React.createElement(ActionSheetRow, {
                        label: ids.length === 1 ? "Fix 1 #Channel" : `Fix ${ids.length} #Channels`,
                        icon: React.createElement(ActionSheetRow.Icon, { source: findAssetId("ic_channel_text") ?? findAssetId("ic_mention_24px") }),
                        onPress: () => {
                            ActionSheet.hideActionSheet();
                            fixChannels(message, ids);
                        },
                    });
                    for (const g of groups) {
                        const rows: any[] = findInReactTree(g, (c: any) => Array.isArray(c) && c.some((x: any) => x?.type?.name === "ActionSheetRow"));
                        if (rows) {
                            rows.unshift(button);
                            return;
                        }
                    }
                    groups.unshift(React.createElement(ActionSheetRow.Group, null, button));
                });
            }).catch((e: any) => console.error("[ValidChannel] action sheet patch failed:", e));
        }));
    },
    stop() {
        for (const u of unpatches) try { u(); } catch { }
        unpatches = [];
    },
});
