// Runs the inscription letter recognition end to end without any database:
// AI service http://localhost:8100, backend (demo data) http://localhost:3301, site http://localhost:5190
// Needs ai/.venv and a trained model (see ai/README.md).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const ai = fileURLToPath(new URL('../ai/', import.meta.url));
const python = fileURLToPath(new URL(process.platform === 'win32' ? '../ai/.venv/Scripts/python.exe' : '../ai/.venv/bin/python', import.meta.url));
const env = { ...process.env, NODE_ENV: 'development' };
const children = [
  spawn(python, ['-m', 'uvicorn', 'src.app:app', '--port', '8100'], { cwd: ai, stdio: 'inherit', env }),
  spawn(process.execPath, ['backend/src/server.js'], {
    cwd: root, stdio: 'inherit',
    env: { ...env, PORT: '3301', DATABASE_MODE: 'demo', DB_HOST: '', DB_NAME: '', GOOGLE_MAPS_API_KEY: '', AI_SERVICE_URL: 'http://127.0.0.1:8100' },
  }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5190', '--strictPort', '--bypass-lock'], {
    cwd: fileURLToPath(new URL('../frontend/', import.meta.url)), stdio: 'inherit', env: { ...env, API_URL: 'http://localhost:3301' },
  }),
];
const stop = () => children.forEach(child => child.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach(child => child.on('exit', stop));
