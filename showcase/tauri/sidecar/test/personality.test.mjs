import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHARACTERS, characterFor, liteCharacterFor } from '../personality.mjs';
import { liteSystem } from '../lite.mjs';

// JARVIS has a full character sheet; the other looks keep their one-line style and get nothing extra.
const full = characterFor('jarvis', 'Dexter'), lite = liteCharacterFor('jarvis', 'Dexter');
assert.ok(full.startsWith('Character: you are JARVIS') && full.endsWith('\n'), 'the sheet is one block ending in a newline');
assert.ok(full.includes('Dexter') && lite.includes('Dexter'), 'the sheet names the user');
assert.equal(characterFor('classic', 'Dexter'), '', 'a look without a sheet adds nothing');
assert.equal(liteCharacterFor('anime', 'Dexter'), '');
assert.equal(CHARACTERS.jarvis.address, 'sir');
// The behaviours asked for: sparing "sir", no stock assistant phrases, no hype, real opinions, tactful disagreement.
assert.match(full, /"sir" now and then[^.]*never twice in a reply/, '"sir" is occasional');
for (const phrase of ['Great question!', "I'd be happy to help!", 'Is there anything else I can help you with?', 'As an AI']) assert.ok(full.includes(phrase), `bans ${phrase}`);
assert.match(full, /Asked your opinion: give a real one/);
assert.match(full, /don't simply agree/);
assert.match(full, /examples of tone, never lines to repeat/, 'sample lines are not scripts');
assert.match(full, /"hype" and "celebrate" mean a quiet word of acknowledgement/, 'overrides the general hype rules');
assert.match(full, /never shouting, excitement or delight/, 'voice cues stay calm');
assert.ok(!/\$\{/.test(full + lite), 'no unfilled template left');
// Both prompts carry it.
const side = readFileSync(fileURLToPath(new URL('../sidekick.mjs', import.meta.url)), 'utf8');
assert.match(side, /hold them to what they said they'd do\.\n\$\{characterFor\(config\.look, userName\)\}Lead with the answer/, 'the full prompt puts the sheet after Personality');
assert.match(side, /character: liteCharacterFor\(config\.look, userName\)/, 'Lite mode gets the short sheet');
const withSheet = liteSystem({ name: 'JARVIS', body: 'a glowing sphere of light', style: 'calm.', character: lite, user: 'Dexter', version: '0', panel: 'the panel', voice: false });
assert.ok(withSheet.endsWith(lite), 'Lite mode ends with the sheet');
assert.ok(!liteSystem({ name: 'Roamie', body: 'x', style: 'warm.', user: 'D', version: '0', panel: 'p', voice: false }).includes('Character:'), 'no sheet, no Character line');
console.log('personality ok');
