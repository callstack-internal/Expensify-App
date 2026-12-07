import {execSync} from 'child_process';
import fs from 'fs';
// PR A rename analysis. Run from the App repo root:
//   node "<this dir>/analyze.mjs" /tmp/prA-native-before.txt <outDir>
// Parses every import/export/require/import() with oxc-parser, resolves specifiers with the
// tsconfig path aliases and platform suffixes, then:
//   1. safe siblings: bare files with a `.native` sibling, or both `.ios` and `.android` (no `.web`)
//   2. web-only helpers: fixed point of files whose every importer (outside tests) is web-only
//   3. type-only: files that native code reaches only through `import type`
import {createRequire} from 'module';
import path from 'path';

const [nativeErrorsPath, outDir] = process.argv.slice(2);
const {parseSync} = createRequire(`${process.cwd()}/package.json`)('oxc-parser');

const aliases = {
    '@assets': 'assets',
    '@components': 'src/components',
    '@hooks': 'src/hooks',
    '@libs': 'src/libs',
    '@navigation': 'src/libs/Navigation',
    '@pages': 'src/pages',
    '@prompts': 'prompts',
    '@styles': 'src/styles',
    '@src': 'src',
    '@userActions': 'src/libs/actions',
    '@selectors': 'src/selectors',
    tests: 'tests',
};
const files = execSync('git ls-files src modules assets prompts index.js .storybook tests __mocks__ jest', {maxBuffer: 1e9})
    .toString()
    .split('\n')
    .filter((f) => /\.(tsx?|jsx?|mjs|cjs)$/.test(f) && !f.endsWith('.d.ts'));
const fileSet = new Set(files);
const EXTS = ['.ts', '.tsx', '.js', '.jsx'];
const NATIVE = ['.ios', '.android', '.native', ''];
const WEB = ['.web', ''];

