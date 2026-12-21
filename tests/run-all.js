// Everything CI runs, in parallel: H1 at 2 viewports × with/without the account store, plus TC-SCN-901.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).map(f => 'tests/' + f);
const jobs = [];
for (const [w, h] of [[390, 844], [1280, 800]]) for (const acc of ['1', '0'])
  jobs.push({ name: `H1 ${w}×${h}, ${acc === '1' ? 'có' : 'không có'} kho tài khoản`, args: ['--test', '--test-reporter=tap', '--test-concurrency=2', ...files], env: { H1_W: w, H1_H: h, H1_ACCOUNT: acc } });
jobs.push({ name: 'TC-SCN-901', args: ['tests/sim/run-sim.js', '--check'], env: {} });

Promise.all(jobs.map(j => new Promise(done => {
  let out = ''; const p = spawn(process.execPath, j.args, { cwd: ROOT, env: { ...process.env, ...j.env } });
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', code => {
    const n = k => (out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1];
    console.log(`${code ? 'HỎNG' : 'ĐẠT '}  ${j.name}${n('tests') ? `: ${n('pass')}/${n('tests')} đạt, ${n('skipped')} bỏ qua, ${n('fail')} hỏng` : ''}`);
    if (code) console.log(out);
    done(code);
  });
}))).then(codes => process.exit(codes.some(Boolean) ? 1 : 0));
