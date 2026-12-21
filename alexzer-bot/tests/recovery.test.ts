import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EmbedBuilder } from 'discord.js';
import { fakeMsg, makeBot, sleep } from './helpers';

test('recovery rebuilds roles, categories, channels (with remapped parents and permissions) and emojis', async () => {
  const bot = await makeBot();
  let n = 0;
  const created: Record<string, any>[] = [];
  const guild: any = {
    id: 'g2', ownerId: 'o', name: 'R', maximumBitrate: 96000,
    roles: { cache: new Map(), create: async (o: any) => { const r = { id: `r${++n}`, ...o }; guild.roles.cache.set(r.id, r); return r; }, setPositions: async () => undefined },
    channels: { cache: new Map(), create: async (o: any) => { const c = { id: `c${++n}`, ...o }; created.push(o); guild.channels.cache.set(c.id, c); return c; }, setPositions: async () => undefined },
    emojis: { cache: new Map(), create: async (o: any) => { const e = { id: `e${++n}`, name: o.name }; guild.emojis.cache.set(e.id, e); return e; } },
    stickers: { cache: new Map() }, members: { cache: new Map(), me: { roles: { highest: { position: 50 } } } },
  };
  const snap = {
    v: 2, takenAt: Date.now(), guild: {}, roleMembers: {}, stickers: [],
    roles: [{ id: 'oldR', name: 'Mods', color: 0, hoist: false, mentionable: false, permissions: '8', position: 5 }],
    channels: [
      { id: 'oldTxt', name: 'general', type: 0, parentId: 'oldCat', position: 1, topic: 'hi', nsfw: false, rateLimitPerUser: 0, overwrites: [{ id: 'oldR', type: 0, allow: '1024', deny: '0' }] },
      { id: 'oldCat', name: 'Community', type: 4, parentId: null, position: 0, overwrites: [] },
    ],
    emojis: [{ id: 'oldE', name: 'pog', animated: false, roles: [] }],
  };
  bot.db.run('INSERT INTO snapshots (guild_id, data, taken_at) VALUES (?, ?, ?)', 'g2', JSON.stringify(snap), Date.now());
  bot.recovery.saveAsset('g2', 'emoji', 'oldE', 'pog', null, Buffer.from('img'));
  const d = bot.recovery.diff(guild);
  assert.deepEqual([d.channels.length, d.roles.length, d.emojis.length], [2, 1, 1]);
  const s = await bot.recovery.restoreMissing(guild);
  assert.deepEqual([s.roles, s.channels, s.emojis], [1, 2, 1]);
  assert.equal(created[0].name, 'Community', 'category is created before its children');
  const text = created[1];
  const newCat = [...guild.channels.cache.values()].find((c: any) => c.name === 'Community').id;
  const newRole = [...guild.roles.cache.values()][0].id;
  assert.equal(text.parent, newCat);
  assert.equal(text.permissionOverwrites[0].id, newRole);
  assert.equal(bot.recovery.getSnapshot('g2')?.channels.some((c) => c.id === 'oldTxt'), false, 'snapshot re-pointed at the new IDs');
  await sleep(20);
});

test('log coalescing folds a burst into one summary and the vault archives every post', async () => {
  const bot = await makeBot();
  const sent: any[] = [];
  const ch = { id: 'L', isSendable: () => true, send: async (o: any) => { sent.push(o); return { id: `m${sent.length}` }; } };
  const guild: any = { id: 'g3', channels: { cache: new Map([['L', ch]]) } };
  bot.settings.update('g3', (s) => { s.logging.channels.server = 'L'; });
  const { LogService } = await import('../src/modules/logging/service');
  const logs = new LogService(bot);
  for (let i = 0; i < 8; i++) await logs.send(guild, 'server', new EmbedBuilder().setTitle('Channel created'), [], { key: 'create', ms: 40, sample: `c${i}` });
  await sleep(700);
  assert.equal(sent.length, 2);
  assert.match(sent[1].embeds[0].data.title, /\+7 more/);
  assert.equal(bot.vault.count('g3'), 2);
  const flood: any[] = [];
  const ch2 = { id: 'L2', isSendable: () => true, send: async (o: any) => { flood.push(o); return { id: 'x' }; } };
  const g4: any = { id: 'g4', channels: { cache: new Map([['L2', ch2]]) } };
  bot.settings.update('g4', (s) => { s.logging.channels.mod = 'L2'; });
  for (let i = 0; i < 60; i++) await logs.send(g4, 'mod', new EmbedBuilder().setTitle(`e${i}`));
  assert.ok(flood.length <= 12, `bucket should cap the burst, got ${flood.length}`);
});

test('message vault archives, marks deletions and trims', async () => {
  const bot = await makeBot();
  const msg = (id: string, ch: string) => fakeMsg({ id, guildId: 'g5', channelId: ch, inGuild: () => true, system: false, channel: { type: 0 }, components: [], stickers: new Map(), attachments: new Map(), embeds: [], pinned: false, createdTimestamp: Date.now(), reference: null, content: `hello ${id}`, author: { id: 'u1', username: 'Neo', displayName: 'Neo', displayAvatarURL: () => 'https://x/a.png' }, member: { displayName: 'Neo', displayAvatarURL: () => 'https://x/a.png' } });
  for (let i = 0; i < 5; i++) bot.msgs.archive(msg(String(i), 'cA') as never);
  bot.msgs.flush();
  assert.equal(bot.msgs.stats('g5').messages, 5);
  await bot.msgs.onDelete({ id: '1', guildId: 'g5', channelId: 'cA' } as never);
  assert.equal(bot.msgs.stats('g5').messages, 4);
  bot.settings.update('g5', (s) => { s.recovery.messages.perChannel = 20; });
  bot.msgs.trim();
  assert.equal(bot.msgs.stats('g5').messages, 4);
});
