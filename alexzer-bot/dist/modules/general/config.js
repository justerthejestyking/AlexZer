"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
const builders_1 = require("../../core/builders");
const schema_1 = require("../../core/schema");
const modChoices = schema_1.MODULES.map((m) => ({ name: m, value: m }));
/** Resolves a field and enforces owner-only fields. Returns an error string or the field. */
function field(ctx, path) {
    const f = schema_1.FIELD_MAP.get(path);
    if (!f)
        return 'Unknown setting. Start typing in the `setting` box to pick one.';
    if (f.owner && !ctx.bot.access.isOwnerLevel(ctx.guild, ctx.i.user.id))
        return 'Only the server owner can change this setting.';
    return f;
}
exports.config = {
    data: (0, builders_1.slash)('config', 'Show or change any AlexZer setting (everything is free, nothing is locked)')
        .addSubcommand((s) => s.setName('show').setDescription('Show every setting of a module').addStringOption((o) => o.setName('module').setDescription('Module').setRequired(true).addChoices(...modChoices)))
        .addSubcommand((s) => s.setName('set').setDescription('Change a setting').addStringOption((o) => o.setName('setting').setDescription('Which setting').setRequired(true).setAutocomplete(true)).addStringOption((o) => o.setName('value').setDescription('New value (on/off, number, choice, #channel, @role, list)').setRequired(true)))
        .addSubcommand((s) => s.setName('add').setDescription('Add to a list setting').addStringOption((o) => o.setName('setting').setDescription('Which list').setRequired(true).setAutocomplete(true)).addStringOption((o) => o.setName('value').setDescription('Item(s) to add').setRequired(true)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove from a list setting').addStringOption((o) => o.setName('setting').setDescription('Which list').setRequired(true).setAutocomplete(true)).addStringOption((o) => o.setName('value').setDescription('Item(s) to remove').setRequired(true))),
    meta: { category: 'security', emoji: 'automod', color: 'brand', access: 'security', usage: ['/config show module:antispam', '/config set setting:antiSpam.maxMentions value:5', '/config add setting:autoMod.words value:badword*'] },
    async execute(ctx) {
        const sub = ctx.i.options.getSubcommand();
        if (sub === 'show') {
            const mod = ctx.i.options.getString('module', true);
            const fs = schema_1.FIELDS.filter((f) => f.mod === mod);
            return ctx.card({ title: `${mod} settings`, desc: fs.map((f) => `**${f.label}**\n\`${f.path}\`: ${(0, schema_1.formatValue)(f, (0, schema_1.getPath)(ctx.settings, f.path))}`).join('\n').slice(0, 4000) });
        }
        const f = field(ctx, ctx.i.options.getString('setting', true));
        if (typeof f === 'string')
            return ctx.fail(f);
        const raw = ctx.i.options.getString('value', true);
        let value;
        if (sub === 'set') {
            const p = (0, schema_1.parseValue)(f, raw);
            if (!p.ok)
                return ctx.fail(p.error);
            value = p.value;
        }
        else {
            if (f.type !== 'list')
                return ctx.fail('That setting is not a list. Use `/config set`.');
            const p = (0, schema_1.parseValue)(f, raw);
            if (!p.ok)
                return ctx.fail(p.error);
            const cur = new Set((0, schema_1.getPath)(ctx.settings, f.path) ?? []);
            for (const x of p.value) {
                if (sub === 'add')
                    cur.add(x);
                else
                    cur.delete(x);
            }
            value = [...cur];
        }
        ctx.bot.settings.update(ctx.guild.id, (s) => (0, schema_1.setPath)(s, f.path, value));
        return ctx.ok(`**${f.label}** is now ${(0, schema_1.formatValue)(f, value)}.`);
    },
    async autocomplete(i) {
        const q = i.options.getFocused().toLowerCase();
        const list = schema_1.FIELDS.filter((f) => `${f.mod} ${f.label} ${f.path}`.toLowerCase().includes(q) && (i.options.getSubcommand() === 'set' || f.type === 'list' || i.options.getSubcommand() === 'show'));
        await i.respond(list.slice(0, 25).map((f) => ({ name: `${f.mod}: ${f.label}`.slice(0, 100), value: f.path })));
    },
};
//# sourceMappingURL=config.js.map