function baseOf(spec, importer) {
    if (spec.startsWith('.')) return path.normalize(path.join(path.dirname(importer), spec));
    for (const [a, t] of Object.entries(aliases)) {
        if (spec === a || spec.startsWith(`${a}/`)) return t + spec.slice(a.length);
    }
    return null;
}
function resolve(spec, importer, suffixes) {
    const base = baseOf(spec, importer);
    if (base == null) return null;
    if (fileSet.has(base)) return base; // explicit extension
    for (const b of [base, `${base}/index`]) {
        for (const s of suffixes) for (const e of EXTS) if (fileSet.has(b + s + e)) return b + s + e;
    }
    return null;
}
const kind = (f) => {
    if (/\.(native|ios|android)\.[jt]sx?$/.test(f) || f === 'index.js') return 'native';
    if (/\.web\.[jt]sx?$/.test(f) || f.startsWith('.storybook/') || f.startsWith('src/stories/')) return 'web';
    if (/^(tests|jest|__mocks__)\//.test(f) || f.includes('/__mocks__/')) return 'test';
    return 'shared';
};

// edges: list of {from, spec, typeOnly}
const imports = new Map();
function walk(node, out) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        for (const n of node) walk(n, out);
        return;
    }
    if (node.type === 'CallExpression' && node.arguments?.[0]?.type === 'Literal' && typeof node.arguments[0].value === 'string') {
        const c = node.callee;
        const name = c?.type === 'Identifier' ? c.name : c?.type === 'MemberExpression' ? `${c.object?.name}.${c.property?.name}` : '';
        if (['require', 'jest.mock', 'jest.requireActual', 'jest.doMock', 'jest.unmock', 'jest.requireMock'].includes(name))
            out.push({spec: node.arguments[0].value, typeOnly: false, how: name});
    }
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
    for (const e of r.module.staticExports) {
        for (const x of e.entries) if (x.moduleRequest) out.push({spec: x.moduleRequest.value, typeOnly: x.isType, how: 'export'});
    }
    for (const d of r.module.dynamicImports) {
        const lit = src.slice(d.moduleRequest.start, d.moduleRequest.end);
        const m = /^['"`]([^'"`]+)['"`]$/.exec(lit);
        if (m) out.push({spec: m[1], typeOnly: false, how: 'import()'});
    }
    // `import X = require()` / TSImportType are rare; ignore
    walk(r.program, out);
    imports.set(f, out);
}

const errs = {};
for (const l of fs.readFileSync(nativeErrorsPath, 'utf8').split('\n')) {
    const m = /^(.+?)\(\d+,\d+\): error TS/.exec(l);
    if (m) errs[m[1]] = (errs[m[1]] ?? 0) + 1;
}

// importers under native resolution (for native/shared files) and web resolution (for web files)
const nativeImporters = new Map(); // target -> [{from,typeOnly}]
const testImporters = new Map();
const add = (m, k, v) => {
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(v);
};
for (const [f, list] of imports) {
    const k = kind(f);
    for (const i of list) {
        if (k === 'test') {
            const t = resolve(i.spec, f, NATIVE);
            if (t) add(testImporters, t, {from: f, ...i});
            continue;
        }
        if (k === 'web') continue;
        const t = resolve(i.spec, f, NATIVE);
        if (t) add(nativeImporters, t, {from: f, ...i});
    }
}

const exists = (d, stem, s) => EXTS.some((e) => fileSet.has(path.join(d, stem + s + e)));
const safe = new Set();
const oneSided = [];
for (const f of files) {
    if (!f.startsWith('src/') || kind(f) !== 'shared') continue;
    const d = path.dirname(f);
    const stem = path.basename(f).replace(/\.[jt]sx?$/, '');
    if (exists(d, stem, '.web')) continue;
    const n = exists(d, stem, '.native');
    const ios = exists(d, stem, '.ios');
    const and = exists(d, stem, '.android');
    if (n || (ios && and)) safe.add(f);
    else if (ios || and) oneSided.push(f);
}

// A bare file next to a `.web` one is the native fallback, never web-only.
const hasWebSibling = (f) => exists(path.dirname(f), path.basename(f).replace(/\.[jt]sx?$/, ''), '.web');
const webonly = new Set();
const isWeb = (f) => kind(f) === 'web' || safe.has(f) || webonly.has(f);
let changed = true;
while (changed) {
    changed = false;
    for (const f of files) {
        if (!f.startsWith('src/') || kind(f) !== 'shared' || safe.has(f) || webonly.has(f) || hasWebSibling(f)) continue;
        const imps = nativeImporters.get(f) ?? [];
        if (imps.length === 0) continue;
        if (imps.every((i) => isWeb(i.from))) {
            webonly.add(f);
            changed = true;
        }
    }
}
const typeOnly = [];
for (const f of files) {
    if (!f.startsWith('src/') || kind(f) !== 'shared' || safe.has(f) || webonly.has(f)) continue;
    const imps = nativeImporters.get(f) ?? [];
    if ((errs[f] ?? 0) > 0 && imps.length && imps.filter((i) => !i.typeOnly).every((i) => isWeb(i.from))) {
        typeOnly.push([f, [...new Set(imps.filter((i) => !isWeb(i.from)).map((i) => i.from))]]);
    }
}
// safe-sibling bare files must not be imported by an explicit extension from native/shared code
const explicit = [];
for (const [t, imps] of nativeImporters) if (safe.has(t)) for (const i of imps) if (/\.[jt]sx?$/.test(i.spec)) explicit.push([t, i.from, i.spec]);

const w = (n, l) => fs.writeFileSync(path.join(outDir, n), `${l.join('\n')}\n`);
// Rename only files with native errors, plus every native-checked importer of a renamed file
// (it must move too, or its import stops resolving for native). Those importers are always in
// safe/webonly, because a web-only file's importers are all web-only by construction.
const chosen = new Set([...safe, ...webonly].filter((f) => (errs[f] ?? 0) > 0));
const pulledIn = new Set();
changed = true;
while (changed) {
    changed = false;
    for (const f of [...chosen]) {
        for (const i of nativeImporters.get(f) ?? []) {
            if (kind(i.from) !== 'shared' || chosen.has(i.from)) continue;
            if (!safe.has(i.from) && !webonly.has(i.from)) throw new Error(`${i.from} imports ${f} but is not web-only`);
            chosen.add(i.from); pulledIn.add(i.from); changed = true;
        }
    }
}
const renames = [...chosen].sort();
w('pulled-in-error-free.txt', [...pulledIn].sort());
w('renames-safe-siblings.txt', renames.filter((f) => safe.has(f)));
w('renames-webonly.txt', renames.filter((f) => webonly.has(f)));
const sum = (l) => l.reduce((a, f) => a + (errs[f] ?? 0), 0);
w('safe-siblings.txt', [...safe].sort());
w('webonly.txt', [...webonly].sort());
w('renames.txt', renames);
w('one-sided-excluded.txt', oneSided.sort());
w(
    'typeonly.txt',
    typeOnly.map(([f, i]) => `${f}\t<- ${i.join(', ')}`),
);
w(
    'webonly-importers.txt',
    [...webonly].sort().flatMap((f) => [f, ...(nativeImporters.get(f) ?? []).map((i) => `    ${i.from}  (${i.how} '${i.spec}'${i.typeOnly ? ', type' : ''})`)]),
);
const testRefs = [];
for (const f of renames) for (const i of testImporters.get(f) ?? []) testRefs.push(`${i.from}\t${i.how} '${i.spec}'\t-> ${f}`);
w('test-references.txt', testRefs.sort());
console.log(`safe siblings: ${safe.size} files, ${sum([...safe])} errors`);
console.log(`web-only helpers: ${webonly.size} files, ${sum([...webonly])} errors`);
console.log(`renames (errors + pulled in): ${renames.length} files (${renames.filter((f) => safe.has(f)).length} safe siblings, ${renames.filter((f) => webonly.has(f)).length} web-only, ${pulledIn.size} error-free pulled in)`);
console.log(`renamed errors: ${sum(renames)}`);
console.log(`total native errors: ${Object.values(errs).reduce((a, b) => a + b, 0)}`);
console.log(`one-sided excluded: ${oneSided.length}`, oneSided);
console.log('type-only:', typeOnly);
console.log('explicit-extension native imports of safe siblings:', explicit);
console.log(`test references: ${testRefs.length}`);
