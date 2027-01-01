// napatc1: videos picked from Photos come as "ph://..." addresses. React Native can't read those: it quietly hands over
// the video's preview PICTURE instead, so a small JPEG named .mov got uploaded. Discord first asks its native
// MediaManager for a real copy of the video, so do the same here (without re-encoding it).
import { NativeModules, Platform } from "react-native";

const uriOf = (file: any): string | undefined =>
    file?.item?.originalUri ?? file?.uri ?? file?.fileUri ?? file?.path ?? file?.sourceURL;

export const isVideoFile = (file: any) =>
    /^video\//i.test(file?.mimeType ?? file?.item?.mimeType ?? "") || /\.(mov|qt|mp4|m4v)$/i.test(file?.filename ?? file?.item?.filename ?? "");

const asPath = (r: any): string | null => {
    const p = typeof r === "string" ? r : r?.path ?? r?.uri;
    if (typeof p !== "string" || !p) return null;
    if (p.startsWith("/")) return `file://${p}`;
    return p.startsWith("file://") ? p : null;
};

/** The same upload, but pointing at a real file. Throws instead of letting a preview picture be sent as the video. */
export async function withRealFile(file: any): Promise<any> {
    const uri = uriOf(file);
    if (Platform.OS !== "ios" || !uri || uri.startsWith("file://") || uri.startsWith("/") || !isVideoFile(file)) return file;

    const media = (NativeModules as any).MediaManager;
    const isMov = !/\.(mp4|m4v)$/i.test(file?.filename ?? file?.item?.filename ?? "");
    const size = (v: any, fallback: number) => Number.isFinite(v) && v > 0 ? Math.round(v) : fallback;
    const problems: string[] = [];
    // what Discord itself passes, with "skip re-encoding" on. Every number is filled in: the native side needs real ones.
    const encodingConfig = {
        bitrateFloor: 300000, createHDR: false, frameRate: 30, keyFrameIntervalSeconds: 2, rotationDegrees: 0,
        skipVideoTranscode: true, targetBitrate: 12000000, targetWidth: size(file?.item?.width, 1920), targetHeight: size(file?.item?.height, 1080),
        useHEVC: false, hevcIsSupported: false, useTranscodedVideoForMovSources: false, transmuxLivePhotos: true, progressUpdateGranularity: 10,
    };
    const ways: [string, any][] = [
        ["compressVideo", { encodingConfig, isMov, skipVideoTranscode: true }],
        ["convertToVideoFilePath", {}],
    ];
    for (const [name, options] of ways) {
        if (typeof media?.[name] !== "function") continue;
        try {
            const path = asPath(await media[name](uri, options));
            if (path) return { filename: file.filename, mimeType: file.mimeType, item: { ...file.item, originalUri: path } };
            problems.push("no file came back");
        } catch (e: any) {
            problems.push(String(e?.message ?? e).slice(0, 80));
        }
    }
    throw new Error(`couldn't get the video from Photos (${problems.join("; ") || "not supported"})`);
}
