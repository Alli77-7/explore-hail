// Runs the site against the throwaway test database (explore_hail_test) built by `npm --prefix backend test`.
// Backend: http://localhost:3101   Site: http://localhost:5180
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const env = { ...process.env, NODE_ENV: 'development' };
const children = [
  spawn(process.execPath, ['backend/src/server.js'], { cwd: root, stdio: 'inherit', env: { ...env, DB_NAME: 'explore_hail_test', PORT: '3101', DATABASE_MODE: 'mysql', GOOGLE_MAPS_API_KEY: '' } }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5180', '--strictPort'], { cwd: fileURLToPath(new URL('../frontend/', import.meta.url)), stdio: 'inherit', env: { ...env, API_URL: 'http://localhost:3101' } }),
];
const stop = () => children.forEach(child => child.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach(child => child.on('exit', stop));
