/**
 * Item Gallery uploads (plan: docs/plans/item-gallery-drive-local-2026-12-20.md).
 *
 * Action `galleryUpload` saves one pre-rendered file into
 *   Onyx Gallery/<book>/<Type>/<Shape>/<tagid>/<fileName>
 * creating missing folders, overwriting a file of the same name in place (same file id, stable
 * links) and sharing the item folder and file as "anyone with link, view".
 *
 * Auth: not in READ_ACTIONS, so requireRole_() (Auth.gs) only lets write roles call it.
 * Setup: Services (+) > Drive API (v3) must be enabled: in-place overwrite uses Drive.Files.update.
 * Optional script property GALLERY_ROOT_FOLDER_ID; without it the root folder "Onyx Gallery" is
 * found or created in My Drive.
 *
 * Request body:
 *   { action: 'galleryUpload', accessToken, book: '826', type, shape, tagid,
 *     fileName: '<tagid>_01_portrait.jpg' | '<tagid>_01_landscape.jpg' | 'item.json',
 *     mimeType: 'image/jpeg' | 'application/json', base64 }
 * Response:
 *   { status: 'success', fileId, url, folderId, folderUrl, overwritten }
 */

var GALLERY_ROOT_NAME = 'Onyx Gallery';
var GALLERY_BOOKS = ['826']; // Ramses, 20 Dec 2026: book 826 only
var GALLERY_MIME = ['image/jpeg', 'application/json'];
var GALLERY_TAGID_RE = /^[A-Za-z0-9_-]{3,40}$/;
var GALLERY_FILE_RE = /^([A-Za-z0-9_-]{3,40})_(\d{2})_(portrait|landscape)\.jpg$/;

/** Folder-name cleanup: Drive allows almost anything, but '/' and control chars make paths unreadable. */
function galleryFolderName_(value) {
  var s = String(value == null ? '' : value).replace(/[\/\\\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > 80) s = s.slice(0, 80).trim();
  return s || 'Unclassified';
}

/** Throws on any input this action must not accept. Returns the cleaned request. */
function galleryValidate_(data) {
  var book = String(data.book || '');
  if (GALLERY_BOOKS.indexOf(book) === -1) throw new Error('galleryUpload: book must be one of ' + GALLERY_BOOKS.join(','));
  var tagid = String(data.tagid || '');
  if (!GALLERY_TAGID_RE.test(tagid)) throw new Error('galleryUpload: invalid tagid');
  var fileName = String(data.fileName || '');
  var mimeType = String(data.mimeType || '');
  if (GALLERY_MIME.indexOf(mimeType) === -1) throw new Error('galleryUpload: mimeType must be image/jpeg or application/json');
  if (fileName === 'item.json') {
    if (mimeType !== 'application/json') throw new Error('galleryUpload: item.json must be application/json');
  } else {
    var m = GALLERY_FILE_RE.exec(fileName);
    if (!m || m[1] !== tagid) throw new Error('galleryUpload: fileName must be <tagid>_<NN>_portrait|landscape.jpg or item.json');
    if (mimeType !== 'image/jpeg') throw new Error('galleryUpload: JPG files must be image/jpeg');
  }
  if (!data.base64 || typeof data.base64 !== 'string') throw new Error('galleryUpload: missing base64');
  return {
    book: book,
    type: galleryFolderName_(data.type),
    shape: galleryFolderName_(data.shape),
    tagid: tagid,
    fileName: fileName,
    mimeType: mimeType,
    base64: data.base64
  };
}

function galleryChildFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function galleryRoot_() {
  var id = PropertiesService.getScriptProperties().getProperty('GALLERY_ROOT_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  return galleryChildFolder_(DriveApp.getRootFolder(), GALLERY_ROOT_NAME);
}

function gallerySetLinkSharing_(item) {
  try {
    item.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    console.warn('galleryUpload: sharing restricted: ' + e.toString()); // file is saved either way
  }
}

function handleGalleryUpload(data) {
  try {
    var req = galleryValidate_(data);
    var blob = Utilities.newBlob(Utilities.base64Decode(req.base64), req.mimeType, req.fileName);

    // Parallel uploads for one item would otherwise race and create duplicate folders or files.
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var folder = galleryRoot_();
      [req.book, req.type, req.shape, req.tagid].forEach(function (name) {
        folder = galleryChildFolder_(folder, name);
      });
      gallerySetLinkSharing_(folder);

      var existing = folder.getFilesByName(req.fileName);
      var file, overwritten = false;
      if (existing.hasNext()) {
        file = existing.next();
        Drive.Files.update({ mimeType: req.mimeType }, file.getId(), blob); // same id: links stay stable
        overwritten = true;
      } else {
        file = folder.createFile(blob);
      }
      gallerySetLinkSharing_(file);

      return {
        status: 'success',
        fileId: file.getId(),
        url: 'https://drive.google.com/uc?export=view&id=' + file.getId(),
        folderId: folder.getId(),
        folderUrl: folder.getUrl(),
        overwritten: overwritten
      };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return { status: 'error', message: 'Gallery upload error: ' + err.toString() };
  }
}

/** Run from the editor before deploying: checks validation only, touches no Drive files. */
function selfTestGallery() {
  var ok = { book: '826', type: 'Pendant Luminary', shape: 'Round', tagid: 'TE8266', fileName: 'TE8266_01_portrait.jpg', mimeType: 'image/jpeg', base64: 'AA==' };
  galleryValidate_(ok);
  galleryValidate_(Object.assign({}, ok, { fileName: 'item.json', mimeType: 'application/json' }));
  if (galleryFolderName_('Wall / Panel') !== 'Wall Panel') throw new Error('SELF-TEST FAILED: folder name cleanup');
  if (galleryFolderName_('') !== 'Unclassified') throw new Error('SELF-TEST FAILED: empty folder name');
  var bad = [
    { book: '825' },
    { tagid: '../x' },
    { fileName: 'OTHER1_01_portrait.jpg' },
    { fileName: 'TE8266_1_portrait.jpg' },
    { fileName: 'TE8266_01_portrait.png' },
    { mimeType: 'image/png' },
    { fileName: 'item.json' },
    { base64: '' }
  ];
  bad.forEach(function (patch) {
    try {
      galleryValidate_(Object.assign({}, ok, patch));
      throw new Error('SELF-TEST FAILED: accepted ' + JSON.stringify(patch));
    } catch (e) {
      if (String(e.message).indexOf('SELF-TEST FAILED') === 0) throw e;
    }
  });
  Logger.log('selfTestGallery passed');
}
