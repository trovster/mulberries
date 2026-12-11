import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const extension = fs.readFileSync(new URL('../src/engine/performance.js', import.meta.url), 'utf8');
function labels() {
  const ctx = vm.createContext({});
  vm.runInContext(`
    let lastCameraKey = 'camera-a', calls = 0;
    function labelsOut(flags) { calls++; return [{ camera: lastCameraKey, ...flags }]; }
    ${extension}
  `, ctx);
  return (script: string) => vm.runInContext(script, ctx);
}

test('traffic frames reuse labels while the camera and selected options stay fixed', () => {
  const run = labels();
  run('const first = labelsOut({road:true, plot:false, type:false})');
  for (let i = 0; i < 30; i++) assert.equal(run('labelsOut({road:true, plot:false, type:false}) === first'), true);
  assert.equal(run('calls'), 1);
});

test('a changed projection or checkbox updates the labels before reusing them', () => {
  const run = labels();
  run('labelsOut({road:true})');
  run("lastCameraKey = 'camera-b'");
  assert.equal(run('labelsOut({road:true})[0].camera'), 'camera-b');
  assert.equal(run('labelsOut({road:true, plot:true})[0].plot'), true);
  assert.equal(run('labelsOut({road:true, type:true})[0].type'), true);
  assert.equal(run('labelsOut({road:true, type:true})[0].plot'), undefined);
  assert.equal(run('calls'), 4);
});

test('turning labels off invalidates the previous selection', () => {
  const run = labels();
  run('labelsOut({road:true, plot:true})');
  assert.equal(run('labelsOut({road:false, plot:false, type:false})[0].road'), false);
  run('labelsOut({})');
  assert.equal(run('calls'), 2);
});
