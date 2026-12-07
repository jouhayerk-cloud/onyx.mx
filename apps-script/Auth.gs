/**
 * Caller check for the onyx.mx Apps Script web app.
 *
 * The app sends the user's Supabase access token as `accessToken` in every POST body
 * (src/lib/utils.tsx scriptBody). Apps Script cannot read request headers, so the body
 * is the only place for it. The token is checked by calling get_my_app_role() through
 * PostgREST with that token: an invalid or expired JWT gets a 401, a valid one returns
 * the caller's app_users.role (null when not provisioned or inactive).
 *
 * Setup: Project Settings > Script properties > SUPABASE_ANON_KEY = the app's anon key.
 */

var SUPABASE_URL = 'https://yircifkayqpuydfdqzlm.supabase.co';

/** Roles allowed to call actions that write (anything not in READ_ACTIONS). */
var WRITE_ROLES = ['Developer', 'Admin', 'ClientBoss', 'ClientAccounting'];

/** Actions any active app user may call. Every other action counts as a write. */
var READ_ACTIONS = ['getImageBase64FromDriveId', 'batchGetImageBase64FromDriveIds'];

/** Returns the caller's role, or throws an Error whose message starts with Unauthorized/Forbidden. */
function requireRole_(data) {
  var token = data && data.accessToken;
  if (!token || typeof token !== 'string') throw new Error('Unauthorized: missing access token');

  var cache = CacheService.getScriptCache();
  var key = 'role_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var role = cache.get(key);

  if (!role) {
    var anon = PropertiesService.getScriptProperties().getProperty('SUPABASE_ANON_KEY');
    if (!anon) throw new Error('Server misconfigured: SUPABASE_ANON_KEY script property is missing');
    var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/get_my_app_role', {
      method: 'post',
      contentType: 'application/json',
      payload: '{}',
      headers: { apikey: anon, Authorization: 'Bearer ' + token },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) throw new Error('Unauthorized: invalid or expired token');
    role = JSON.parse(res.getContentText());
    if (!role || typeof role !== 'string') throw new Error('Forbidden: user not provisioned or inactive');
    // shortcut: a role change or sign-out takes up to 5 min to apply here; drop the TTL if that matters.
    cache.put(key, role, 300);
  }

  if (READ_ACTIONS.indexOf(data.action) === -1 && WRITE_ROLES.indexOf(role) === -1) {
    throw new Error("Forbidden: role '" + role + "' cannot call " + data.action);
  }
  return role;
}

/** Run from the editor: the two rejections must hold before any deploy. */
function selfTestAuth() {
  var cases = [{ action: 'uploadMedia' }, { action: 'uploadMedia', accessToken: 'not-a-jwt' }];
  cases.forEach(function (c) {
    try {
      requireRole_(c);
      throw new Error('SELF-TEST FAILED: accepted ' + JSON.stringify(c));
    } catch (e) {
      if (String(e.message).indexOf('SELF-TEST FAILED') === 0) throw e;
      Logger.log('rejected as expected: ' + e.message);
    }
  });
  Logger.log('selfTestAuth passed');
}
