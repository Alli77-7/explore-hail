import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = ['backend/src/server.js', 'frontend/node_modules/vite/bin/vite.js'];

if (!existsSync(new URL('../backend/node_modules/express', import.meta.url)) ||
    !existsSync(new URL('../frontend/node_modules/vite', import.meta.url))) {
  console.error('Dependencies are missing. Run npm run setup first.');
  process.exit(1);
}

// Thamudic letter recognition (ai/): started too when its Python setup and trained model are
// there (see ai/README.md). Without them the site runs and the translation page says the
// service is not available.
const aiDir = fileURLToPath(new URL('../ai/', import.meta.url));
const python = fileURLToPath(new URL(
  process.platform === 'win32' ? '../ai/.venv/Scripts/python.exe' : '../ai/.venv/bin/python', import.meta.url));
const aiPort = process.env.AI_PORT || '8000';
const withAi = existsSync(python) && existsSync(new URL('../ai/models/resnet18_best.pth', import.meta.url));
const aiUrl = process.env.AI_SERVICE_URL || `http://127.0.0.1:${aiPort}`;

const children = entries.map(entry => spawn(process.execPath, [fileURLToPath(new URL(`../${entry}`, import.meta.url))], {
  cwd: entry.startsWith('frontend/') ? fileURLToPath(new URL('../frontend/', import.meta.url)) : root,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'development', AI_SERVICE_URL: aiUrl },
}));

let ai = null;
if (withAi && !process.env.AI_SERVICE_URL) {
  ai = spawn(python, ['-m', 'uvicorn', 'src.app:app', '--host', '127.0.0.1', '--port', aiPort], {
    cwd: aiDir,
    stdio: 'inherit',
    env: { ...process.env, AI_ENV: 'development' },
  });
  // The site keeps running without it: the translation page then says recognition is off
  ai.on('error', error => console.error(`Letter recognition did not start: ${error.message}`));
  ai.on('exit', code => {
    if (!stopping) console.error(`Letter recognition stopped (code ${code}). Is port ${aiPort} free? Set AI_PORT to use another.`);
  });
} else if (!withAi) {
  console.log('Letter recognition is off: set up ai/ first (ai/README.md).');
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  ai?.kill();
  process.exitCode = code;
}

for (const child of children) {
  child.on('error', error => {
    console.error(error.message);
    shutdown(1);
  });
  child.on('exit', code => shutdown(code ?? 0));
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
