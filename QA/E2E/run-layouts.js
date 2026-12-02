// Runs the existing E2E suite once per store layout style (E2E_LAYOUT → ?layout=x).
// Usage: npm run e2e:layouts            (all specs × classic, cinematic, gallery, night)
//        npm run e2e:layouts -- cart     (extra args go to `playwright test`)
const { spawnSync } = require('child_process');

const layouts = ['classic', 'cinematic', 'gallery', 'night'];
const extra = process.argv.slice(2);
let failed = [];
for (const layout of layouts) {
  console.log(`\n===== E2E · layout=${layout} =====`);
  const r = spawnSync('npx', ['playwright', 'test', ...extra], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, E2E_LAYOUT: layout }
  });
  if (r.status !== 0) failed.push(layout);
}
if (failed.length) {
  console.error(`\nFailed layouts: ${failed.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('\nAll layouts passed.');
}
