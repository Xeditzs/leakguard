import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const python = process.env.LEAKGUARD_PYTHON ||
  (existsSync('/opt/anaconda3/bin/python') ? '/opt/anaconda3/bin/python' : 'python3');

export function runWorker(script, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [fileURLToPath(script)], { stdio: ['pipe','pipe','pipe'], timeout: 90000 });
    const output = [];
    let diagnostic = '';
    child.stdout.on('data', chunk => output.push(chunk));
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-1500); });
    child.once('error', reject);
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') reject(err); });
    child.once('close', (code, signal) => {
      if (code !== 0) return reject(new Error('Python worker failed: ' + (diagnostic || signal || code)));
      resolve(Buffer.concat(output));
    });
    child.stdin.end(input);
  });
}
