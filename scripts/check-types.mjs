import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const PROJECTS = ['tsconfig.json', 'web/tsconfig.json', 'candidate/tsconfig.json'];
const BASELINE = 'types-baseline.json';
const ERROR_LINE = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;

function run(project) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'node_modules/.bin/tsc',
      ['--noEmit', '--pretty', 'false', '-p', project],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ project, code, output }));
  });
}

const runs = await Promise.all(PROJECTS.map(run));
const errors = new Map();
for (const { project, code, output } of runs) {
  const lines = output.split('\n').filter((line) => ERROR_LINE.test(line));
  if (code !== 0 && lines.length === 0) {
    console.error(`${project}: the compiler stopped without a type error\n${output}`);
    process.exit(1);
  }
  for (const line of lines) {
    const [, file, row, column, rule, message] = line.match(ERROR_LINE);
    errors.set(`${file}:${row}:${column}:${rule}`, { file, row, column, rule, message });
  }
}

const found = {};
for (const { file, rule } of errors.values()) {
  found[file] ??= {};
  found[file][rule] = (found[file][rule] ?? 0) + 1;
}

const sorted = Object.fromEntries(
  Object.keys(found)
    .sort()
    .map((file) => [
      file,
      Object.fromEntries(Object.entries(found[file]).sort(([a], [b]) => a.localeCompare(b))),
    ]),
);

if (process.argv.includes('--write')) {
  await writeFile(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`${errors.size} known type errors written to ${BASELINE}`);
  process.exit(0);
}

const known = JSON.parse(await readFile(BASELINE, 'utf8'));
const added = [];
for (const [file, rules] of Object.entries(found)) {
  for (const [rule, count] of Object.entries(rules)) {
    const allowed = known[file]?.[rule] ?? 0;
    if (count > allowed) added.push({ file, rule, count, allowed });
  }
}

const fixed = Object.entries(known).flatMap(([file, rules]) =>
  Object.entries(rules).filter(([rule, count]) => (found[file]?.[rule] ?? 0) < count),
).length;

if (added.length > 0) {
  for (const { file, rule, count, allowed } of added) {
    console.error(`\n${file}: ${count} ${rule}, ${allowed} known`);
    for (const error of errors.values()) {
      if (error.file === file && error.rule === rule) {
        console.error(`  ${error.row}:${error.column} ${error.message}`);
      }
    }
  }
  console.error(`\nNew type errors in ${added.length} place(s). Fix them before merging.`);
  process.exit(1);
}

console.log(`No new type errors. ${errors.size} known ones remain.`);
if (fixed > 0) {
  console.log(`${fixed} entries of ${BASELINE} can shrink. Lower them by hand in this pull request.`);
}
