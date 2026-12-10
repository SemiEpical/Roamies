// The Gmail data-protection fallback: spotting a message the Workspace DLP policy withheld, and pointing the model
// at read_blocked_email so it can read that one message in the user's own signed-in browser. Run: npm test
import assert from 'node:assert/strict';

const { blockedByPolicy, createMcpTools } = await import('../mcp.mjs');
const { canReadBlockedEmail, findOperaGx } = await import('../tools.mjs');

// ---- blockedByPolicy: spotting the withheld marker in any result shape ----
assert.equal(blockedByPolicy('{"id":"1","omittedContent":"DATA_PROTECTION_POLICY"}'), true, 'string result with marker');
assert.equal(blockedByPolicy('Message contents were withheld under data protection policy.'), true, 'prose wording');
assert.equal(blockedByPolicy([{ type: 'text', text: '{"body":"x","omittedContent":"DATA_PROTECTION_POLICY"}' }]), true, 'content-block array');
assert.equal(blockedByPolicy('{"id":"1","snippet":"hello there"}'), false, 'an ordinary result is not flagged');
assert.equal(blockedByPolicy([{ type: 'text', text: 'normal body' }]), false, 'ordinary array');
console.log('  blockedByPolicy: ok');

// ---- use_connection appends the on-screen hint only when it should ----
const GMAIL = 'https://gmailmcp.googleapis.com/mcp/v1';
const BLOCKED = '{"id":"199aabbccddee001","messages":[{"id":"199aabbccddee001","omittedContent":"DATA_PROTECTION_POLICY"}]}';
const OK = '{"id":"199aabbccddee001","messages":[{"id":"199aabbccddee001","snippet":"the real body"}]}';

// A tiny fake connection manager: one server at `where`, whose single tool returns `payload`.
const mkTools = (where, payload, peekHint = (id) => `USE read_blocked_email gmail_id ${id}`) => {
  const mcp = {
    status: () => [{ name: 'mail', where }],
    tool: async () => ({ annotations: { readOnlyHint: true }, execute: async () => payload }),
  };
  const opts = { mcp, ask: async () => 'Allow', isYes: (s) => s === 'Allow', checkCall: () => ({ level: 'safe' }), userName: 'Dexter', peekHint };
  return Object.fromEntries(createMcpTools(opts).map((t) => [t.name, t]));
};
const run = (T, args) => T.use_connection.execute({ server: 'mail', tool: 'get_thread', args });

// Blocked Gmail read: the hint is appended, carrying the thread id from the args.
{
  const r = await run(mkTools(GMAIL, BLOCKED), '{"threadId":"199aabbccddee001"}');
  assert.match(r, /USE read_blocked_email gmail_id 199aabbccddee001/, 'blocked read gets the hint with the id');
  assert.match(r, /omittedContent/, 'the original (withheld) result is still returned too');
}
// The id can also come from the result when the args don't carry it (e.g. a message-id read).
{
  const r = await run(mkTools(GMAIL, [{ type: 'text', text: BLOCKED }]), '{}');
  assert.ok(Array.isArray(r), 'a content-block result stays an array');
  assert.match(r.map((b) => b.text).join(''), /USE read_blocked_email gmail_id 199aabbccddee001/, 'id falls back to the result');
}
// Not blocked: no hint.
assert.doesNotMatch(await run(mkTools(GMAIL, OK), '{"threadId":"199aabbccddee001"}'), /read_blocked_email/, 'an ordinary read is left alone');
// Blocked, but not a Gmail server: no hint (the fallback is Gmail-specific).
assert.doesNotMatch(await run(mkTools('https://notes.example/mcp', BLOCKED), '{"threadId":"199aabbccddee001"}'), /read_blocked_email/, 'non-Gmail servers get no Gmail hint');
// Blocked Gmail, but the fallback isn't available here (peekHint null, e.g. macOS/Linux): no hint.
assert.doesNotMatch(await run(mkTools(GMAIL, BLOCKED, null), '{"threadId":"199aabbccddee001"}'), /read_blocked_email/, 'no hint when the tool is absent');
// A search (not a single-message read) is never hinted, even if its payload trips the marker.
{
  const T = mkTools(GMAIL, BLOCKED);
  const r = await T.use_connection.execute({ server: 'mail', tool: 'search_threads', args: '{"query":"x"}' });
  assert.doesNotMatch(r, /read_blocked_email/, 'the search path is not a blocked single read');
}
console.log('  use_connection hint: ok');

// ---- platform gating: the fallback is Windows-only ----
if (process.platform !== 'win32') {
  assert.equal(canReadBlockedEmail, false, 'read_blocked_email is off outside Windows');
  assert.equal(await findOperaGx(), '', 'Opera GX is not looked for outside Windows');
}
console.log('  platform gating: ok');

console.log('blocked-email tests: passed');
