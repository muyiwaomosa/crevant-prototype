// Evaluates a .dc.html logic class against its own markup: every {{hole}} reachable in a given state must resolve.
const fs = require('fs');
const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
const script = src.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/)[1];
const markup = src.match(/<x-dc>([\s\S]*?)<\/x-dc>/)[1].replace(/<!--[\s\S]*?-->/g, '');
class DCLogic { constructor(props) { this.props = props || {}; this.state = {}; } setState(p) { if (typeof p === 'function') p = p(this.state); if (p) this.state = Object.assign({}, this.state, p); } }
global.setTimeout = (f) => 0; global.clearTimeout = () => {};
const Component = new Function('DCLogic', script + '\nreturn Component;')(DCLogic);
function get(scope, path) { let v = scope; for (const k of path.split('.')) { if (v == null) return undefined; v = v[k]; } return v; }
function check(vals, label) {
  const errs = [];
  const re = /<sc-for\s+list="\{\{\s*([\w.$]+)\s*\}\}"\s+as="(\w+)"[^>]*>|<\/sc-for>|<sc-if\s+value="\{\{\s*([\w.$]+)\s*\}\}"[^>]*>|<\/sc-if>|\{\{\s*([^}]+?)\s*\}\}/g;
  // build a tree of tokens
  const toks = []; let m;
  while ((m = re.exec(markup))) toks.push(m);
  function walk(i, scope, live, end) {
    while (i < toks.length) {
      const t = toks[i], s = t[0];
      if (s.startsWith('<sc-for')) {
        const list = get(scope, t[1]);
        if (live && !Array.isArray(list)) errs.push(`${label}: list ${t[1]} is ${typeof list}`);
        const items = live && Array.isArray(list) && list.length ? list : [null];
        let next;
        for (const it of items) { next = walk(i + 1, Object.assign({}, scope, { [t[2]]: it, $index: 0 }), live && it !== null, '</sc-for>'); }
        i = next; continue;
      }
      if (s.startsWith('<sc-if')) {
        const v = get(scope, t[3]);
        if (live && v === undefined) errs.push(`${label}: if ${t[3]} undefined`);
        i = walk(i + 1, scope, live && !!v, '</sc-if>'); continue;
      }
      if (s === end) return i + 1;
      if (s === '</sc-for>' || s === '</sc-if>') throw new Error('unbalanced ' + s + ' at ' + i);
      const path = t[4];
      if (live && !/^(true|false|\d+)$/.test(path)) {
        if (!/^[\w.$]+$/.test(path)) errs.push(`${label}: expression hole {{${path}}}`);
        else if (get(scope, path) === undefined) errs.push(`${label}: {{${path}}} undefined`);
      }
      i++;
    }
    return i;
  }
  walk(0, vals, true, null);
  return errs;
}
module.exports = { Component, check };
if (require.main === module) {
  const c = new Component({});
  const errs = check(c.renderVals(), 'default');
  console.log(errs.length ? errs.join('\n') : 'clean');
}
