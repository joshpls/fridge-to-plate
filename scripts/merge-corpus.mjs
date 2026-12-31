// scripts/merge-corpus.mjs
// Usage: node scripts/merge-corpus.mjs ./recipes.json ./Downloads/recipes-corpus-120.json
import fs from 'node:fs';

const [masterPath, incomingPath] = process.argv.slice(2);
const master = fs.existsSync(masterPath) ? JSON.parse(fs.readFileSync(masterPath, 'utf8')) : [];
const incoming = JSON.parse(fs.readFileSync(incomingPath, 'utf8'));

const byId = new Map(master.map(item => [item.id, item]));
let added = 0;

for (const item of incoming) {
    if (!item?.text) continue;
    let id = item.id || `recipe-${byId.size + 1}`;
    let suffix = 2;
    while (byId.has(id) && byId.get(id).text !== item.text) {
        id = `${item.id}-${suffix++}`;
    }
    if (!byId.has(id)) {
        byId.set(id, { id, text: item.text });
        added++;
    }
}

const merged = [...byId.values()];
fs.writeFileSync(masterPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
console.log(`Merged +${added} new recipes (total: ${merged.length})`);
