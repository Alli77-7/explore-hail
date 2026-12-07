// Sets up the letter recognition service (ai/): a Python virtual environment with PyTorch
// for CPU and the packages in ai/requirements.txt. The trained model is in the repository
// (ai/models/resnet18_best.pth), so nothing has to be trained. Run: npm run setup:ai
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const aiDir = fileURLToPath(new URL('../ai/', import.meta.url));
const windows = process.platform === 'win32';
const venvPython = fileURLToPath(new URL(
  windows ? '../ai/.venv/Scripts/python.exe' : '../ai/.venv/bin/python', import.meta.url));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: aiDir, stdio: 'inherit', ...options });
  return result.status === 0;
}

// Python 3.10 to 3.13 (PyTorch has wheels for these)
function findPython() {
  const candidates = windows
    ? [['py', ['-3.13']], ['py', ['-3.12']], ['py', ['-3.11']], ['py', ['-3.10']], ['python', []]]
    : [['python3.13', []], ['python3.12', []], ['python3.11', []], ['python3.10', []], ['python3', []]];
  for (const [command, args] of candidates) {
    const check = spawnSync(command, [...args, '-c', 'import sys; print(sys.version_info[:2] >= (3, 10) and sys.version_info[:2] <= (3, 13))'],
      { encoding: 'utf8' });
    if (check.status === 0 && check.stdout.trim() === 'True') return [command, args];
  }
  return null;
}

if (!existsSync(venvPython)) {
  const python = findPython();
  if (!python) {
    console.error('Python 3.10 to 3.13 is needed for letter recognition: install it from python.org, then run npm run setup:ai again.');
    process.exit(1);
  }
  console.log('Making ai/.venv ...');
  if (!run(python[0], [...python[1], '-m', 'venv', '.venv'])) process.exit(1);
}

console.log('Installing PyTorch (CPU) and the AI packages. This downloads about 1 GB the first time.');
const pip = [venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check']];
if (!run(pip[0], [...pip[1], 'torch', 'torchvision', '--index-url', 'https://download.pytorch.org/whl/cpu'])) process.exit(1);
if (!run(pip[0], [...pip[1], '-r', 'requirements.txt'])) process.exit(1);

if (!existsSync(new URL('../ai/models/resnet18_best.pth', import.meta.url))) {
  console.error('ai/models/resnet18_best.pth is missing: pull the repository again, or train it (ai/README.md).');
  process.exit(1);
}
if (!run(venvPython, ['-c', 'from src.predict import LetterPredictor; LetterPredictor(); print("Letter recognition is ready.")'])) {
  process.exit(1);
}
