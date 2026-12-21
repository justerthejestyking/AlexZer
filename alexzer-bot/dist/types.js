"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.on = on;
function on(name, run, once = false) {
    return { name, once, run: run };
}
//# sourceMappingURL=types.js.map