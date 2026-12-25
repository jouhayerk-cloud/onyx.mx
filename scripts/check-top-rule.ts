// Open/closed top is asked for lamps only. Run: npx tsx scripts/check-top-rule.ts
import assert from 'node:assert/strict';

// The builders pull a browser-only dependency (heic2any); stub what it touches, then load them.
Object.assign(globalThis, { window: globalThis, Worker: class {} });

async function main() {
// typePrompts, not prompts.ts: that one needs the Vite environment.
const { buildContentPrompt826, typeGuidanceFor } = await import('../src/lib/ai/typePrompts');
const { NO_TOP_RULE } = await import('../src/lib/ai/vocabulary');
const { buildInvoiceTitle826, needsTopFlag } = await import('../src/lib/taxonomy/onyx826');
for (const workbook of ['826', '326']) {
    for (const type of ['Canoe', 'Bowl', 'Table Lamp']) {
        const lamp = type === 'Table Lamp';
        const raw = { workbook, short_description: type, shape: lamp ? 'Squared' : 'Large', top: 'open', width_cm: 40, height_cm: 10, length_cm: 20 };
        const item = { ...raw, type, widthCm: 40, heightCm: 10, lengthCm: 20, weightKg: 0, vendorColor: 'White' } as any;
        const prompt = workbook === '826' ? buildContentPrompt826(item).prompt : typeGuidanceFor(item);
        assert.equal(prompt.includes(NO_TOP_RULE), !lamp, `${workbook} ${type}: no-top rule`);
        if (!lamp) assert.doesNotMatch(prompt, /open top|closed top|^- Top:/im, `${workbook} ${type}: asks about the top`);
        if (lamp && workbook === '826') assert.match(prompt, /- Top: open[\s\S]*Open Top/);
        assert.equal(needsTopFlag(type, raw.shape), lamp);
        assert.equal(/Open Top/.test(buildInvoiceTitle826({ ...raw, type })), lamp, `${type} invoice title`);
    }
}
console.log('top rule ok');
}
main().catch(e => { console.error(e); process.exit(1); });
