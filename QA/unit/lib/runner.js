'use strict';
// Minimal dependency-free runner: collects failures, prints a summary and sets
// a non-zero exit code so `npm test` fails CI on any broken case.
const assert = require('assert');

function createRunner(title) {
  let passed = 0;
  let failed = 0;
  let section = '';
  console.log(title);
  return {
    section(name) { section = name; console.log('\n  ' + name); },
    test(name, fn) {
      try {
        fn();
        passed++;
        console.log('    ok   - ' + name);
      } catch (err) {
        failed++;
        console.log('    FAIL - ' + (section ? section + ' › ' : '') + name);
        console.log('      ' + (err && err.stack ? err.stack.split('\n').slice(0, 5).join('\n      ') : String(err)));
      }
    },
    done() {
      console.log('\n' + passed + ' passed, ' + failed + ' failed');
      if (failed) process.exitCode = 1;
    }
  };
}

// Values from different vm sandboxes carry different prototypes; compare by value.
function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
function eq(actual, expected, message) {
  assert.deepStrictEqual(plain(actual), plain(expected), message);
}

module.exports = { createRunner, plain, eq };
