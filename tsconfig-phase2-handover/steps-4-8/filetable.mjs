import fs from 'fs';
import path from 'path';
const OUT = import.meta.dirname;
const reach = JSON.parse(fs.readFileSync(`${OUT}/native-reach.json`, 'utf8')).files;
const errs = new Map();
for (const l of fs.readFileSync(`${OUT}/step3-native.txt`, 'utf8').split('\n')) {
    const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(l);
    if (m) { if (!errs.has(m[1])) errs.set(m[1], []); errs.get(m[1]).push({line: +m[2], code: m[4], msg: m[5]}); }
}
const rows = [];
for (const [f, list] of errs) {
    const d = path.dirname(f), stem = path.basename(f).replace(/\.[jt]sx?$/, '');
    const bare = stem.replace(/\.(native|ios|android|web)$/, '');
    const sib = fs.readdirSync(d).filter((x) => x.replace(/\.[jt]sx?$/, '').replace(/\.(native|ios|android|web)$/, '') === bare && x !== path.basename(f)).map((x) => x.replace(bare, '')).join(',');
    const r = reach[f] ?? {};
    const loc = fs.readFileSync(f, 'utf8').split('\n').length;
    rows.push({f, n: list.length, ios: r.ios ? 'I' : '-', and: r.android ? 'A' : '-', sib, loc});
}
rows.sort((a, b) => a.f.localeCompare(b.f));
for (const r of rows) console.log([r.f, r.n, r.ios + r.and, r.loc, r.sib].join('\t'));
