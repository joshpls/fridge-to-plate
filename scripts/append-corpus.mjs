import fs from 'node:fs';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const outPath = process.argv[2] || './recipes.json';

const slugify = (text) => {
  const firstLine = (text.split('\n').map(l => l.trim()).find(Boolean) || 'recipe');
  return firstLine
    .toLowerCase()
    .replace(/\|.*$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || `recipe-${Date.now()}`;
};

const loadCorpus = (filePath) => {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  return raw ? JSON.parse(raw) : [];
};

const rl = readline.createInterface({ input, output });
console.log('Paste a recipe, then enter a line with ONLY END (or Ctrl+C to quit):');

const chunks = [];
for await (const line of rl) {
  if (line.trim() === 'END') break;
  chunks.push(line);
}
rl.close();

const text = chunks.join('\n').trim();
if (!text) {
  console.log('Nothing to append.');
  process.exit(0);
}

const corpus = loadCorpus(outPath);
const baseId = slugify(text);
let id = baseId;
let suffix = 2;
const existingIds = new Set(corpus.map(r => r.id));
while (existingIds.has(id)) {
  id = `${baseId}-${suffix++}`;
}

corpus.push({ id, text });
fs.writeFileSync(outPath, `${JSON.stringify(corpus, null, 2)}\n`, 'utf8');
console.log(`Appended "${id}" to ${outPath} (total: ${corpus.length})`);
