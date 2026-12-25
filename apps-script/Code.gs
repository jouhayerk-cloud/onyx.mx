/**
 * Onyx.mx Media-Only Backend Script v4.2 (UPDATED FOR AI BATCH PROCESSING)
 * Logic: Google Drive Uploads + Base64 Image Fetching + Media Segregation
 */

// ==========================================
// CONFIGURATION
// ==========================================
// Original upload folder for standard inventory images
const UPLOAD_FOLDER_ID = '1tr9_cgbNUVs5lwLJYOYaHiDa-CLLUIek';
// NEW: Folder for AI-processed images (segmentation masks, etc.)
// IMPORTANT: You must create a new folder in Google Drive and paste its ID here!
const PROCESSED_FOLDER_ID = '1bPLXkLGh6Suj3pDpv3NrCuMioYi0TTkF';
// ==========================================

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const action = data.action;
    if (isNotesDeviceCall_(data)) return jsonResponse(handleNotes_(data, true)); // Notes.gs: robot and stick, notes only
    if (action === 'arModel') return jsonResponse(handleArModel_(data)); // Ar.gs: public, 3D models only
    requireRole_(data); // Auth.gs: throws unless the Supabase token is valid and the role may call this action
    switch (action) {
      case 'uploadMedia':
        return jsonResponse(handleUploadMedia(data));
      case 'getImageBase64FromDriveId':
        return jsonResponse(handleGetImageBase64(data.fileId));
      case 'syncWorkbookToSheet':
        return jsonResponse(handleSyncWorkbookToSheet(data));
      case 'batchGetImageBase64FromDriveIds':
        return jsonResponse(handleBatchGetImageBase64(data.fileIds));
      case 'galleryUpload':
        return jsonResponse(handleGalleryUpload(data)); // Gallery.gs
      case 'uploadModel':
        return jsonResponse(handleUploadModel_(data)); // Ar.gs
      case 'saveNote':
      case 'readNotes':
        return jsonResponse(handleNotes_(data, false)); // Notes.gs
      default:
        return jsonResponse({ status: 'error', message: 'Unknown action: ' + action });
    }
  } catch (err) {
    console.error("GAS error:", err.toString());
    return jsonResponse({ status: 'error', message: 'Server error: ' + err.toString() });
  }
}

/**
 * Uploads base64 file to Google Drive.
 * Routes to different folders based on data.folderType
 * Includes a try-catch for setSharing to prevent "Access Denied" crashes.
 */
function handleUploadMedia(data) {
  try {
    // Determine the target folder based on the request
    let targetFolderId = UPLOAD_FOLDER_ID;
    if (data.folderType === 'processed') {
      targetFolderId = PROCESSED_FOLDER_ID;
    } else if (data.folderType === 'video_gen') {
      const folders = DriveApp.getFoldersByName('Generated Videos');
      if (folders.hasNext()) {
        targetFolderId = folders.next().getId();
      } else {
        targetFolderId = DriveApp.createFolder('Generated Videos').getId();
      }
    }
    const folder = DriveApp.getFolderById(targetFolderId);
    const bytes = Utilities.base64Decode(data.base64);
    const blob = Utilities.newBlob(bytes, data.mimeType, data.fileName);
    const file = folder.createFile(blob);

    // Attempt to make the file viewable via link
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (sharingError) {
      console.warn("Sharing restricted by domain settings: " + sharingError.toString());
      // We continue anyway since the file was created successfully
    }
    return {
      status: 'success',
      fileId: file.getId(),
      url: `https://drive.google.com/uc?export=view&id=${file.getId()}`
    };
  } catch (err) {
    return { status: 'error', message: 'Upload error: ' + err.toString() };
  }
}

/**
 * Image processing helpers for AI/Canvas
 */
/** Any signed-in user can ask for a file id, so only pictures leave Drive: never the notes, sheets or other documents. */
function driveImage_(fileId) {
  const file = DriveApp.getFileById(fileId);
  const type = file.getMimeType();
  if (!/^image\//.test(type) && type !== 'application/octet-stream') throw new Error('Not an image: ' + type);
  const blob = file.getBlob();
  return { base64: Utilities.base64Encode(blob.getBytes()), mimeType: blob.getContentType() };
}

function handleGetImageBase64(fileId) {
  for (let i = 0; i < 3; i++) {
    try {
      return { status: 'success', data: driveImage_(fileId) };
    } catch (e) {
      if (i === 2) throw e;
      Utilities.sleep(1000 * (i + 1));
    }
  }
}

function handleBatchGetImageBase64(fileIds) {
  const res = {};
  fileIds.forEach(id => {
    try {
      res[id] = driveImage_(id);
    }
    catch(e) { res[id] = { error: e.toString() }; }
  });
  return { status: 'success', data: res };
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.TEXT);
}

function doOptions(e) {
  return ContentService.createTextOutput("")
    .setMimeType(ContentService.MimeType.TEXT);
}

// ==========================================
// BOOK 826 -> GOOGLE SHEETS (Inventory island Sheets button)
// ==========================================
// Fixed here, not taken from the request, so even a signed-in caller cannot overwrite other sheets.
const BOOK826_SHEET_ID = '1pNoywGi8WXX7fFfSSVYnOsNXrsz04ox-g1l4CjSc21s';

/**
 * Replaces every tab of the Book 826 sheet with the tabs of the XLSX the app sends (base64).
 * Needs the Drive advanced service (v3) to convert the XLSX. Keeps the sheet's ID and URL.
 */
function handleSyncWorkbookToSheet(data) {
  if (!data.base64) return { status: 'error', message: 'Missing base64' };
  const name = data.fileName || 'Onyx-Book826.xlsx';
  const blob = Utilities.newBlob(Utilities.base64Decode(data.base64), MimeType.MICROSOFT_EXCEL, name);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let tempId = null;
  try {
    tempId = Drive.Files.create({ name: 'tmp-sync-' + name, mimeType: MimeType.GOOGLE_SHEETS }, blob).id;
    const src = SpreadsheetApp.openById(tempId);
    const dst = SpreadsheetApp.openById(BOOK826_SHEET_ID);
    const old = dst.getSheets();
    // Rename old tabs first so the new tabs (and formulas that point at them) get the real names.
    const stamp = Date.now();
    old.forEach(function (s, i) { s.setName('__old_' + stamp + '_' + i); });
    const added = src.getSheets().map(function (s) { const c = s.copyTo(dst); c.setName(s.getName()); return c; });
    old.forEach(function (s) { dst.deleteSheet(s); });
    dst.setActiveSheet(added[0]);
    SpreadsheetApp.flush();
    return { status: 'success', data: { url: dst.getUrl(), sheets: added.length } };
  } finally {
    if (tempId) { try { DriveApp.getFileById(tempId).setTrashed(true); } catch (e) { console.warn('temp cleanup: ' + e); } }
    lock.releaseLock();
  }
}
