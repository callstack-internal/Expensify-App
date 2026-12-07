// Native runtime reachability from index.js for the App at the current checkout.
// Run from the App repo root: node graph.mjs <outDir>
// Imports are parsed with oxc-parser (static imports/exports, import(), require, with `import type` kept apart)
// and resolved with the tsconfig aliases and the platform suffix order Metro/Re.Pack use (.ios|.android, .native, bare).
import {execSync} from 'child_process';
import fs from 'fs';
import {createRequire} from 'module';
import path from 'path';

const [outDir] = process.argv.slice(2);
const {parseSync} = createRequire(`${process.cwd()}/package.json`)('oxc-parser');
const aliases = {'@assets': 'assets', '@components': 'src/components', '@hooks': 'src/hooks', '@libs': 'src/libs', '@navigation': 'src/libs/Navigation', '@pages': 'src/pages', '@prompts': 'prompts', '@styles': 'src/styles', '@src': 'src', '@userActions': 'src/libs/actions', '@selectors': 'src/selectors'};
const all = execSync('git ls-files src modules assets prompts index.js', {maxBuffer: 1e9}).toString().split('\n').filter(Boolean);
const allSet = new Set(all);
const files = all.filter((f) => /\.(tsx?|jsx?|mjs|cjs)$/.test(f) && !f.endsWith('.d.ts'));
const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.json'];
function baseOf(spec, importer) {
    if (spec.startsWith('.')) return path.normalize(path.join(path.dirname(importer), spec));
    for (const [a, t] of Object.entries(aliases)) if (spec === a || spec.startsWith(`${a}/`)) return t + spec.slice(a.length);
    return null;
}
function resolve(spec, importer, suffixes) {
    const base = baseOf(spec, importer);
    if (base == null) return undefined; // package
    if (allSet.has(base) && path.extname(base)) return base;
    for (const b of [base, `${base}/index`]) for (const s of suffixes) for (const e of EXTS) if (allSet.has(b + s + e)) return b + s + e;
    // outside the listed roots (package.json, config/, wdyr.ts): ask the disk
    if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
    for (const b of [base, `${base}/index`]) for (const s of suffixes) for (const e of EXTS) if (fs.existsSync(b + s + e)) return b + s + e;
    return null; // unresolved
}
const imports = new Map();
function walk(node, out) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) walk(n, out); return; }
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'require' && node.arguments?.[0]?.type === 'Literal' && typeof node.arguments[0].value === 'string')
        out.push({spec: node.arguments[0].value, typeOnly: false, how: 'require'});
    for (const k in node) if (k !== 'parent') walk(node[k], out);
}
for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const r = parseSync(f, src);
    const out = [];
    for (const i of r.module.staticImports) {
        const typeOnly = (i.entries.length > 0 && i.entries.every((e) => e.isType)) || /^import\s+type\s/.test(src.slice(i.start, i.end));
        out.push({spec: i.moduleRequest.value, typeOnly, how: 'import'});
    }
    for (const e of r.module.staticExports) for (const x of e.entries) if (x.moduleRequest) out.push({spec: x.moduleRequest.value, typeOnly: x.isType, how: 'export'});
    for (const d of r.module.dynamicImports) {
        const m = /^['"`]([^'"`]+)['"`]$/.exec(src.slice(d.moduleRequest.start, d.moduleRequest.end));
        if (m) out.push({spec: m[1], typeOnly: false, how: 'import()'});
    }
    walk(r.program, out);
    imports.set(f, out);
}
function reach(platform) {
    const suffixes = [`.${platform}`, '.native', ''];
    const seen = new Map(); // file -> importer (first)
    const unresolved = [];
    const queue = ['index.js'];
    seen.set('index.js', null);
    while (queue.length) {
        const f = queue.shift();
        for (const i of imports.get(f) ?? []) {
            if (i.typeOnly) continue;
            const t = resolve(i.spec, f, suffixes);
            if (t === undefined) continue;
            if (t === null) { unresolved.push({from: f, spec: i.spec, how: i.how}); continue; }
            if (!seen.has(t)) { seen.set(t, f); if (imports.has(t)) queue.push(t); }
        }
    }
    return {seen, unresolved};
}
const ios = reach('ios'), android = reach('android');
const result = {};
for (const f of files) if (f.startsWith('src/')) result[f] = {ios: ios.seen.has(f), android: android.seen.has(f), via: ios.seen.get(f) ?? android.seen.get(f) ?? null};
fs.writeFileSync(`${outDir}/native-reach.json`, JSON.stringify({unresolvedIOS: ios.unresolved, unresolvedAndroid: android.unresolved, files: result}, null, 0));
console.log(`source files parsed: ${files.length}; reachable ios=${ios.seen.size} android=${android.seen.size}`);
console.log('unresolved (ios):', JSON.stringify(ios.unresolved, null, 1));
console.log('unresolved (android):', JSON.stringify(android.unresolved, null, 1));
const webReached = [...new Set([...ios.seen.keys(), ...android.seen.keys()])].filter((f) => /\.web\.[jt]sx?$/.test(f));
console.log('.web files reached under native resolution (explicit .web paths):', JSON.stringify(webReached.map((f) => `${f} <- ${ios.seen.get(f) ?? android.seen.get(f)}`), null, 1));
