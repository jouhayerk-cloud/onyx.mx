/** Checks that tool calls written as text run when readable and never reach the chat. Run: npx tsx scripts/test_companion_chat.ts */
import assert from 'node:assert/strict';
import { stripBrokenToolCalls } from '../src/lib/ai/providers/companion';
import { colibriProvider, parseTextToolCalls } from '../src/lib/ai/providers/colibri';
import { compatProvider } from '../src/lib/ai/providers/compat';
import { openaiProvider } from '../src/lib/ai/providers/openai';

const broken = '<tool_call>call_api("get_pieces_no_photo")</tool_call>\n```';
const json = '<tool_call>\n{"name": "navigate_to_view", "arguments": {"view": "finance"}}\n</tool_call>';
const xml = '<tool_call><function=navigate_to_view><parameter=view>finance</parameter></function></tool_call>';
const wanted = [['navigate_to_view', { view: 'finance' }]];
const tools = [{ name: 'open_item', description: '', parameters: { type: 'object', properties: { item_id: { type: 'string' }, n: { type: 'number' } } } }];
const read = (text: string) => parseTextToolCalls(text, tools).calls.map((c) => [c.name, c.args]);

// the reply Apple's model gave to "Which pieces have no photo?" on 24 Dec 2026
assert.equal(stripBrokenToolCalls(broken), '');
assert.equal(stripBrokenToolCalls('Two pieces.\n<tool_call>{"name":'), 'Two pieces.');
assert.equal(stripBrokenToolCalls('Use ```js\ncode\n``` here'), 'Use ```js\ncode\n``` here');

assert.deepEqual(read(json), wanted);
assert.deepEqual(read(xml), wanted);
assert.deepEqual(read('<tool_call>```json\n{"name":"navigate_to_view","arguments":"{\\"view\\":\\"finance\\"}"}\n```</tool_call>'), wanted);
assert.deepEqual(read(json + broken), wanted);
assert.deepEqual(read(json.replace('arguments', 'parameters')), wanted);
assert.deepEqual(read('<tool_call>{"name":"reset_view"}</tool_call>'), [['reset_view', {}]]);
assert.deepEqual(read('<tool_call><function=open_item><parameter=item_id>8260012345</parameter><parameter=n>2</parameter></function>'), [['open_item', { item_id: '8260012345', n: 2 }]]);
assert.deepEqual(read('<tool_call><function=open_item><parameter=item_id>null</parameter></function>'), [['open_item', { item_id: null }]]);
assert.deepEqual(read('<tool_call><function=open_item><parameter=item_id>["a", "b"]</parameter></function>'), [['open_item', { item_id: ['a', 'b'] }]]);
// anything unclear or cut off must not run the tool with missing arguments
for (const bad of [
    broken,
    'null',
    '{"name":"x","arguments":"{"}',
    '{"name":"x","arguments":[1]}',
    '{"name":"x","args":{"view":"f"}}',
    '{"name":"x","id":"826-1"}',
    '{"name":"x","type":"TE"}',
    '{"name":"x","arguments":{},"view":"f"}',
    '{"name":"x","arguments":{},"parameters":{"view":"f"}}',
    '{"name":"x","parameters":null,"view":"f"}',
    '{"name":"x","parameters":{"type":"object","properties":{"view":{}}}}',
    '{"name":"x","arguments":{"name":"x","arguments":{"view":"f"}}}',
    '<function=x>',
    '<function=x><parameter=a>1</parameter>',
    '<function=x><parameter=a>1</parameter><parameter=b>2',
    '<function=x><parameter=a>1<parameter=b>2</parameter></function>',
    '<function=x>{"view":"f"}</function>',
    '<function=x><parameter name="view">f</parameter></function>',
    '<function=a><parameter=q>1</parameter></function><function=b><parameter=q>2</parameter></function>',
]) {
    assert.deepEqual(read(`<tool_call>${bad}</tool_call>`), [], bad);
}

let content = '';
globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('/chat/completions')) return Response.json({ data: [{ id: 'm' }], status: 'ok' });
    if (!JSON.parse(String(init?.body)).stream) return Response.json({ choices: [{ message: { content } }] });
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
}) as typeof fetch;
const cfg = { key: 'test', model: 'm', baseUrl: 'http://localhost:1/v1' };
const req = {
    system: '', turns: [{ role: 'user' as const, text: 'Open finance' }], timeoutMs: 5000,
    tools: [{ name: 'navigate_to_view', description: '', parameters: { type: 'object', properties: {} } }],
};
for (const provider of [compatProvider, colibriProvider]) {
    for (content of [json, xml]) {
        const res = await provider.chat!(cfg, req);
        assert.deepEqual(res.toolCalls.map((c) => [c.name, c.args]), wanted, provider.info.id);
        assert.equal(res.text, '');
    }
    content = broken;
    assert.deepEqual((await provider.chat!(cfg, req)).toolCalls, [], provider.info.id);
}
// native calls: cut-off arguments are dropped, a call without arguments still runs
globalThis.fetch = (async () => Response.json({ choices: [{ message: { content: '', tool_calls: [
    { id: '1', function: { name: 'clear_filters', arguments: '{"scope":"sea' } },
    { id: '2', function: { name: 'reset_view', arguments: '' } },
] } }] })) as typeof fetch;
const cut = await compatProvider.chat!(cfg, req);
assert.deepEqual(cut.toolCalls.map((c) => [c.name, c.args]), [['reset_view', {}]]);
assert.match(cut.text, /clear_filters/);
assert.equal(stripBrokenToolCalls(cut.text), '');
globalThis.fetch = (async () => Response.json({ choices: [{ message: { content } }] })) as typeof fetch;
// OpenAI itself sends real tool calls: its text is left alone
content = json;
assert.equal((await openaiProvider.chat!(cfg, req)).text, json);

console.log('chat tool calls: ok');
process.exit(0);
