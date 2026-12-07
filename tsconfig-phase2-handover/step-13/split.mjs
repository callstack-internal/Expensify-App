// node split.mjs <probe.txt> <native-program.txt>: splits probe errors into native-baseline src / other src / tests+jest / other.
import fs from 'fs';
const parse = (p) => fs.readFileSync(p, 'utf8').split('\n').map((l) => /^(.+?)\((\d+),(\d+)\): error (TS\d+)/.exec(l)).filter(Boolean).map((m) => ({file: m[1], key: `${m[1]}|${m[2]}|${m[3]}|${m[4]}`}));
const [probe, nat] = process.argv.slice(2);
const natKeys = new Set(parse(nat).map((e) => e.key));
const groups = {nativeBaselineSrc: [], otherSrc: [], tests: [], other: []};
for (const e of parse(probe)) {
  if (e.file.startsWith('src/')) (natKeys.has(e.key) ? groups.nativeBaselineSrc : groups.otherSrc).push(e);
  else if (/^(tests|jest|__mocks__)\//.test(e.file)) groups.tests.push(e);
  else groups.other.push(e);
}
for (const [k, v] of Object.entries(groups)) {
  const files = {}; for (const e of v) files[e.file] = (files[e.file] ?? 0) + 1;
  console.log(`${k}: ${v.length} errors in ${Object.keys(files).length} files`);
  if (k !== 'nativeBaselineSrc') for (const [f, n] of Object.entries(files).sort()) console.log(`    ${n}\t${f}`);
}
