# onyx.mx Apps Script web app

Source of the web app at `SCRIPT_URL` (`src/lib/consts.tsx`), project **Onyx inventory appi**
(script.google.com, last modified 2026-12-04). `Script.md` in the repo root is an old copy: ignore it.

- `Code.gs`: actions `uploadMedia`, `getImageBase64FromDriveId`, `batchGetImageBase64FromDriveIds`, `syncWorkbookToSheet`.
- `Gallery.gs`: action `galleryUpload` (Item Gallery, `docs/plans/item-gallery-drive-local-2026-12-20.md`). Setup below.
- `Notes.gs`: actions `saveNote` and `readNotes` (Drive folder `Onyx Notes`, one Google Doc per day). Setup below.
- `Ar.gs`: action `arModel`, the only one open to the public (3D models of printed AR cards), and `uploadModel` (staff: private upload of a 3D model). Setup below.
- `Auth.gs`: `requireRole_()` runs before every other action in `doPost`. Each of those needs a valid Supabase access token
  (`accessToken` in the body, sent by `scriptBody()` in `src/lib/utils.tsx`). Image reads are open to any
  active app user. Uploads and the Sheets sync need Developer, Admin, ClientBoss or ClientAccounting.

## Redeploy (Ramses)

Do it in this order. The app change is harmless to the old script, which ignores the extra field.
The new script rejects the old app, which sends no token.

1. **Deploy the app** with the `scriptBody` change, and wait until it is live.
2. Open the **Onyx inventory appi** project at script.google.com.
3. **Script property:** Project Settings (gear) > Script properties > Add `SUPABASE_ANON_KEY` = the value
   of `VITE_SUPABASE_ANON_KEY` from the app's `.env`.
4. **Files:** add a script file named `Auth` and paste in `apps-script/Auth.gs`. Replace all of
   `Code.gs` with `apps-script/Code.gs`. Save.
5. **Self-test:** pick `selfTestAuth` in the function dropdown and click Run. Google asks for a new
   permission ("Connect to an external service", needed for `UrlFetchApp`): allow it. The log must end with
   `selfTestAuth passed`.
6. **Redeploy at the same URL:** Deploy > Manage deployments > the existing web app deployment > pencil
   (Edit) > Version: **New version** > Deploy. Do **not** use "New deployment": that makes a new URL.
   Keep "Execute as: Me" and "Who has access: Anyone".
7. **Check:** in the app, upload one photo and press the Sheets button. Both must still work.
   From a signed-out browser or curl, a POST to the URL must now answer `Unauthorized: missing access token`.

**Rollback:** Deploy > Manage deployments > Edit > Version: pick the previous version > Deploy.

## Gallery.gs setup (Ramses, once Supabase is back: `requireRole_` needs it)

1. Open **Onyx inventory appi**. Add a script file named `Gallery` and paste in `apps-script/Gallery.gs`.
   Replace all of `Code.gs` with `apps-script/Code.gs` (adds the `galleryUpload` case). Save.
2. **Services (+) > Drive API**, version v3, identifier `Drive` > Add. Needed for in-place overwrite.
3. Optional: script property `GALLERY_ROOT_FOLDER_ID` = an existing Drive folder. Without it the script
   finds or creates `Onyx Gallery` in My Drive.
4. **Self-test:** run `selfTestGallery`. The log must end with `selfTestGallery passed`.
5. **Redeploy at the same URL** (Manage deployments > Edit > New version), as above.
6. **Check:** publish one 826 item from the app; the folder `Onyx Gallery/826/<Type>/<Shape>/<tagid>/` must appear,
   shared "anyone with link". Publish it again: file ids must stay the same.

## Ar.gs setup (done: live since 25 December 2026 as version 106; repeat after changing `Ar.gs`)

Anyone who knows a tag can then download the 3D model of that piece, and nothing else. Uploading (`uploadModel`) needs a signed-in write role.

1. Open **Onyx inventory appi**. Add a script file named `Ar` and paste in `apps-script/Ar.gs`.
   Replace all of `Code.gs` with `apps-script/Code.gs`. Save.
2. **Self-test:** run `selfTestAr`. The log must end with `selfTestAr passed`.
3. **Redeploy at the same URL** (Manage deployments > Edit > New version), as above.
4. **Check:** open `ar.html?tagid=JM82637HAH` on the live site; the canoe must appear.

## Notes.gs setup (Ramses, works without Supabase for the robot and the stick)

1. Open **Onyx inventory appi**. Add a script file named `Notes` and paste in `apps-script/Notes.gs`.
   Replace all of `Code.gs` with `apps-script/Code.gs`. Save. `Gallery.gs` must be there too (shared folder helper).
2. Run `setupNotes`. Google asks for the Google Docs permission: allow it. The log shows the notes key.
3. Run `selfTestNotes`. The log must end with `selfTestNotes passed`.
4. **Redeploy at the same URL** (Manage deployments > Edit > New version), as above.
5. In each device's setup page, paste the key in "Clave de notas" and save.

**Lost device:** delete the script property `NOTES_KEY`, run `setupNotes` again and enter the new key in the devices you keep.
No redeploy is needed.
