import { useState } from 'react';
import { Sparkles, Clipboard, AlertTriangle, CheckCircle, HelpCircle, Copy } from 'lucide-react';
import toast from 'react-hot-toast';

interface SkippedItem {
    section: string;
    line: string;
}

interface MissingUnitItem {
    ingredientName: string;
    line: string;
}

interface RecipeImporterProps {
    taxonomy: any;
    canCopyDiagnostics?: boolean;
    onImport: (parsedData: any, skipped: SkippedItem[], missingUnits: MissingUnitItem[]) => void;
}

const UNICODE_FRACTIONS: Record<string, string> = {
    '¼': '1/4',
    '½': '1/2',
    '¾': '3/4',
    '⅐': '1/7',
    '⅑': '1/9',
    '⅒': '1/10',
    '⅓': '1/3',
    '⅔': '2/3',
    '⅕': '1/5',
    '⅖': '2/5',
    '⅗': '3/5',
    '⅘': '4/5',
    '⅙': '1/6',
    '⅚': '5/6',
    '⅛': '1/8',
    '⅜': '3/8',
    '⅝': '5/8',
    '⅞': '7/8',
};

const normalizeFractions = (input: string) => {
    let out = input;
    for (const [glyph, ascii] of Object.entries(UNICODE_FRACTIONS)) {
        out = out.replace(new RegExp(`(\\d)${glyph}`, 'g'), `$1 ${ascii}`);
        out = out.replaceAll(glyph, ascii);
    }
    return out;
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const RecipeImporter = ({
    taxonomy,
    canCopyDiagnostics = false,
    onImport,
}: RecipeImporterProps) => {
    const [isOpen, setIsOpen] = useState(false);
    const [pasteText, setPasteText] = useState('');
    const [skippedItems, setSkippedItems] = useState<SkippedItem[]>([]);
    const [missingUnitsList, setMissingUnitsList] = useState<MissingUnitItem[]>([]);
    const [matchedCount, setMatchedCount] = useState(0);
    const [hasImported, setHasImported] = useState(false);

    const handleCopyDiagnostics = async () => {
        const payload = {
            exportedAt: new Date().toISOString(),
            summary: {
                matchedIngredients: matchedCount,
                skippedCount: skippedItems.length,
                missingUnitsCount: missingUnitsList.length,
            },
            skippedItems,
            missingUnitsList,
            rawSampleLength: pasteText.length,
        };

        try {
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
            toast.success('Diagnostics copied to clipboard.');
        } catch {
            toast.error('Could not copy diagnostics.');
        }
    };

    const handleParse = () => {
        if (!pasteText.trim()) {
            toast.error('Please paste recipe text content!');
            return;
        }

        const normalizedText = normalizeFractions(pasteText);
        const lines = normalizedText.split('\n').map(l => l.trim());
        const filteredLines = lines.filter(Boolean);
        if (filteredLines.length === 0) return;

        // Isolate nutrition block if present to prevent blog/note false positives
        const nutritionIdx = filteredLines.findIndex(l => /^nutrition(\s+information)?$/i.test(l));
        const nutritionScope =
            nutritionIdx !== -1
                ? filteredLines.slice(nutritionIdx, nutritionIdx + 25).join('\n')
                : normalizedText;

        // 1. Title
        let title = '';
        let titleIndex = -1;
        for (let i = 0; i < filteredLines.length; i++) {
            if (
                filteredLines[i].length > 3 &&
                !/^(print|pin|share|★|\d|http|course|cuisine|author|prep|cook|total|yield|category)/i.test(filteredLines[i])
            ) {
                title = filteredLines[i].replace(/\|.*$/, '').trim();
                titleIndex = i;
                break;
            }
        }

        // 2. Description
        let description = '';
        if (titleIndex !== -1) {
            for (let i = titleIndex + 1; i < Math.min(filteredLines.length, titleIndex + 6); i++) {
                const line = filteredLines[i];
                if (
                    /^(prep|cook|total|yield|servings|ingredients|instructions|directions|course|cuisine|author|nutrition)/i.test(line) ||
                    line.includes('★') ||
                    /^\d+\.?\d*\s*from\s*\d+\s*reviews/i.test(line)
                ) {
                    break;
                }
                if (line.length > 25 && !line.includes(':') && !line.includes('Author')) {
                    description += (description ? ' ' : '') + line;
                }
            }
        }

        // 3. Meta
        const prepTime = normalizedText.match(/(?:Prep\s*Time|Prep)[:\s]*(\d+)/i)?.[1] || '';
        const cookTime = normalizedText.match(/(?:Cook\s*Time|Cook)[:\s]*(\d+)/i)?.[1] || '';
        const servings = normalizedText.match(/(?:Serving|Servings|Yield|Serves)[:\s]*(\d+(?:\s*-\s*\d+)?|\d+)/i)?.[1] || '';
        const author = normalizedText.match(/(?:Author|Adapted\s*from)[:\s]*(.*)/i)?.[1] || '';
        const method = normalizedText.match(/(?:Method)[:\s]*(.*)/i)?.[1] || '';
        const extractedCategory = normalizedText.match(/(?:Category|Course)[:\s]*(.*)/i)?.[1] || '';

        const urlMatch = normalizedText.match(/https?:\/\/[^\s]+/i);
        const sourceUrl = urlMatch && !urlMatch[0].includes('www.dotenvx.com') ? urlMatch[0] : '';

        let matchedCategoryId = '';
        if (extractedCategory && taxonomy?.recipeCategories) {
            const foundCat = taxonomy.recipeCategories.find((c: any) =>
                c.name.toLowerCase().includes(extractedCategory.trim().toLowerCase()) ||
                extractedCategory.trim().toLowerCase().includes(c.name.toLowerCase())
            );
            if (foundCat) matchedCategoryId = foundCat.id;
        }

        // 4. Nutrition
        const nutrition: any = {
            calories: '', carbohydrates: '', protein: '', fat: '', fiber: '', sugar: '', sodium: '', potassium: '',
            vitaminA: '', vitaminB6: '', vitaminC: '', vitaminE: '', calcium: '', iron: '', zinc: '',
            saturatedFat: '', polyunsaturatedFat: '', monounsaturatedFat: '', transFat: '', omega3: '', omega6: '',
        };

        const parseNutritionField = (regexes: RegExp[], targetKey: string) => {
            for (const rx of regexes) {
                const match = nutritionScope.match(rx);
                if (match && match[1]) {
                    const rawValue = match[1].trim();
                    if (targetKey === 'calories') {
                        nutrition[targetKey] = rawValue;
                    } else {
                        const rawUnit = match[2] ? match[2].trim().toLowerCase() : '';
                        let abbr = 'g';
                        if (rawUnit.includes('milligram') || rawUnit.startsWith('mg')) abbr = 'mg';
                        else if (rawUnit.includes('gram') || rawUnit.startsWith('g')) abbr = 'g';
                        else if (rawUnit.includes('%') || rawUnit.includes('dv') || rawUnit.includes('percent')) abbr = '% DV';
                        else if (targetKey === 'sodium') abbr = 'mg';
                        else if (targetKey.startsWith('vitamin') || ['calcium', 'iron', 'potassium', 'magnesium', 'zinc'].includes(targetKey)) abbr = '% DV';
                        nutrition[targetKey] = `${rawValue}${abbr}`;
                    }
                    break;
                }
            }
        };

        parseNutritionField([/Calories[:\s]*(\d+(?:\.\d+)?)/i, /(\d+(?:\.\d+)?)\s*calories/i], 'calories');
        parseNutritionField([/Carbohydrates[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?|%)?/i, /Carbs[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?|%)?/i], 'carbohydrates');
        parseNutritionField([/Protein[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'protein');
        parseNutritionField([/(?:Total\s*)?Fat[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'fat');
        parseNutritionField([/Fiber[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'fiber');
        parseNutritionField([/Sugar[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'sugar');
        parseNutritionField([/Sodium[:\s]*(\d+(?:\.\d+)?)\s*(mg|milligrams?|g|grams?)?/i], 'sodium');
        parseNutritionField([/Potassium[:\s]*(\d+(?:\.\d+)?)\s*(mg|milligrams?|%\s*DV|%)?/i], 'potassium');
        parseNutritionField([/Calcium[:\s]*(\d+(?:\.\d+)?)\s*(mg|milligrams?|%\s*DV|%)?/i], 'calcium');
        parseNutritionField([/Iron[:\s]*(\d+(?:\.\d+)?)\s*(mg|milligrams?|%\s*DV|%)?/i], 'iron');
        parseNutritionField([/Zinc[:\s]*(\d+(?:\.\d+)?)\s*(mg|milligrams?|%\s*DV|%)?/i], 'zinc');
        parseNutritionField([/Vitamin\s*A[:\s]*(\d+(?:\.\d+)?)\s*(%\s*DV|%|iu|ui)?/i], 'vitaminA');
        parseNutritionField([/Vitamin\s*B6[:\s]*(\d+(?:\.\d+)?)\s*(%\s*DV|%|mg)?/i], 'vitaminB6');
        parseNutritionField([/Vitamin\s*C[:\s]*(\d+(?:\.\d+)?)\s*(%\s*DV|%|mg)?/i], 'vitaminC');
        parseNutritionField([/Vitamin\s*E[:\s]*(\d+(?:\.\d+)?)\s*(%\s*DV|%|mg)?/i], 'vitaminE');
        parseNutritionField([/Saturated\s*Fat[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'saturatedFat');
        parseNutritionField([/Polyunsaturated\s*Fat[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'polyunsaturatedFat');
        parseNutritionField([/Monounsaturated\s*Fat[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'monounsaturatedFat');
        parseNutritionField([/Trans\s*Fat[:\s]*(\d+(?:\.\d+)?)\s*(g|grams?)?/i], 'transFat');
        parseNutritionField([/Omega\s*3[:\s]*(\d+(?:\.\d+)?)\s*(mg|g|%\s*DV)?/i], 'omega3');
        parseNutritionField([/Omega\s*6[:\s]*(\d+(?:\.\d+)?)\s*(mg|g|%\s*DV)?/i], 'omega6');

        // 5. Sections
        const parsedInstructions: string[] = [];
        const parsedNotes: string[] = [];
        const parsedIngredients: any[] = [];
        const unparsed: SkippedItem[] = [];
        const missingUnits: MissingUnitItem[] = [];

        let currentSection = 'Ingredients';
        let currentMode: 'NONE' | 'INGREDIENTS' | 'INSTRUCTIONS' | 'NOTES' = 'NONE';

        const sortedUnits = [...(taxonomy?.units || [])].sort((a: any, b: any) => {
            const aLen = Math.max(a.name?.length || 0, a.abbreviation?.length || 0);
            const bLen = Math.max(b.name?.length || 0, b.abbreviation?.length || 0);
            return bLen - aLen;
        });

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line) continue;

            if (/^Ingredients/i.test(line)) { currentMode = 'INGREDIENTS'; continue; }
            if (/^(Instructions|Directions|Preparation|Method)/i.test(line)) { currentMode = 'INSTRUCTIONS'; continue; }
            if (/^(Notes|Recipe Notes)/i.test(line)) { currentMode = 'NOTES'; continue; }
            if (/^(Nutrition|Nutrition Information)/i.test(line)) { currentMode = 'NONE'; continue; }

            if (currentMode === 'INGREDIENTS') {
                if (line.endsWith(':') || /^(For the|Topping|Base|Sauce|Filling|Dressing|For pasta)/i.test(line)) {
                    if (line.toLowerCase() !== 'scale') currentSection = line.replace(/:$/, '').trim();
                    continue;
                }
                if (line.toLowerCase() === 'scale') continue;

                const cleanLine = line.replace(/^[\s•\-\d\.]+\.\s+/, '').replace(/^[\s•\-\*]+/, '').trim();
                const qtyRegex = /^((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\.\d+|\d+(?:\s*-\s*\d+)?))\s*(.*)/i;
                const qtyMatch = cleanLine.match(qtyRegex);

                const amount = qtyMatch ? qtyMatch[1].trim() : '';
                const restOfLine = qtyMatch ? qtyMatch[2].trim() : cleanLine;

                let matchedUnit: any = null;
                let searchIngredientText = restOfLine;

                for (const u of sortedUnits) {
                    const baseForms = [u.name, u.abbreviation]
                        .filter((v): v is string => Boolean(v))
                        .map(v => v.toLowerCase().trim());

                    const forms = baseForms.flatMap(f => {
                        const irregular = f === 'leaf' ? ['leaves'] : f === 'loaf' ? ['loaves'] : [];
                        return [f, `${f}s`, `${f}es`, ...irregular];
                    });

                    let found = false;
                    for (const form of forms) {
                        const regex = new RegExp(`^${escapeRegex(form)}\\.?\\b`, 'i');
                        if (regex.test(restOfLine)) {
                            matchedUnit = u;
                            searchIngredientText = restOfLine.replace(regex, '').trim();
                            found = true;
                            break;
                        }
                    }
                    if (found) break;
                }

                searchIngredientText = searchIngredientText
                    .replace(/\([^)]+\)/g, '')
                    .replace(/,\s*.*$/, '')
                    .trim()
                    .toLowerCase();

                let matchedIngredient = null;
                if (taxonomy?.ingredients) {
                    matchedIngredient = taxonomy.ingredients.find(
                        (ing: any) => ing.name.toLowerCase() === searchIngredientText
                    );
                    if (!matchedIngredient) {
                        const potentialMatches = taxonomy.ingredients.filter((ing: any) => {
                            const ingNameLower = ing.name.toLowerCase();
                            return searchIngredientText.includes(ingNameLower) || ingNameLower.includes(searchIngredientText);
                        });
                        if (potentialMatches.length > 0) {
                            potentialMatches.sort((a: any, b: any) => b.name.length - a.name.length);
                            matchedIngredient = potentialMatches[0];
                        }
                    }
                }

                const matchedModifier = taxonomy?.modifiers?.find((m: any) => {
                    const modName = m.name?.trim().toLowerCase();
                    if (!modName) return false;
                    return new RegExp(`\\b${escapeRegex(modName)}\\b`, 'i').test(cleanLine);
                });

                if (matchedIngredient) {
                    if (amount && !matchedUnit) {
                        missingUnits.push({ ingredientName: matchedIngredient.name, line: cleanLine });
                    }
                    parsedIngredients.push({
                        id: `imported-${Math.random().toString(36).substring(7)}`,
                        ingredientId: matchedIngredient.id,
                        amount: amount || '1',
                        unitId: matchedUnit ? matchedUnit.id : '',
                        modifierId: matchedModifier ? matchedModifier.id : '',
                        sectionName: currentSection === 'Ingredients' ? '' : currentSection,
                    });
                } else {
                    unparsed.push({ section: currentSection, line });
                }
            }

            if (currentMode === 'INSTRUCTIONS') {
                const cleanIns = line.replace(/^\d+[\.\s\-]+/, '').trim();
                if (cleanIns && cleanIns.length > 5 && !/^(notes|nutrition)/i.test(cleanIns)) {
                    parsedInstructions.push(cleanIns);
                }
            }

            if (currentMode === 'NOTES') {
                const cleanNote = line.replace(/^[\s•\-\*]+/, '').trim();
                if (cleanNote && !/^(nutrition)/i.test(cleanNote)) {
                    parsedNotes.push(cleanNote);
                }
            }
        }

        const aggregatedResult = {
            name: title,
            description,
            prepTime,
            cookTime,
            servings,
            originalAuthor: author.trim(),
            sourceUrl: sourceUrl.trim(),
            method: method.trim(),
            categoryId: matchedCategoryId,
            instructions: parsedInstructions.join('\n\n'),
            notes: parsedNotes.join('\n\n'),
            ingredients: parsedIngredients,
            nutrition,
        };

        setMatchedCount(parsedIngredients.length);
        setSkippedItems(unparsed);
        setMissingUnitsList(missingUnits);
        setHasImported(true);
        onImport(aggregatedResult, unparsed, missingUnits);
        toast.success('Fields auto-populated from paste data!');
    };

    return (
        <div className="w-full bg-white dark:bg-gray-900 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-3xl p-4 sm:p-5 mb-6 transition-all shadow-sm">
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className="w-full flex items-center justify-between text-left font-black text-gray-800 dark:text-gray-100 text-base sm:text-lg focus:outline-none"
            >
                <div className="flex items-center gap-2.5 text-orange-500 dark:text-orange-400">
                    <Sparkles className="w-5 h-5 animate-pulse" />
                    <span>⚡ Paste & Auto-Populate Recipe</span>
                </div>
                <span className="text-xs bg-gray-100 dark:bg-gray-800 px-2.5 py-1 rounded-lg text-gray-500 font-bold">
                    {isOpen ? 'Collapse' : 'Expand'}
                </span>
            </button>

            {isOpen && (
                <div className="mt-4 animate-in fade-in duration-200">
                    <p className="text-xs text-gray-400 font-medium mb-3">
                        For best results, include <strong>Ingredients</strong> and <strong>Instructions</strong> headers with one ingredient per line. Anything unmapped or missing a unit is flagged below for quick review.
                    </p>

                    <div className="relative">
                        <textarea
                            value={pasteText}
                            onChange={(e) => setPasteText(e.target.value)}
                            placeholder="Paste recipe text here..."
                            className="w-full h-44 p-4 rounded-2xl border-2 border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-950 focus:border-orange-500 outline-none font-medium text-sm text-gray-700 dark:text-gray-300 transition-colors"
                        />
                        {pasteText && (
                            <button
                                type="button"
                                onClick={() => setPasteText('')}
                                className="absolute bottom-3 right-3 text-xs bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-400 px-2.5 py-1 rounded-xl font-bold hover:bg-gray-300 transition-colors"
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={handleParse}
                        className="w-full mt-3 py-3.5 bg-orange-500 hover:bg-orange-600 text-white font-black rounded-xl shadow-md flex items-center justify-center gap-2 text-sm sm:text-base active:scale-[0.99] transition-all"
                    >
                        <Clipboard className="w-4 h-4" />
                        Parse & Populate Content
                    </button>

                    {hasImported && (
                        <div className="mt-4 border border-gray-100 dark:border-gray-800 rounded-2xl p-4 bg-gray-50 dark:bg-gray-950/40">
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <h4 className="text-xs font-black uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
                                    <CheckCircle className="w-3.5 h-3.5 text-green-500" /> Synchronization Status Summary
                                </h4>
                                {canCopyDiagnostics && (
                                    <button
                                        type="button"
                                        onClick={handleCopyDiagnostics}
                                        className="text-xs font-bold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-2.5 py-1 rounded-lg flex items-center gap-1 hover:border-orange-400 transition-colors"
                                    >
                                        <Copy className="w-3 h-3" />
                                        Copy Diagnostics
                                    </button>
                                )}
                            </div>

                            {skippedItems.length > 0 && (
                                <div className="space-y-2 mb-3">
                                    <div className="flex gap-2 items-start bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-400 p-3 rounded-xl text-xs font-semibold leading-relaxed">
                                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                        <div>
                                            <strong className="font-bold block mb-0.5">Unmapped items requiring review:</strong>
                                            These lines didn't match your ingredient database and were skipped.
                                        </div>
                                    </div>
                                    <div className="max-h-36 overflow-y-auto border border-gray-200 dark:border-gray-800 rounded-xl divide-y divide-gray-100 dark:divide-gray-800 bg-white dark:bg-gray-900 text-xs text-gray-600 dark:text-gray-400 font-bold">
                                        {skippedItems.map((item, idx) => (
                                            <div key={idx} className="p-2 flex items-center justify-between gap-3">
                                                <span className="truncate italic">{item.line}</span>
                                                <span className="shrink-0 bg-orange-100 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 font-black px-1.5 py-0.5 rounded text-[10px] uppercase">
                                                    {item.section}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {missingUnitsList.length > 0 && (
                                <div className="space-y-2">
                                    <div className="flex gap-2 items-start bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/30 text-blue-800 dark:text-blue-400 p-3 rounded-xl text-xs font-semibold leading-relaxed">
                                        <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                        <div>
                                            <strong className="font-bold block mb-0.5">Missing Units:</strong>
                                            Ingredient matched, but the unit was left blank for you to pick.
                                        </div>
                                    </div>
                                    <div className="max-h-36 overflow-y-auto border border-gray-200 dark:border-gray-800 rounded-xl divide-y divide-gray-100 dark:divide-gray-800 bg-white dark:bg-gray-900 text-xs text-gray-600 dark:text-gray-400 font-bold">
                                        {missingUnitsList.map((item, idx) => (
                                            <div key={idx} className="p-2 flex items-center justify-between gap-3">
                                                <span className="truncate italic">{item.line}</span>
                                                <span className="shrink-0 text-blue-600 dark:text-blue-400 font-black">
                                                    {item.ingredientName}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {skippedItems.length === 0 && missingUnitsList.length === 0 && (
                                <p className="text-xs text-green-600 dark:text-green-400 font-bold flex items-center gap-1">
                                    🎉 Perfect Sync! All components, ingredients, and units parsed successfully.
                                </p>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
