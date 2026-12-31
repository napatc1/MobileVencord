/*
 * Phone Pings - sends the notification from Discord's main process, because the Discord window itself
 * isn't allowed to contact other websites.
 */

import type { IpcMainInvokeEvent } from "electron";

export async function push(_: IpcMainInvokeEvent, server: string, body: Record<string, string>): Promise<{ ok: boolean; error?: string; }> {
    try {
        const url = new URL(server);
        if (url.protocol !== "https:") return { ok: false, error: "The Bark link must start with https://" };
        const res = await fetch(`${url.origin}/push`, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) return { ok: true };
        const text = (await res.text()).slice(0, 200);
        return { ok: false, error: `Bark said ${res.status}: ${text}` };
    } catch (e) {
        return { ok: false, error: String((e as Error)?.message ?? e) };
    }
}

/** One line in the app's log whenever the phone opens or closes Discord, to check that part works. */
export function note(_: IpcMainInvokeEvent, text: string) {
    console.log(`[PhonePings] ${new Date().toLocaleTimeString("en-GB")} ${String(text).slice(0, 200)}`);
}
