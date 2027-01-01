// Lets Rain's BypassUploadLimit plugin put big files in YOUR Google Drive. Setup steps are in README.md here.
// Runs in your own Google account. With the permissions in appsscript.json it can only see files it made itself.
const FOLDER = "Discord uploads";

// Run this once from the editor to give permission and check that everything works.
function setup() {
  const url = newUpload_({ name: "test.txt", type: "text/plain", size: 2 });
  const res = UrlFetchApp.fetch(url, { method: "put", payload: Utilities.newBlob("ok", "text/plain") });
  const id = JSON.parse(res.getContentText()).id;
  share_(id);
  drive_("patch", "files/" + id, { trashed: true });
  console.log("All good! Now press Deploy > New deployment > Web app.");
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.action === "start") out = { uploadUrl: newUpload_(q) };
    else if (q.action === "finish") out = { link: share_(q.id) };
    else if (q.action === "check") out = { ok: true, folder: folder_().name };
    else out = { error: "Unknown request" };
  } catch (err) {
    out = { error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput("It works. Paste this page's address into Rain, and keep it private.");
}

// One request to Google Drive.
function drive_(method, path, body) {
  const res = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/" + path, {
    method: method,
    contentType: "application/json; charset=UTF-8",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error("Drive said " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || "{}");
}

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("folder");
  if (id) {
    try {
      const f = drive_("get", "files/" + id + "?fields=id,name,trashed");
      if (!f.trashed) return f;
    } catch (err) { /* deleted: make a new one */ }
  }
  const made = drive_("post", "files?fields=id,name", { name: FOLDER, mimeType: "application/vnd.google-apps.folder" });
  props.setProperty("folder", made.id);
  return made;
}

// Asks Drive for a one-time address that accepts exactly one file. The phone sends the file straight there.
function newUpload_(q) {
  const type = String(q.type || "application/octet-stream");
  const headers = { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "X-Upload-Content-Type": type };
  if (q.size > 0) headers["X-Upload-Content-Length"] = String(q.size);
  const res = UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "post",
    contentType: "application/json; charset=UTF-8",
    headers: headers,
    payload: JSON.stringify({ name: String(q.name || "upload").slice(0, 200), mimeType: type, parents: [folder_().id] }),
    muteHttpExceptions: true,
  });
  const h = res.getHeaders();
  const url = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !url) throw new Error("Drive said " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  return url;
}

// Only shares files that are in the uploads folder.
function share_(id) {
  if (!/^[\w-]+$/.test(String(id))) throw new Error("Bad file id");
  const file = drive_("get", "files/" + id + "?fields=id,parents");
  if ((file.parents || []).indexOf(folder_().id) < 0) throw new Error("That file isn't in the uploads folder");
  drive_("post", "files/" + id + "/permissions", { role: "reader", type: "anyone" });
  return "https://drive.google.com/file/d/" + file.id + "/view";
}
