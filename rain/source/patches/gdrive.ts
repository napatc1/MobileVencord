// napatc1: uploads to the user's own Google Drive through a small script in their Google account (google-drive/ in the repo).
import { logger } from "@lib/utils/logger";

export const isDriveScript = (url: string) => /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(url.trim());

async function ask(script: string, body: Record<string, unknown>): Promise<any> {
    const res = await fetch(script.trim(), { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) });
    const text = await res.text();
    let json: any;
    try {
        json = JSON.parse(text);
    } catch {
        throw new Error(/accounts\.google|sign in/i.test(text) ? "set \"Who has access\" to Anyone and deploy again" : `Google answered with an error (${res.status})`);
    }
    if (json.error) throw new Error(json.error);
    return json;
}

/** Sends the file itself. fetch() can't send a file from disk without wrapping it, XMLHttpRequest can. */
function putFile(url: string, uri: string, type: string): Promise<any> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", url);
        xhr.setRequestHeader("Content-Type", type);
        xhr.onload = () => {
            if (xhr.status !== 200 && xhr.status !== 201) return reject(new Error(/storageQuota/i.test(xhr.responseText) ? "your Google Drive is full" : `Drive said ${xhr.status}`));
            try {
                resolve(JSON.parse(xhr.responseText));
            } catch (e) {
                reject(e);
            }
        };
        xhr.onerror = xhr.ontimeout = () => reject(new Error("the connection was lost"));
        xhr.send({ uri } as any);
    });
}

export async function checkDrive(script: string): Promise<string> {
    if (!isDriveScript(script)) throw new Error("that isn't a Web app URL (it should end in /exec)");
    return (await ask(script, { action: "check" })).folder;
}

/** Throws with a readable reason if it doesn't work. */
export async function uploadToDrive(file: any, script: string): Promise<string> {
    if (!isDriveScript(script)) throw new Error("add your Google Drive link in the plugin's settings first");
    const uri: string | undefined = file?.item?.originalUri ?? file?.uri ?? file?.fileUri ?? file?.path ?? file?.sourceURL;
    if (!uri) throw new Error("couldn't find the file");
    const type = file.mimeType ?? "application/octet-stream";
    // no size here: Discord's number can be from before iOS converts the file, and Drive rejects a wrong one
    const { uploadUrl } = await ask(script, { action: "start", name: file.filename ?? "upload", type });
    if (!/^https:\/\/www\.googleapis\.com\//.test(uploadUrl ?? "")) throw new Error("Google gave no upload address");
    const { id } = await putFile(uploadUrl, uri, type);
    const { link } = await ask(script, { action: "finish", id });
    logger.info("[Uploader/Drive] Uploaded");
    return link;
}
