"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadCommands = loadCommands;
exports.loadEvents = loadEvents;
exports.registerCommands = registerCommands;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const logger_1 = require("./logger");
const util_1 = require("./util");
const log = (0, logger_1.createLogger)('registry');
const SRC = node_path_1.default.join(__dirname, '..');
function walk(dir, match, out = []) {
    if (!node_fs_1.default.existsSync(dir))
        return out;
    for (const e of node_fs_1.default.readdirSync(dir, { withFileTypes: true })) {
        const p = node_path_1.default.join(dir, e.name);
        if (e.isDirectory())
            walk(p, match, out);
        else if (match(e.name))
            out.push(p);
    }
    return out;
}
const isCode = (n) => /\.(?:js|ts)$/.test(n) && !n.endsWith('.d.ts');
/** modules/<feature>/commands.(ts|js) may export `commands`, `contextMenus` and `components`. */
function loadCommands(bot) {
    for (const file of walk(node_path_1.default.join(SRC, 'modules'), (n) => /^commands\.(?:js|ts)$/.test(n))) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(file);
        for (const c of mod.commands ?? []) {
            if (bot.commands.has(c.data.name))
                throw new Error(`Duplicate command /${c.data.name} (${file})`);
            bot.commands.set(c.data.name, c);
        }
        for (const c of mod.contextMenus ?? [])
            bot.contextMenus.set(c.data.name, c);
        for (const [prefix, handler] of Object.entries(mod.components ?? {}))
            bot.components.set(prefix, handler);
    }
    log.info(`loaded ${bot.commands.size} commands, ${bot.contextMenus.size} context menus, ${bot.components.size} component routes`);
}
function loadEvents(bot) {
    let n = 0;
    for (const file of walk(node_path_1.default.join(SRC, 'events'), isCode)) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(file);
        for (const ev of mod.events ?? []) {
            const handler = (...args) => {
                Promise.resolve().then(() => ev.run(bot, ...args)).catch((err) => log.error(`event ${String(ev.name)} failed`, err));
            };
            bot[ev.once ? 'once' : 'on'](String(ev.name), handler);
            n++;
        }
    }
    log.info(`registered ${n} event handlers`);
}
/** Pushes slash + context-menu commands to Discord only when their definition actually changed. */
async function registerCommands(bot) {
    const body = [...bot.commands.values()].map((c) => c.data.toJSON()).concat([...bot.contextMenus.values()].map((c) => c.data.toJSON()));
    const hash = (0, util_1.sha1)(JSON.stringify(body));
    const key = `cmd-hash:${config_1.config.devGuildId ?? 'global'}`;
    if (bot.db.get('SELECT value FROM kv WHERE key = ?', key)?.value === hash) {
        log.info(`${body.length} commands already up to date`);
        return;
    }
    const appId = bot.application?.id ?? bot.user?.id ?? '';
    await bot.rest.put(config_1.config.devGuildId ? discord_js_1.Routes.applicationGuildCommands(appId, config_1.config.devGuildId) : discord_js_1.Routes.applicationCommands(appId), { body });
    bot.db.run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, hash);
    log.info(`registered ${body.length} commands ${config_1.config.devGuildId ? `to dev guild ${config_1.config.devGuildId}` : 'globally'}`);
}
//# sourceMappingURL=registry.js.map