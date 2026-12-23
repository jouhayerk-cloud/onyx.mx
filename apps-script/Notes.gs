/**
 * Notes in Google Drive for the OnyxChan robot, the OnyxStick and the app.
 *
 * Private folder "Onyx Notes", one Google Doc per day ("Notas 2026-12-22"), one paragraph per note:
 *   14:05 · robot · text
 *
 * Actions:
 *   saveNote  { text, id?, at?, source? }  id: a repeated id is saved once. at: epoch seconds, for a note sent late.
 *   readNotes { query?, limit? }           newest first
 *
 * Callers: signed-in app users (requireRole_, write roles), or a device that sends `notesKey`. The key opens these two
 * actions and nothing else. Setup: run setupNotes() once from the editor, then type the logged key in each device's setup page.
 */

var NOTES_ACTIONS = ['saveNote', 'readNotes'];
var NOTES_TZ = 'America/Mexico_City';
var NOTES_DOC_PREFIX = 'Notas ';
var NOTES_LINE_RE = /^(\d{2}:\d{2}) · (\w+) · (.+)$/;
var NOTES_MAX_CHARS = 4000;

/** True for a valid device call, false when there is no notesKey (then requireRole_ decides). Throws on a bad key or action. */
function isNotesDeviceCall_(data) {
  if (!data || data.notesKey === undefined) return false;
  var key = PropertiesService.getScriptProperties().getProperty('NOTES_KEY');
  if (!key || data.notesKey !== key) throw new Error('Unauthorized: wrong notes key');
  if (NOTES_ACTIONS.indexOf(data.action) === -1) throw new Error('Forbidden: the notes key only opens notes');
  return true;
}

function notesFolder_() {
  var id = PropertiesService.getScriptProperties().getProperty('NOTES_FOLDER_ID');
  return id ? DriveApp.getFolderById(id) : galleryChildFolder_(DriveApp.getRootFolder(), 'Onyx Notes'); // Gallery.gs
}

function handleNotes_(data, fromDevice) {
  return data.action === 'saveNote' ? saveNote_(data, fromDevice) : readNotes_(data);
}

function saveNote_(data, fromDevice) {
  var text = String(data.text || '').replace(/\s+/g, ' ').trim(); // one note, one paragraph
  if (!text) return { status: 'error', message: 'Empty note' };
  if (text.length > NOTES_MAX_CHARS) return { status: 'error', message: 'Note longer than ' + NOTES_MAX_CHARS + ' characters' };
  var source = !fromDevice ? 'app' : ['robot', 'stick'].indexOf(data.source) !== -1 ? data.source : 'device';
  var now = Date.now();
  var at = Number(data.at) * 1000;
  var when = new Date(at > now - 90 * 86400000 && at <= now ? at : now); // a device clock that is wrong must not file the note in 1970
  var id = data.id ? 'note_' + String(data.id).slice(0, 64) : null;

  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    // shortcut: repeats are recognised for 6 hours, use a Script property log if devices ever resend later than that.
    if (id && cache.get(id)) return { status: 'success', repeated: true };
    var name = NOTES_DOC_PREFIX + Utilities.formatDate(when, NOTES_TZ, 'yyyy-MM-dd');
    var folder = notesFolder_();
    var it = folder.getFilesByName(name);
    var doc;
    if (it.hasNext()) {
      doc = DocumentApp.openById(it.next().getId());
    } else {
      doc = DocumentApp.create(name);
      DriveApp.getFileById(doc.getId()).moveTo(folder);
    }
    doc.getBody().appendParagraph(Utilities.formatDate(when, NOTES_TZ, 'HH:mm') + ' · ' + source + ' · ' + text);
    doc.saveAndClose();
    if (id) cache.put(id, '1', 21600);
    return { status: 'success', doc: name };
  } finally {
    lock.releaseLock();
  }
}

function notesPlain_(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function readNotes_(data) {
  var words = notesPlain_(data.query || '').split(/\s+/).filter(String);
  var limit = Math.min(Math.max(Number(data.limit) || 8, 1), 20);
  var files = [];
  var it = notesFolder_().getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf(NOTES_DOC_PREFIX) === 0) files.push({ day: f.getName().slice(NOTES_DOC_PREFIX.length), id: f.getId() });
  }
  files.sort(function (a, b) { return a.day < b.day ? 1 : -1; });

  var found = [], latest = [], readBackTo = null, complete = true, started = Date.now();
  for (var i = 0; i < files.length && found.length < limit; i++) {
    if (Date.now() - started > 7000) { complete = false; break; } // a person is waiting for the spoken answer
    readBackTo = files[i].day;
    var lines = DocumentApp.openById(files[i].id).getBody().getText().split('\n').reverse();
    lines.forEach(function (line) {
      var m = NOTES_LINE_RE.exec(line);
      if (!m) return;
      var note = { day: files[i].day, time: m[1], source: m[2], text: m[3].slice(0, 500) };
      if (latest.length < 3) latest.push(note);
      var plain = notesPlain_(m[3]);
      if (found.length < limit && words.every(function (w) { return plain.indexOf(w) !== -1; })) found.push(note);
    });
  }
  var out = { status: 'success', notes: found, readBackTo: readBackTo, complete: complete };
  if (!found.length && words.length) out.latest = latest; // nothing matched: the newest ones may be what was meant
  return out;
}

/** Run once from the editor: finds or creates the folder, makes the key and logs it. Running it again shows the same key. */
function setupNotes() {
  var props = PropertiesService.getScriptProperties();
  var folder = notesFolder_();
  props.setProperty('NOTES_FOLDER_ID', folder.getId()); // the folder can be moved or renamed later
  if (!props.getProperty('NOTES_KEY')) props.setProperty('NOTES_KEY', Utilities.getUuid().replace(/-/g, ''));
  DocumentApp.create('Onyx Notes setup test'); // asks for the Google Docs permission now, not on the first note
  var it = DriveApp.getRootFolder().getFilesByName('Onyx Notes setup test');
  while (it.hasNext()) it.next().setTrashed(true);
  Logger.log('Notes folder: ' + folder.getUrl());
  Logger.log('Notes key for the devices: ' + props.getProperty('NOTES_KEY'));
}

/** Run from the editor before deploying: a wrong key and any other action must be refused. Writes nothing. */
function selfTestNotes() {
  var key = PropertiesService.getScriptProperties().getProperty('NOTES_KEY');
  if (!key) throw new Error('Run setupNotes first');
  if (isNotesDeviceCall_({ action: 'saveNote' }) !== false) throw new Error('SELF-TEST FAILED: call without a key');
  if (isNotesDeviceCall_({ action: 'saveNote', notesKey: key }) !== true) throw new Error('SELF-TEST FAILED: right key refused');
  [{ action: 'saveNote', notesKey: 'x' }, { action: 'saveNote', notesKey: null }, { action: 'uploadMedia', notesKey: key }].forEach(function (c, i) {
    var refused = false;
    try { isNotesDeviceCall_(c); } catch (e) { refused = true; }
    if (!refused) throw new Error('SELF-TEST FAILED: accepted case ' + i);
  });
  Logger.log('selfTestNotes passed');
}
