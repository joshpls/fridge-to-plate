import fs from 'node:fs';

interface TaxonomyUnit {
    id: string;
    name?: string;
    abbreviation?: string;
}

interface TaxonomyIngredient {
    id: string;
    name: string;
}

interface Taxonomy {
    units?: TaxonomyUnit[];
    ingredients?: TaxonomyIngredient[];
}

interface CorpusRecipe {
    id?: string;
    text: string;
}

const corpusPath = process.argv[2];
const taxonomyPath = process.argv[3];

if (!corpusPath || !taxonomyPath) {
    console.error('Usage: npx tsx scripts/benchmark-importer.ts <recipes.json> <taxonomy.json>');
    process.exit(1);
}

const recipes: CorpusRecipe[] = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
const taxonomy: Taxonomy = JSON.parse(fs.readFileSync(taxonomyPath, 'utf8'));

const sortedUnits = [...(taxonomy.units || [])].sort((a, b) => {
    const aLen = Math.max(a.name?.length || 0, a.abbreviation?.length || 0);
    const bLen = Math.max(b.name?.length || 0, b.abbreviation?.length || 0);
    return bLen - aLen;
});

const qtyRegex = /^((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\.\d+|\d+(?:\s*-\s*\d+)?))\s*(.*)/i;

const stats = {
    totalRecipes: recipes.length,
    missingTitle: 0,
    missingPrep: 0,
    missingCook: 0,
    missingServings: 0,
    missingCalories: 0,
    totalIngredientLines: 0,
    matchedIngredients: 0,
    unmappedIngredients: 0,
    missingUnits: 0,
};

const unmappedCounts = new Map<string, number>();
const missingUnitPhrases = new Map<string, number>();
const sampleUnmappedLines: string[] = [];

for (const entry of recipes) {
    const text = entry.text || '';
    const lines = text.split('\n').map(l => l.trim());
    const filtered = lines.filter(Boolean);
    if (filtered.length === 0) continue;

    const title = filtered.find(
        l => l.length > 3 && !/^(print|pin|share|★|\d|http|course|cuisine|author|prep|cook|total|yield|category)/i.test(l)
    );
    if (!title) stats.missingTitle++;
    if (!/(?:Prep\s*Time|Prep)[:\s]*(\d+)/i.test(text)) stats.missingPrep++;
    if (!/(?:Cook\s*Time|Cook)[:\s]*(\d+)/i.test(text)) stats.missingCook++;
    if (!/(?:Serving|Servings|Yield|Serves)[:\s]*(\d+)/i.test(text)) stats.missingServings++;
    if (!/Calories[:\s]*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*calories/i.test(text)) stats.missingCalories++;

    let mode: 'NONE' | 'INGREDIENTS' | 'INSTRUCTIONS' | 'NOTES' = 'NONE';

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (/^Ingredients/i.test(line)) { mode = 'INGREDIENTS'; continue; }
        if (/^(Instructions|Directions|Preparation|Method)/i.test(line)) { mode = 'INSTRUCTIONS'; continue; }
        if (/^(Notes|Recipe Notes)/i.test(line)) { mode = 'NOTES'; continue; }
        if (/^(Nutrition|Nutrition Information)/i.test(line)) { mode = 'NONE'; continue; }

        if (mode !== 'INGREDIENTS') continue;
        if (line.endsWith(':') || /^(For the|Topping|Base|Sauce|Filling|Dressing|For pasta)/i.test(line)) continue;
        if (line.toLowerCase() === 'scale') continue;

        stats.totalIngredientLines++;
        const cleanLine = line.replace(/^[\s•\-\d\.]+\.\s+/, '').replace(/^[\s•\-\*]+/, '').trim();
        const qtyMatch = cleanLine.match(qtyRegex);
        const amount = qtyMatch ? qtyMatch[1].trim() : '';
        const rest = qtyMatch ? qtyMatch[2].trim() : cleanLine;

        let matchedUnit = false;
        let searchText = rest;

        for (const u of sortedUnits) {
            const baseForms = [u.name, u.abbreviation]
            .filter((v): v is string => Boolean(v))
            .map(v => v.toLowerCase().trim());

            const forms = baseForms.flatMap(f => [f, `${f}s`, `${f}es`]);
            const hit = forms.find(f => new RegExp(`^${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(rest));
            if (hit) {
                matchedUnit = true;
                searchText = rest.replace(new RegExp(`^${hit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), '').trim();
                break;
            }
        }

        const cleanedIngredient = searchText
        .replace(/\([^)]+\)/g, '')
        .replace(/,\s*.*$/, '')
        .trim()
        .toLowerCase();

        const exact = (taxonomy.ingredients || []).find(i => i.name.toLowerCase() === cleanedIngredient);
        const partials = (taxonomy.ingredients || [])
        .filter(i => {
            const n = i.name.toLowerCase();
            return cleanedIngredient.includes(n) || n.includes(cleanedIngredient);
        })
        .sort((a, b) => b.name.length - a.name.length);

        const matchedIngredient = exact || partials[0];

        if (matchedIngredient) {
            stats.matchedIngredients++;
            if (amount && !matchedUnit) {
                stats.missingUnits++;
                const firstToken = rest.split(/\s+/)[0]?.toLowerCase() || '(none)';
                missingUnitPhrases.set(firstToken, (missingUnitPhrases.get(firstToken) || 0) + 1);
            }
        } else {
            stats.unmappedIngredients++;
            if (cleanedIngredient) {
                unmappedCounts.set(cleanedIngredient, (unmappedCounts.get(cleanedIngredient) || 0) + 1);
            }
            if (sampleUnmappedLines.length < 200) sampleUnmappedLines.push(cleanLine);
        }
    }
}

const topN = (map: Map<string, number>, n = 30) =>
[...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

const report = {
    stats,
    ingredientHitRate: stats.totalIngredientLines
    ? Number(((stats.matchedIngredients / stats.totalIngredientLines) * 100).toFixed(2))
    : 0,
    topUnmappedIngredients: topN(unmappedCounts, 40),
    topMissingUnitTokens: topN(missingUnitPhrases, 25),
    llmReviewSample: sampleUnmappedLines.slice(0, 75),
};

fs.writeFileSync('importer-tuning-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ stats: report.stats, ingredientHitRate: report.ingredientHitRate }, null, 2));
console.log('Wrote importer-tuning-report.json');
