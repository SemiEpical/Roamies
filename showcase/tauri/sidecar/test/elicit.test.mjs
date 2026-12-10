// A server asking mid-call (MCP form elicitation), the way Google's Workspace servers ask before reading mail:
// the question becomes the input bubble's Allow / Don't allow, and the answer goes back as the server's own choice.
// The last part runs gg's real MCP client against a local server that answers like Google's. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-elicit-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { approvalAsk, createElicit, createMcp, createMcpTools, gmailNewest, newestFirst } = await import('../mcp.mjs');
const { checkMcpCall } = await import('../safety.mjs');
const { isYes } = await import('../safety.mjs');

const google = {
  server: 'gmail',
  message: '## Read email\n**From:** *bob@example.com*\n\nAllow [Roamies](https://example.com) to read it?',
  requestedSchema: { type: 'object', properties: { approval_choice: { type: 'string', enum: ['ALLOW_ONCE', 'ALLOW_TOOL_ALWAYS', 'DENY_ONCE'], enumNames: ['Allow once', 'Always allow this tool', "Don't allow"] } }, required: ['approval_choice'] },
};

// Google's choices: Allow picks "once", never a standing approval; Don't allow sends Google's own no.
{
  const q = approvalAsk(google);
  assert.deepEqual(q.choices, ['Allow once', "Don't allow"]);
  assert.equal(q.question, 'gmail: Read email\nFrom: bob@example.com\nAllow Roamies to read it?');
  assert.deepEqual(q.answer(true), { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } });
  assert.deepEqual(q.answer(false), { action: 'accept', content: { approval_choice: 'DENY_ONCE' } });
}
// Always allow on the Connections page: the server's standing approval, still behind a button.
{
  const q = approvalAsk(google, true);
  assert.deepEqual(q.choices, ['Always allow this tool', "Don't allow"]);
  assert.deepEqual(q.answer(true), { action: 'accept', content: { approval_choice: 'ALLOW_TOOL_ALWAYS' } });
  const onceOnly = { ...google, requestedSchema: { properties: { approval_choice: { enum: ['ALLOW_ONCE', 'DENY_ONCE'], enumNames: ['Allow once', "Don't allow"] } } } };
  assert.deepEqual(approvalAsk(onceOnly, true).answer(true), { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } });
  const asked = [];
  const e = createElicit({ ask: async (o) => { asked.push(o); return 'yes'; }, isYes, always: (s) => s === 'gmail' });
  assert.deepEqual(await e(google), { action: 'accept', content: { approval_choice: 'ALLOW_TOOL_ALWAYS' } });
  assert.deepEqual(await e({ ...google, server: 'other' }), { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } });
}
// Other shapes: a yes/no field, choices with titles, no "no" choice (decline), and what can't be asked with two buttons.
{
  const b = approvalAsk({ server: 's', message: 'Go?', requestedSchema: { properties: { ok: { type: 'boolean' } } } });
  assert.deepEqual(b.answer(true), { action: 'accept', content: { ok: true } });
  assert.deepEqual(b.answer(false), { action: 'accept', content: { ok: false } });
  const t = approvalAsk({ server: 's', message: 'Go?', requestedSchema: { properties: { c: { type: 'string', oneOf: [{ const: 'go', title: 'Go ahead' }, { const: 'stop', title: "Don't" }] } } } });
  assert.deepEqual(t.choices, ['Go ahead', "Don't"]);
  assert.deepEqual(t.answer(false), { action: 'accept', content: { c: 'stop' } });
  const y = approvalAsk({ server: 's', message: 'Go?', requestedSchema: { properties: { c: { enum: ['yes'] } } } });
  assert.deepEqual(y.answer(false), { action: 'decline' });
  assert.equal(approvalAsk({ server: 's', message: 'Name?', requestedSchema: { properties: { name: { type: 'string' } } } }), null);
  assert.equal(approvalAsk({ server: 's', message: 'Two', requestedSchema: { properties: { a: { type: 'boolean' }, b: { type: 'boolean' } } } }), null);
}
// createElicit: asks with buttons, declines what it can't ask, and an unanswered question is cancelled.
{
  const asked = [];
  const yes = createElicit({ ask: async (o) => { asked.push(o); return 'yes'; }, isYes });
  assert.deepEqual(await yes(google), { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } });
  assert.deepEqual(asked[0].choices, ['Allow once', "Don't allow"]);
  const no = createElicit({ ask: async () => null, isYes });
  assert.deepEqual(await no(google), { action: 'accept', content: { approval_choice: 'DENY_ONCE' } });
  assert.deepEqual(await no({ server: 's', message: 'Name?', requestedSchema: { properties: { name: { type: 'string' } } } }), { action: 'decline' });
  const slow = createElicit({ ask: (o, signal) => new Promise((r) => signal.addEventListener('abort', () => r(null))), isYes, timeoutMs: 20 });
  assert.deepEqual(await slow(google), { action: 'cancel' });
}

