// Copies the Routes Kenya web assets into ./www for Capacitor native Android & iOS builds
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const outDir = path.join(root, 'www');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const itemsToCopy = [
  'index.html',
  'manifest.json',
  'sw.js',
  'assets',
  'css',
  'data',
  'js',
];

for (const item of itemsToCopy) {
  const src = path.join(root, item);
  const dst = path.join(outDir, item);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true });
  }
}

console.log('Prepared ./www for Capacitor native build.');
