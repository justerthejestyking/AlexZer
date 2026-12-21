import { group } from '../../core/builders';
import type { Command } from '../../types';

const automod = group('automod', "Sync AlexZer's rules into Discord's native AutoMod (all settings: /config)", { category: 'security', emoji: 'automod', color: 'cyan', access: 'security', cooldown: 10, usage: ['/automod native'] }, [
  { name: 'native', description: "Create or refresh Discord's own AutoMod rules", async run(ctx) {
    await ctx.defer(true);
    const done = await ctx.bot.automod.syncNative(ctx.guild);
    return ctx.ok(done.length ? `Synced: ${done.join(', ')}.` : 'No rules could be created (Discord limit reached or missing Manage Server).');
  } },
]);
export const commands: Command[] = [automod];
