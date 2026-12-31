// Lets Rain's BypassUploadLimit plugin put big files in YOUR Google Drive. Setup steps are in README.md here.
// Runs in your own Google account. It can only add files to one folder and share those files by link.
const FOLDER = "Discord uploads";

// Run this once from the editor to give permission and check that everything works.
function setup() {
  const url = newUpload_({ name: "test.txt", type: "text/plain", size: 2 });
  const res = UrlFetchApp.fetch(url, { method: "put", payload: Utilities.newBlob("ok", "text/plain") });
  const id = JSON.parse(res.getContentText()).id;
  share_(id);
  DriveApp.getFileById(id).setTrashed(true);
  console.log("All good! Now press Deploy > New deployment > Web app.");
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.action === "start") out = { uploadUrl: newUpload_(q) };
    else if (q.action === "finish") out = { link: share_(q.id) };
    else if (q.action === "check") out = { ok: true, folder: folder_().getName() };
    else out = { error: "Unknown request" };
  } catch (err) {
    out = { error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput("It works. Paste this page's address into Rain, and keep it private.");
}

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("folder");
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (err) { /* deleted: make a new one */ }
  }
  const made = DriveApp.createFolder(FOLDER);
  props.setProperty("folder", made.getId());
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
    payload: JSON.stringify({ name: String(q.name || "upload").slice(0, 200), mimeType: type, parents: [folder_().getId()] }),
    muteHttpExceptions: true,
  });
  const h = res.getHeaders();
  const url = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !url) throw new Error("Drive said " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  return url;
}

// Only shares files that are in the uploads folder, never anything else in your Drive.
function share_(id) {
  const file = DriveApp.getFileById(String(id));
  const mine = folder_().getId();
  let inside = false;
  for (const p = file.getParents(); p.hasNext();) if (p.next().getId() === mine) inside = true;
  if (!inside) throw new Error("That file isn't in the uploads folder");
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return "https://drive.google.com/file/d/" + file.getId() + "/view";
}
