import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent as A } from 'discord.js';
import { fakeGuild, makeBot, sleep } from './helpers';

const entry = (action: number, ex: string | null, target = 'x', changes: unknown[] = []) => ({ id: '1', action, executorId: ex, targetId: target, reason: null, changes, extra: {} }) as never;

async function setup(id: string, tweak?: (s: import('../src/core/settings').GuildSettings) => void) {
  const bot = await makeBot();
  Object.assign(bot.recovery, { recoverIncident: async () => ({ ms: 0, notes: [] }) });
  const bans: string[] = [];
  const guild = fakeGuild(id, bans);
  if (tweak) bot.settings.update(id, tweak);
  return { bot, guild, bans };
}

test('3rd channel delete in the window bans the verified executor, owner and bot are untouched', async () => {
  const { bot, guild, bans } = await setup('n1');
  for (let i = 0; i < 2; i++) await bot.nuke.handle(entry(A.ChannelDelete, 'bad', `c${i}`), guild);
  assert.deepEqual(bans, []);
  await bot.nuke.handle(entry(A.ChannelDelete, 'bad', 'c3'), guild);
  assert.deepEqual(bans, ['bad']);
  for (let i = 0; i < 10; i++) await bot.nuke.handle(entry(A.ChannelDelete, 'owner', `o${i}`), guild);
  assert.deepEqual(bans, ['bad']);
});

test('anti-betray: trusted accounts keep x3 limits; zero trust limits them like anyone', async () => {
  const a = await setup('n2', (s) => { s.trustedUsers = ['t']; });
  for (let i = 0; i < 6; i++) await a.bot.nuke.handle(entry(A.ChannelDelete, 't', `c${i}`), a.guild);
  assert.deepEqual(a.bans, []);
  await a.bot.nuke.handle(entry(A.ChannelDelete, 't', 'c7'), a.guild);
  assert.deepEqual(a.bans, ['t']);
  const z = await setup('n3', (s) => { s.trustedUsers = ['t']; s.antiNuke.zeroTrust = true; });
  for (let i = 0; i < 3; i++) await z.bot.nuke.handle(entry(A.ChannelDelete, 't', `c${i}`), z.guild);
  assert.deepEqual(z.bans, ['t']);
  const m = await setup('n3b', (s) => { s.trustedUsers = ['t']; });
  m.bot.settings.update('n3b', (s) => { s.antiNuke.maintenanceUntil = Date.now() + 60_000; });
  for (let i = 0; i < 20; i++) await m.bot.nuke.handle(entry(A.ChannelDelete, 't', `c${i}`), m.guild);
  assert.deepEqual(m.bans, []);
});

test('slow-burn: staying under the burst limit does not help', async () => {
  const { bot, guild, bans } = await setup('n4', (s) => { s.antiNuke.limits.channelDelete = { count: 2, seconds: 3 }; });
  const real = Date.now; let t = real();
  Date.now = () => t;
  try {
    for (let i = 0; i < 8 && !bans.length; i++) { await bot.nuke.handle(entry(A.ChannelDelete, 'slow', `c${i}`), guild); t += 4000; }
  } finally { Date.now = real; }
  assert.deepEqual(bans, ['slow']);
});

test('coordinated accounts that each stay under their limit are punished together', async () => {
  const { bot, guild, bans } = await setup('n5');
  for (const who of ['a', 'a', 'b', 'b', 'c']) await bot.nuke.handle(entry(A.ChannelDelete, who, 'x'), guild);
  assert.deepEqual([...new Set(bans)].sort(), ['a', 'b', 'c']);
});

test('beast mode and the gateway early warning', async () => {
  const { bot, guild, bans } = await setup('n6');
  for (let i = 0; i < 4; i++) bot.nuke.onGatewayDestruction(guild, 'channelDelete');
  assert.ok(bot.nuke.isBeast('n6'));
  await bot.nuke.handle(entry(A.ChannelDelete, 'first', 'c1'), guild);
  assert.deepEqual(bans, ['first']);
});

test('mass timeouts and mass role removal are counted', async () => {
  const { bot, guild, bans } = await setup('n7');
  const to = [{ key: 'communication_disabled_until', new: new Date(Date.now() + 60_000).toISOString() }];
  for (let i = 0; i < 6; i++) await bot.nuke.handle(entry(A.MemberUpdate, 'muter', `u${i}`, to), guild);
  assert.deepEqual(bans, ['muter']);
  const r = await setup('n8');
  for (let i = 0; i < 8; i++) await r.bot.nuke.handle(entry(A.MemberRoleUpdate, 'stripper', `u${i}`, [{ key: '$remove', new: [{ id: 'role1' }] }]), r.guild);
  assert.deepEqual(r.bans, ['stripper']);
});

test('auto un-NSFW reverts untrusted flips only', async () => {
  const bot = await makeBot();
  const calls: unknown[] = [];
  const ch = { id: 'ch1', nsfw: true, edit: async (o: unknown) => { calls.push(o); } };
  const guild = { ...(fakeGuild('u1') as object), channels: { cache: new Map([['ch1', ch]]) } } as never;
  const flip = (ex: string) => entry(A.ChannelUpdate, ex, 'ch1', [{ key: 'nsfw', old: false, new: true }]);
  bot.settings.update('u1', (s) => { s.trustedUsers = ['t']; });
  await bot.unnsfw.onAudit(flip('t'), guild);
  assert.equal(calls.length, 0);
  await bot.unnsfw.onAudit(flip('attacker'), guild);
  assert.equal(calls.length, 1);
  bot.settings.update('u1', (s) => { s.unNsfw.allowed = ['ch1']; });
  await bot.unnsfw.onAudit(flip('attacker'), guild);
  assert.equal(calls.length, 1);
  await sleep(1);
});
