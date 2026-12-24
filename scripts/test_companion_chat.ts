/** Checks that malformed on-device tool calls never reach the chat. Run: npx tsx scripts/test_companion_chat.ts */
import assert from 'node:assert/strict';
import { stripBrokenToolCalls } from '../src/lib/ai/providers/companion';

// the reply Apple's model gave to "Which pieces have no photo?" on 24 Dec 2026
assert.equal(stripBrokenToolCalls('<tool_call>call_api("get_pieces_no_photo")</tool_call>\n```'), '');
assert.equal(stripBrokenToolCalls('Two pieces.\n<tool_call>{"name":'), 'Two pieces.');
assert.equal(stripBrokenToolCalls('Use ```js\ncode\n``` here'), 'Use ```js\ncode\n``` here');

console.log('companion chat: ok');
