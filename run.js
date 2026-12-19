#!/usr/bin/env node
// Usage: node run.js                 -> run all *.test.js in ./tests
//        node run.js tests/a.test.js -> run one file
//        HEADED=1 node run.js        -> show the browser
const fs = require('fs');
const path = require('path');
const { WebDriver, By } = require('./lib/driver');
const assert = require('assert/strict');

let files = process.argv.slice(2);
if (!files.length) {
  const dir = path.join(__dirname, 'tests');
  files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
}

const tests = [];
let current;
global.test = (name, fn) => tests.push({ name, fn, file: current });
global.By = By;
global.assert = assert;
for (const f of files) {
  current = path.basename(f);
  require(path.resolve(f));
}

(async () => {
  let failed = 0;
  for (const t of tests) {
    const start = Date.now();
    let driver;
    try {
      driver = await WebDriver.launch(); // fresh browser for every test
      await t.fn(driver);
      console.log(`  \x1b[32mPASS\x1b[0m  ${t.file} > ${t.name} (${Date.now() - start}ms)`);
    } catch (e) {
      failed++;
      console.log(`  \x1b[31mFAIL\x1b[0m  ${t.file} > ${t.name}`);
      console.log('        ' + String(e.stack || e).split('\n').join('\n        '));
      if (driver) {
        const shot = path.join('screenshots', t.name.replace(/[^\w-]+/g, '_') + '.png');
        await driver.screenshot(shot).then(() => console.log(`        screenshot: ${shot}`), () => {});
      }
    } finally {
      await driver?.quit();
    }
  }
  console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
