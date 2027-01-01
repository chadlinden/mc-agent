#!/usr/bin/env node
// Stands in for Claude in tests of the plugin: answers "build machine doors" with test/machines/doors.js, and so on. Costs nothing.
import { readFileSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'
let q = ''; for await (const c of process.stdin) q += c; const sorting = process.argv.join(' ').includes('You sort requests'); const name = q.match(sorting ? /typed: .*machine (\w+)/ : /machine (\w+)/)?.[1]
const structured_output = sorting ? { action: 'create', thing: `machine ${name}`, design: '', reply: '', machine: true } : { say: `a test of ${name}`, code: readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'machines', `${name}.js`), 'utf8') }
console.log(JSON.stringify({ structured_output }))
