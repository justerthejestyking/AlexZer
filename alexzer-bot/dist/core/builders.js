"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EPHEMERAL = exports.eph = exports.toggleSub = exports.slash = void 0;
exports.group = group;
const discord_js_1 = require("discord.js");
/** Every AlexZer command is server-only. Permissions are enforced in code (not via Discord's default permissions) so the bot owner can run anything anywhere. */
const slash = (name, description) => new discord_js_1.SlashCommandBuilder().setName(name).setDescription(description).setContexts(discord_js_1.InteractionContextType.Guild);
exports.slash = slash;
/** A command made of subcommands, dispatched by name. */
function group(name, description, meta, subs) {
    const data = (0, exports.slash)(name, description);
    for (const s of subs) {
        data.addSubcommand((sc) => {
            sc.setName(s.name).setDescription(s.description);
            return s.build ? s.build(sc) : sc;
        });
    }
    const map = new Map(subs.map((s) => [s.name, s]));
    return {
        data,
        meta,
        async execute(ctx) {
            const sub = map.get(ctx.i.options.getSubcommand());
            return sub ? sub.run(ctx) : ctx.fail('Unknown subcommand.');
        },
    };
}
/** `/x toggle enabled:true|false` for any boolean setting. */
const toggleSub = (label, get, set) => ({
    name: 'toggle',
    description: `Turn ${label} on or off`,
    build: (sc) => sc.addBooleanOption((o) => o.setName('enabled').setDescription('On or off').setRequired(true)),
    async run(ctx) {
        const on = ctx.i.options.getBoolean('enabled', true);
        ctx.bot.settings.update(ctx.guild.id, (s) => set(s, on));
        return ctx.ok(`${label} is now **${on ? 'enabled' : 'disabled'}**.`);
    },
});
exports.toggleSub = toggleSub;
const eph = (r) => ({ ...r, ephemeral: true });
exports.eph = eph;
exports.EPHEMERAL = discord_js_1.MessageFlags.Ephemeral;
//# sourceMappingURL=builders.js.map