/**
 * 3D models in the private Drive folder "Onyx 3D": public read of one model, staff upload.
 *
 * Read: for the AR page (ar.html, opened by the QR code of a printed card).
 *
 * Action `arModel` needs no sign-in: a customer's phone calls it. So it never takes a Drive id. It answers only with the
 * .glb or .usdz found directly inside `Onyx 3D/<TAG>/` (or, with optional `name`, inside `Onyx 3D/<TAG>/pieces/`);
 * the files stay private in Drive.
 *
 * Request:  { action: 'arModel', tag: 'JM82637HAH', kind: 'glb' | 'usdz', name?: 'JM82637HAH_p2' | 'JM82637HAH_lit' }
 * Response: { status: 'success', base64 } or { status: 'error', message }
 *
 * shortcut: each scan of a Drive-only piece costs one script run of a few seconds and about 15 MB; move the files to
 * public hosting if many people scan at once (Google allows about 30 runs at the same time).
 */

var AR_ROOT_NAME = 'Onyx 3D';
var AR_TAG_RE = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;
var AR_MAX_BYTES = 30 * 1024 * 1024;

function handleArModel_(data) {
  var tag = String(data.tag || '').toUpperCase();
  var kind = String(data.kind || '');
  var name = String(data.name || '').trim();
  if (!AR_TAG_RE.test(tag) || (kind !== 'glb' && kind !== 'usdz')) throw new Error('arModel: bad request');
  var isPiece = Boolean(name && name !== tag);
  if (isPiece) {
    var nameRe = new RegExp('^' + tag.replace(/-/g, '\\-') + '((?:_p\\d{1,2})?(?:_lit)?)$');
    var nm = nameRe.exec(name);
    if (!nm || !nm[1]) throw new Error('arModel: bad name');
  }
  // The name alone is not enough: anyone can share a folder called "Onyx 3D" with this account.
  var roots = DriveApp.getRootFolder().getFoldersByName(AR_ROOT_NAME);
  var items = roots.hasNext() ? roots.next().getFoldersByName(tag) : null;
  var itemFolder = items && items.hasNext() ? items.next() : null;
  if (!itemFolder) return { status: 'error', message: 'No model' };
  var folder = itemFolder;
  if (isPiece) {
    var pieceFolders = itemFolder.getFoldersByName('pieces');
    folder = pieceFolders.hasNext() ? pieceFolders.next() : null;
  }
  var files = folder ? folder.getFiles() : null;
  var want = isPiece ? name.toLowerCase() + '.' + kind : '';
  while (files && files.hasNext()) {
    var file = files.next();
    var lower = file.getName().toLowerCase();
    if (isPiece ? lower !== want : lower.slice(-kind.length - 1) !== '.' + kind) continue;
    if (file.getSize() > AR_MAX_BYTES) throw new Error('arModel: file too large');
    return { status: 'success', base64: Utilities.base64Encode(file.getBlob().getBytes()) };
  }
  return { status: 'error', message: 'No model' };
}

/**
 * Staff upload of one 3D model (action `uploadModel`; requireRole_ lets only write roles call it). The file stays private.
 *
 * Request:  { action, accessToken, tag: 'JM82637HAH', fileName: 'JM82637HAH.usdz', sha256, base64 }
 * `<TAG>.glb|.usdz` is the model phones get and goes directly in `Onyx 3D/<TAG>/`. More pieces and lit versions
 * (`<TAG>_p2.usdz`, `<TAG>_lit.usdz`) go in `Onyx 3D/<TAG>/pieces/`. The file it replaces goes to Drive's trash (30 days).
 */
