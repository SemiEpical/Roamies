// The Gmail data-protection fallback: spotting results the Workspace DLP policy hid, and pointing the model at
// read_gmail_on_screen so it can read the hidden mail (often the newest) in the user's own browser. Run: npm test
import assert from 'node:assert/strict';

const { blockedByPolicy, createMcpTools } = await import('../mcp.mjs');
const { canReadGmailOnScreen, findOperaGx } = await import('../tools.mjs');

// ---- blockedByPolicy: spotting the withheld marker in any result shape ----
assert.equal(blockedByPolicy('{"id":"1","omittedContent":"DATA_PROTECTION_POLICY"}'), true, 'string result with marker');
assert.equal(blockedByPolicy('Message contents were withheld under data protection policy.'), true, 'prose wording');
assert.equal(blockedByPolicy([{ type: 'text', text: '{"body":"x","omittedContent":"DATA_PROTECTION_POLICY"}' }]), true, 'content-block array');
assert.equal(blockedByPolicy('{"id":"1","snippet":"hello there"}'), false, 'an ordinary result is not flagged');
assert.equal(blockedByPolicy([{ type: 'text', text: 'normal body' }]), false, 'ordinary array');
console.log('  blockedByPolicy: ok');

// ---- use_connection appends the on-screen hint whenever a Gmail result is DLP-withheld ----
const GMAIL = 'https://gmailmcp.googleapis.com/mcp/v1';
// A search where the newest threads are hidden: Gmail returns only an old one plus an omitted count (the real shape).
const SEARCH_BLOCKED = '{"threads":[{"id":"1a206d41fca96398","messages":[{"id":"1a206d41fca96398","subject":"food permit"}]}],"resultCountEstimate":"65","omittedContent":{"omittedReasonCounts":[{"reason":"DATA_PROTECTION_POLICY","omittedCount":49}]}}';
const SEARCH_OK = '{"threads":[{"id":"1a206d41fca96398","messages":[{"id":"1a206d41fca96398","subject":"food permit"}]}],"resultCountEstimate":"1"}';
const THREAD_BLOCKED = '{"id":"199aabbccddee001","messages":[{"id":"199aabbccddee001","omittedContent":"DATA_PROTECTION_POLICY"}]}';

// A tiny fake connection manager: one server at `where`, whose single tool returns `payload`.
const mkTools = (where, payload, peekHint = () => 'USE read_gmail_on_screen') => {
  const mcp = {
    status: () => [{ name: 'mail', where }],
    tool: async () => ({ annotations: { readOnlyHint: true }, execute: async () => payload }),
  };
  const opts = { mcp, ask: async () => 'Allow', isYes: (s) => s === 'Allow', checkCall: () => ({ level: 'safe' }), userName: 'Dexter', peekHint };
  return Object.fromEntries(createMcpTools(opts).map((t) => [t.name, t]));
};
const search = (T, args = '{"query":"x"}') => T.use_connection.execute({ server: 'mail', tool: 'search_threads', args });
const getThread = (T, args) => T.use_connection.execute({ server: 'mail', tool: 'get_thread', args });

// The real scenario: a search where the newest are hidden. The hint must fire HERE (the search path), since that is
// where the withholding surfaces — the earlier version only checked single reads and so never fired.
{
  const r = await search(mkTools(GMAIL, SEARCH_BLOCKED));
  assert.match(r, /USE read_gmail_on_screen/, 'a DLP-omitted search gets the on-screen hint');
  assert.match(r, /omittedContent/, 'the original result is still returned too');
}
// A single read whose body is withheld is hinted too (no id is passed — there is none to pass).
assert.match(await getThread(mkTools(GMAIL, THREAD_BLOCKED), '{"threadId":"199aabbccddee001"}'), /USE read_gmail_on_screen/, 'a withheld single read is hinted');
// A clean search (nothing omitted): no hint.
assert.doesNotMatch(await search(mkTools(GMAIL, SEARCH_OK)), /read_gmail_on_screen/, 'a complete search is left alone');
// Omitted, but not a Gmail server: no hint (the fallback is Gmail-specific).
assert.doesNotMatch(await search(mkTools('https://notes.example/mcp', SEARCH_BLOCKED)), /read_gmail_on_screen/, 'non-Gmail servers get no Gmail hint');
// Omitted Gmail, but the fallback isn't available here (peekHint null, e.g. macOS/Linux): no hint.
assert.doesNotMatch(await search(mkTools(GMAIL, SEARCH_BLOCKED, null)), /read_gmail_on_screen/, 'no hint when the tool is absent');
console.log('  use_connection hint: ok');

// ---- platform gating: the fallback is Windows-only ----
if (process.platform !== 'win32') {
  assert.equal(canReadGmailOnScreen, false, 'read_gmail_on_screen is off outside Windows');
  assert.equal(await findOperaGx(), '', 'Opera GX is not looked for outside Windows');
}
console.log('  platform gating: ok');

console.log('blocked-email tests: passed');
