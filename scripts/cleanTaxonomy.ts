import fs from 'node:fs';
import path from 'node:path';

interface IngredientEntry {
    id: string;
    name: string;
    categoryId?: string | null;
    userId?: string | null;
    aliases?: string[];
}

interface TaxonomyFile {
    ingredients?: IngredientEntry[];
    units?: { id: string; name: string; abbreviation?: string | null }[];
    modifiers?: { id: string; name: string }[];
    recipeCategories?: { id: string; name: string }[];
}

const TYPO_FIXES: Record<string, string> = {
    frructose: 'Fructose',
    'creole mustard': 'Creole Mustard',
};

function canonicalKey(name: string): string {
    return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(fresh|dried|canned|frozen|boneless|skinless|raw|cooked|whole|forbidden)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .sort()
    .join(' ');
}

function main() {
    const inputPath = process.argv[2];
    if (!inputPath) {
        console.error('Usage: npx ts-node scripts/cleanTaxonomy.ts <path-to-taxonomy.json>');
        process.exit(1);
    }

    const raw: TaxonomyFile = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const ingredients = raw.ingredients ?? [];

    const byKey = new Map<string, IngredientEntry>();
    const mergedReport: Array<{ kept: string; merged: string; reason: string }> = [];
    const fixedTypos: Array<{ id: string; from: string; to: string }> = [];
    const uncategorized: Array<{ id: string; name: string; userId?: string | null }> = [];

    for (const entry of ingredients) {
        let name = entry.name.trim();
        const lower = name.toLowerCase();
        if (TYPO_FIXES[lower]) {
            fixedTypos.push({ id: entry.id, from: name, to: TYPO_FIXES[lower] });
            name = TYPO_FIXES[lower];
        }

        if (!entry.categoryId) {
            uncategorized.push({ id: entry.id, name, userId: entry.userId });
        }

        const key = canonicalKey(name);
        const existing = byKey.get(key);

        if (!existing) {
            byKey.set(key, {
                ...entry,
                name,
                aliases: [...new Set(entry.aliases ?? [])],
            });
        } else {
            // Prefer canonical/system entries (no userId) over user-scoped duplicates
            const keepIncoming = Boolean(existing.userId && !entry.userId);
            const winner = keepIncoming ? { ...entry, name } : existing;
            const loser = keepIncoming ? existing : { ...entry, name };

            const aliases = new Set<string>([
                ...(winner.aliases ?? []),
                                            ...(loser.aliases ?? []),
                                            loser.name,
            ]);
            aliases.delete(winner.name);
            winner.aliases = [...aliases];
            if (!winner.categoryId && loser.categoryId) {
                winner.categoryId = loser.categoryId;
            }

            byKey.set(key, winner);
            mergedReport.push({
                kept: winner.name,
                merged: loser.name,
                reason: keepIncoming ? 'promoted system entry' : 'canonical key match',
            });
        }
    }

    const outPath = path.join(
        path.dirname(inputPath),
                              `${path.basename(inputPath, '.json')}.cleaned.json`
    );

    fs.writeFileSync(
        outPath,
        JSON.stringify({ ...raw, ingredients: [...byKey.values()] }, null, 2)
    );

    console.log(`Wrote ${outPath} (${ingredients.length} -> ${byKey.size} ingredients)`);
    console.log(`Fixed typos: ${fixedTypos.length}`, fixedTypos);
    console.log(`Merged duplicates: ${mergedReport.length}`, mergedReport);
    console.log(`Uncategorized items (review manually): ${uncategorized.length}`, uncategorized);
}

main();
