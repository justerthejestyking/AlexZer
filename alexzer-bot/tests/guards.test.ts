import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeMsg, makeBot, staff } from './helpers';

test('anti-spam: mass ping, flood, cross-channel duplicates, staff exempt', async () => {
  const bot = await makeBot();
  const m = staff(false) as never;
  const ping = bot.antispam.detect(fakeMsg({ guildId: 'a', mentions: { users: { size: 9 }, roles: { size: 0 } } }), m);
  assert.equal(ping?.kind, 'mentions'); assert.equal(ping?.severity, 'high');
  let v = null;
  for (let i = 0; i < 9 && !v; i++) v = bot.antispam.detect(fakeMsg({ guildId: 'b', author: { id: 'flood' }, content: `msg ${i}` }), m);
  assert.equal(v?.kind, 'spam'); assert.ok((v?.burst?.length ?? 0) > 1);
  let dup = null;
  for (let i = 0; i < 6 && !dup; i++) dup = bot.antispam.detect(fakeMsg({ guildId: 'c', author: { id: 'dup' }, channelId: `ch${i}`, content: 'buy cheap stuff at my page' }), m);
  assert.match(dup?.reason ?? '', /Repeated/);
  assert.equal(bot.antispam.detect(fakeMsg({ guildId: 'd', mentions: { users: { size: 30 }, roles: { size: 0 } } }), staff(true) as never), null);
});

test('anti-scam + IP shield', async () => {
  const bot = await makeBot();
  const d = (content: string) => bot.antiscam.detect(fakeMsg({ guildId: 's', content }));
  assert.equal(d('free nitro https://dlscord.com/gift')?.kind, 'scam');
  assert.equal(d('look https://grabify.link/ABC123')?.kind, 'iplogger');
  assert.equal(d('pic http://203.0.113.9/cat.png')?.kind, 'scam');
  assert.equal(d('hxxps://steamcommunnity(.)com/gift')?.kind, 'scam');
  assert.equal(d('see https://github.com/alexzer/bot and https://i.imgur.com/a.png'), null);
  assert.equal(d('just chatting, no links'), null);
  assert.equal(bot.antiscam.shortenerLinks(fakeMsg({ guildId: 's', content: 'https://bit.ly/abc' })).length, 1);
  bot.settings.update('s2', (x) => { x.antiScam.ipShield = false; });
  assert.equal(bot.antiscam.detect(fakeMsg({ guildId: 's2', content: 'look https://grabify.link/ABC123' }))?.kind ?? null, null);
});

test('auto-mod resists bypass tricks without Scunthorpe false positives', async () => {
  const bot = await makeBot();
  bot.settings.update('w', (s) => { s.autoMod.words = ['fuck', 'shit*', 'ass']; });
  const d = (content: string) => bot.automod.detect(fakeMsg({ guildId: 'w', content }), staff(false) as never);
  for (const bad of ['fuck', 'f u c k', 'f.u.c.k', 'fuuuuck', 'fu\u200bck', 'ＦＵＣＫ', 'F*U*C*K', 'shitty', 'you are an ass']) assert.ok(d(bad), `should catch: ${bad}`);
  for (const ok of ['class assignment', 'I passed the exam', 'assistant', 'a b c d']) assert.equal(d(ok), null, `should allow: ${ok}`);
  assert.deepEqual(bot.automod.inviteCodes(fakeMsg({ guildId: 'w', content: 'join discord[.]gg/abc123 now' })), ['abc123']);
});
