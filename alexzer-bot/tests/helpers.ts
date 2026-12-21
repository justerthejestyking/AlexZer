process.env.DATABASE_PATH = ':memory:';
process.env.DISCORD_TOKEN = 'test';
process.env.LOG_LEVEL = 'error';
process.env.ANTISCAM_FEED_URL = '';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function makeBot() {
  const { Bot } = await import('../src/client');
  const bot = new Bot();
  const noop = async () => null;
  Object.assign(bot.logs, { alert: noop, send: noop });
  return bot;
}
export const staff = (is = false) => ({ permissions: { has: () => is }, roles: { cache: { some: () => false } }, id: 'm' });
let n = 1000;
export const fakeMsg = (over: Record<string, unknown> = {}) => ({
  guildId: 'g', channelId: 'c', id: String(++n), author: { id: 'u', createdTimestamp: Date.now() - 400 * 86_400_000, bot: false },
  content: 'hello', embeds: [], mentions: { users: { size: 0 }, roles: { size: 0 } }, member: { joinedTimestamp: Date.now() - 86_400_000 * 30 },
  channel: { send: async () => ({ delete: async () => undefined }) }, ...over,
}) as never;
export function fakeGuild(id: string, bans: string[] = []) {
  return {
    id, ownerId: 'owner', name: 'T', roles: { cache: new Map() }, channels: { cache: new Map() },
    members: { cache: new Map(), me: null, fetch: async () => null, fetchMe: async () => null, ban: async (u: string) => { bans.push(u); } },
    fetchOwner: async () => null, disableInvites: async () => undefined,
  } as never;
}