function handleUploadModel_(data) {
  var tag = String(data.tag || '').toUpperCase();
  var name = String(data.fileName || '');
  var parts = /^([A-Z0-9-]+)((?:_p\d{1,2})?(?:_lit)?)\.(glb|usdz)$/.exec(name);
  if (!AR_TAG_RE.test(tag) || !parts || parts[1] !== tag) throw new Error('uploadModel: bad tag or file name');
  var bytes = Utilities.base64Decode(String(data.base64 || ''));
  if (!bytes.length || bytes.length > AR_MAX_BYTES) throw new Error('uploadModel: empty or too large');
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  if (hash !== data.sha256) throw new Error('uploadModel: the file changed on the way');

  var lock = LockService.getScriptLock(); // two files of one item at once must not make two folders
  lock.waitLock(30000);
  try {
    var folder = galleryChildFolder_(galleryChildFolder_(DriveApp.getRootFolder(), AR_ROOT_NAME), tag); // Gallery.gs
    if (parts[2]) folder = galleryChildFolder_(folder, 'pieces');
  } finally { lock.releaseLock(); }

  // arModel serves the first file of a kind it finds, so an item folder holds one of each.
  var old = [];
  for (var files = folder.getFiles(); files.hasNext();) {
    var f = files.next();
    if (parts[2] ? f.getName() === name : f.getName().toLowerCase().slice(-parts[3].length - 1) === '.' + parts[3]) old.push(f);
  }
  var file = folder.createFile(Utilities.newBlob(bytes, parts[3] === 'glb' ? 'model/gltf-binary' : 'model/vnd.usdz+zip', name));
  old.forEach(function (o) { o.setTrashed(true); });
  return { status: 'success', fileId: file.getId(), folderId: folder.getId(), bytes: bytes.length, replaced: old.length };
}

/** Run from the editor before any deploy. The tag must be one with a model in Drive. */
function selfTestAr() {
  [
    { tag: '../notes', kind: 'glb' },
    { tag: 'JM82637HAH', kind: 'gdoc' },
    { tag: 'JM82637HAH', kind: 'glb', name: '../other' },
    { tag: 'JM82637HAH', kind: 'glb', name: 'OTHER_p2' },
    { tag: 'JM82637HAH', kind: 'glb', name: 'JM82637HAH_bad' },
    {},
  ].forEach(function (bad) {
    try { handleArModel_(bad); } catch (e) { return; }
    throw new Error('SELF-TEST FAILED: accepted ' + JSON.stringify(bad));
  });
  if (handleArModel_({ tag: 'NO-SUCH-TAG', kind: 'glb' }).status !== 'error') throw new Error('SELF-TEST FAILED: unknown tag');
  [{ tag: 'JM82637HAH', fileName: 'OTHER.glb' }, { tag: 'JM82637HAH', fileName: 'JM82637HAH.html' }, { tag: 'JM82637HAH', fileName: 'JM82637HAH.glb', base64: 'Z2xURg==', sha256: 'wrong' }].forEach(function (bad) {
    try { handleUploadModel_(bad); } catch (e) { return; }
    throw new Error('SELF-TEST FAILED: accepted upload ' + JSON.stringify(bad));
  });
  // glTF files start with "glTF", which is Z2xURg in base64; USDZ is a ZIP starting with "PK\x03\x04" (UEsD).
  var glb = handleArModel_({ tag: 'JM82637HAH', kind: 'glb' });
  if (glb.status !== 'success' || glb.base64.slice(0, 5) !== 'Z2xUR') throw new Error('SELF-TEST FAILED: no GLB for JM82637HAH');
  var pieceUsdz = handleArModel_({ tag: 'EM82665OXN', name: 'EM82665OXN_p2', kind: 'usdz' });
  if (pieceUsdz.status !== 'success' || pieceUsdz.base64.slice(0, 4) !== 'UEsD') throw new Error('SELF-TEST FAILED: no piece USDZ for EM82665OXN_p2');
  var pieceGlb = handleArModel_({ tag: 'EM82665OXN', name: 'EM82665OXN_p2', kind: 'glb' });
  if (pieceGlb.status !== 'success' || pieceGlb.base64.slice(0, 5) !== 'Z2xUR') throw new Error('SELF-TEST FAILED: no piece GLB for EM82665OXN_p2');
  Logger.log('selfTestAr passed');
}