// Gmail's search order (as it came back for a real inbox) put newest first by id; other results untouched.
{
  const got = JSON.stringify({ resultCountEstimate: '76', threads: [{ id: '1a25ee909caf7744' }, { id: '1a243550e4a97af1' }, { id: '1a25ee8454cfd6f5' }, { id: '1a25416238804ec1' }, { id: '1a243557296d66f3' }] });
  const ids = (r) => JSON.parse(r).threads.map((t) => t.id);
  assert.deepEqual(ids(newestFirst(got)), ['1a25ee909caf7744', '1a25ee8454cfd6f5', '1a25416238804ec1', '1a243557296d66f3', '1a243550e4a97af1']);
  assert.deepEqual(ids(newestFirst([{ type: 'text', text: got }])[0].text), ids(newestFirst(got)));
  assert.equal(newestFirst('{"threads":[{"id":"b"},{"id":"a"}]}'), '{"threads":[{"id":"b"},{"id":"a"}]}');
  const cut = JSON.parse(newestFirst(JSON.stringify({ ...JSON.parse(got), nextPageToken: 'p2' }), 2));
  assert.deepEqual(cut.threads.map((t) => t.id), ['1a25ee909caf7744', '1a25ee8454cfd6f5']);
  assert.equal(cut.nextPageToken, undefined);
  assert.equal(newestFirst('plain text'), 'plain text');
  assert.equal(newestFirst('{not json'), '{not json');
}
// use_connection on Gmail: a search for 2 asks Gmail for 50, then hands back the 2 newest. Other servers as asked.
{
  const five = JSON.stringify({ threads: [{ id: '1a25ee909caf7744' }, { id: '1a243550e4a97af1' }, { id: '1a25ee8454cfd6f5' }, { id: '1a25416238804ec1' }, { id: '1a243557296d66f3' }] });
  const sent = [];
  const fakeMcp = {
    tool: async () => ({ annotations: { readOnlyHint: true }, execute: async (a) => { sent.push(a); return [{ type: 'text', text: five }]; } }),
    status: () => [{ name: 'gmail', where: 'https://gmailmcp.googleapis.com/mcp/v1' }, { name: 'other', where: 'https://example.com/mcp' }],
  };
  const use = createMcpTools({ mcp: fakeMcp, ask: async () => null, isYes, checkCall: checkMcpCall }).find((t) => t.name === 'use_connection');
  const r = await use.execute({ server: 'gmail', tool: 'search_threads', args: '{"query":"in:inbox","pageSize":2}' });
  assert.deepEqual(sent[0], { query: '(in:inbox) newer_than:1d', pageSize: 50 });
  assert.deepEqual(JSON.parse(r[0].text).threads.map((t) => t.id), ['1a25ee909caf7744', '1a25ee8454cfd6f5']);
  await use.execute({ server: 'gmail', tool: 'search_threads', args: '{"query":"x","pageToken":"p2"}' });
  assert.deepEqual(sent[1], { query: 'x', pageToken: 'p2' });
  await use.execute({ server: 'other', tool: 'search_threads', args: '{"pageSize":2}' });
  assert.deepEqual(sent[2], { pageSize: 2 });
}
// A 74-thread inbox where Gmail's own first 50 leave out the 4th newest (it happened): narrowing by date finds it.
{
  const DAY = 86_400_000, now = Date.UTC(2026, 11, 10);
  // Ids grow with time like Gmail's; thread i arrived i/2 days ago (two a day), so the newest is i = 0.
  const inbox = Array.from({ length: 74 }, (_, i) => ({ id: (0x1a25ee909caf7744n - BigInt(i) * 0x1000000000n).toString(16), at: now - i * DAY / 2 }));
  // Gmail's order: not by date. The 4th newest (i = 3) is ranked last.
  const ranked = [...inbox].sort((a, b) => (a === inbox[3] ? 1 : b === inbox[3] ? -1 : (parseInt(a.id.slice(-4), 16) % 7) - (parseInt(b.id.slice(-4), 16) % 7)));
  const calls = [];
  const call = async (a) => {
    calls.push(a.query);
    const m = /newer_than:(\d+)d/.exec(a.query);
    const hits = ranked.filter((t) => !m || t.at > now - Number(m[1]) * DAY).slice(0, a.pageSize).map(({ id }) => ({ id }));
    return [{ type: 'text', text: JSON.stringify({ threads: hits }) }];
  };
  const plain = JSON.parse((await call({ query: 'in:inbox', pageSize: 50 }))[0].text).threads.map((t) => t.id);
  assert.ok(!plain.includes(inbox[3].id), 'the setup: Gmail\'s first 50 miss the 4th newest');
  calls.length = 0;
  const got = JSON.parse((await gmailNewest(call, { query: 'in:inbox', pageSize: 4 }))[0].text).threads.map((t) => t.id);
  assert.deepEqual(got, inbox.slice(0, 4).map((t) => t.id));
  const numbered = JSON.parse((await gmailNewest(call, { query: 'in:inbox', pageSize: 4 }))[0].text);
  assert.deepEqual(numbered.threads.map((t) => t.position), [1, 2, 3, 4]);
  assert.match(numbered.order, /position N the Nth newest/);
  assert.deepEqual(calls, ['(in:inbox) newer_than:1d', '(in:inbox) newer_than:3d', '(in:inbox) newer_than:1d', '(in:inbox) newer_than:3d']);
  // A dated query is left as it is (one widened search); a thread with a newer reply sorts by that reply.
  calls.length = 0;
  await gmailNewest(call, { query: 'in:inbox newer_than:2d', pageSize: 2 });
  assert.deepEqual(calls, ['in:inbox newer_than:2d']);
  const replied = JSON.stringify({ threads: [{ id: '1a2491e1fec97f79', messages: [{ id: '1a2491e1fec97f79' }] }, { id: '1a238e4bb89b4df1', messages: [{ id: '1a25ee909caf7744' }] }] });
  assert.deepEqual(JSON.parse(newestFirst(replied)).threads.map((t) => t.id), ['1a238e4bb89b4df1', '1a2491e1fec97f79']);
}
// "Latest" questions search afresh instead of reusing ids from earlier in the chat.
assert.match(createMcpTools({ mcp: {}, ask: async () => null, isYes, checkCall: checkMcpCall }).find((t) => t.name === 'use_connection').description, /search again every time, even if you searched earlier in the chat/);
// Google Calendar: the connect tool knows its address and scopes, and "my next event" lists from now.
{
  const tools = createMcpTools({ mcp: {}, ask: async () => null, isYes, checkCall: checkMcpCall });
  const add = tools.find((t) => t.name === 'add_connection').description;
  assert.match(add, /https:\/\/calendarmcp\.googleapis\.com\/mcp\/v1 with/);
  for (const sc of ['calendar.calendarlist.readonly', 'calendar.events.freebusy', 'calendar.events.readonly', 'calendar.events.']) assert.ok(add.includes(`https://www.googleapis.com/auth/${sc}`), sc);
  assert.match(add, /never \/mcp\/v1self/);
  assert.match(tools.find((t) => t.name === 'use_connection').description, /list_events from now .* orderBy startTime/);
}
// End to end: gg's client, as Roamies makes it, against a server that answers tools/call like Google's /mcp/v1:
// "input_required" with an approval_choice form, then the result once the call comes back with the answer.
const seen = [];
const srv = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }
  const m = JSON.parse(body);
  if (m.id === undefined) { res.writeHead(202).end(); return; }
  const reply = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...o })); };
  const modern = !!m.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (m.method === 'server/discover') return reply({ result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} }, serverInfo: { name: 'fake-google', version: '1' }, resultType: 'complete' } });
  if (m.method === 'tools/list') return reply({ result: { tools: [{ name: 'get_message', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }], resultType: 'complete', ttlMs: 0, cacheScope: 'private' } });
  if (m.method === 'tools/call') {
    seen.push({ modern, form: !!m.params._meta['io.modelcontextprotocol/clientCapabilities']?.elicitation?.form, choice: m.params.inputResponses?.approval_choice, state: m.params.requestState });
    const choice = m.params.inputResponses?.approval_choice?.content?.approval_choice;
    if (!choice) return reply({ result: { resultType: 'input_required', requestState: 'state-1', inputRequests: { approval_choice: { method: 'elicitation/create', params: { mode: 'form', message: google.message, requestedSchema: google.requestedSchema } } } } });
    if (choice === 'DENY_ONCE') return reply({ result: { resultType: 'complete', isError: true, content: [{ type: 'text', text: 'UserDeniedAction' }] } });
    return reply({ result: { resultType: 'complete', content: [{ type: 'text', text: 'Hi, it is Bob.' }] } });
  }
  reply({ error: { code: -32601, message: 'Method not found' } });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/mcp/v1`;
for (const [answer, expect] of [['yes', /Hi, it is Bob\./], [null, /UserDeniedAction/]]) {
  const asked = [];
  const kept = new Map();
  const secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
  const mcp = createMcp({ file: path.join(TMP, `mcp-${answer}.json`), secrets, paths: {}, onElicit: createElicit({ ask: async (o) => { asked.push(o); return answer; }, isYes }) });
  await mcp.add({ name: 'gmail', url });
  const t = await mcp.tool('gmail', 'get_message');
  let out;
  try { out = JSON.stringify(await t.execute({})); } catch (e) { out = e.message; }
  assert.match(out, expect);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].choices, ['Allow once', "Don't allow"]);
  await mcp.dispose();
}
assert.deepEqual(seen.map((s) => [s.modern, s.form, s.state ?? null]), [[true, true, null], [true, true, 'state-1'], [true, true, null], [true, true, 'state-1']]);
srv.close();
console.log('elicit ok');
