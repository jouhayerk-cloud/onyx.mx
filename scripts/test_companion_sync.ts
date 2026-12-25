/** Checks what the web app sends to the iOS companion: AR models, failed saves and sign-out. Run: npx tsx scripts/test_companion_sync.ts */
import assert from 'node:assert/strict';

const sent: Record<string, any[]> = { onyxAR: [], onyxSiri: [], onyxWidget: [] };
let reply: any = { ok: true };
const handler = (name: string) => ({ postMessage: async (body: any) => { sent[name].push(body); return reply; } });
const store = { getItem: () => null, setItem() {}, removeItem() {}, clear() {}, key: () => null, length: 0 };
// Worker: heic2any makes one as it loads
Object.assign(globalThis, { localStorage: store, sessionStorage: store, Worker: class { postMessage() {} } });
(globalThis as any).window = Object.assign(globalThis, {
    location: new URL('https://jouhayerk-cloud.github.io/onyx.mx/'),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    webkit: { messageHandlers: { onyxAR: handler('onyxAR'), onyxSiri: handler('onyxSiri'), onyxWidget: handler('onyxWidget') } },
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
    const { arPreview } = await import('../src/lib/companionHardware');
    const widget = await import('../src/lib/companionWidget');
    const { clearSiriIndex } = await import('../src/lib/companionSiri');
    const records = [{ row: 1, data: { itemId: 'JM-1', shape: 'Canoe', createdAt: '2026-12-25' } }];

    // the phone downloads the file itself: a path on this site is no use to it
    assert.equal(await arPreview('/onyx.mx/models/3d/usdz/A.usdz'), true);
    assert.equal(sent.onyxAR[0].url, 'https://jouhayerk-cloud.github.io/onyx.mx/models/3d/usdz/A.usdz');
    // a model that is only in Drive goes by tag
    await arPreview(null, 'A', undefined, { tag: 'EM826100XHE', version: 'abc' });
    assert.equal('url' in sent.onyxAR[1], false);
    assert.equal(sent.onyxAR[1].tag, 'EM826100XHE');
    assert.match(sent.onyxAR[1].scriptUrl, /^https:\/\/script\.google\.com\//);
    reply = { error: 'No model' };
    assert.equal(await arPreview('/x.usdz'), false);

    // a failed save is not a sync, and the same cards go out again
    reply = { ok: false };
    widget.pushLatestToWidget(records);
    await wait(700);
    assert.equal(widget.getWidgetSyncStatus().count, 0);
    reply = undefined; // an app from before the reply existed
    widget.pushLatestToWidget(records);
    await wait(700);
    assert.equal(sent.onyxWidget.length, 2);
    assert.equal(widget.getWidgetSyncStatus().count, 1);

    // sign-out cancels a waiting push; the next sign-in sends the same cards again
    widget.pushLatestToWidget([...records, { row: 2, data: { itemId: 'JM-2' } }]);
    clearSiriIndex();
    await wait(2200);
    assert.equal(sent.onyxWidget.length, 2);
    widget.pushLatestToWidget(records);
    await wait(700);
    assert.equal(sent.onyxWidget.length, 3);
    console.log('companion sync: ok');
    process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
