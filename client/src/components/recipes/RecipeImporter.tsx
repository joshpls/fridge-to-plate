import { useState } from 'react';
import { Sparkles, Clipboard, AlertTriangle, CheckCircle, HelpCircle, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  normalizeFractions,
  parseRecipeText,
  type MissingUnitItem,
  type SkippedItem,
} from '../../utils/parseRecipeText';

interface RecipeImporterProps {
  taxonomy: any;
  canCopyDiagnostics?: boolean;
  onImport: (parsedData: any, skipped: SkippedItem[], missingUnits: MissingUnitItem[]) => void;
}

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

    const parsed = parseRecipeText(pasteText, taxonomy);

    // Scope nutrition extraction to the Nutrition block when present to avoid blog/note false positives
    const normalizedText = normalizeFractions(pasteText);
    const filteredLines = normalizedText.split('\n').map((l) => l.trim()).filter(Boolean);
    const nutritionIdx = filteredLines.findIndex((l) => /^nutrition(\s+information)?$/i.test(l));
    const nutritionScope =
      nutritionIdx !== -1
        ? filteredLines.slice(nutritionIdx, nutritionIdx + 25).join('\n')
        : normalizedText;

    const nutrition: Record<string, string> = { ...parsed.nutrition };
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
            else if (
              targetKey.startsWith('vitamin') ||
              ['calcium', 'iron', 'potassium', 'magnesium', 'zinc'].includes(targetKey)
            ) {
              abbr = '% DV';
            }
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

    const ingredientsWithIds = parsed.ingredients.map((ing, idx) => ({
      id: `imported-${Date.now()}-${idx}`,
      ingredientId: ing.ingredientId,
      amount: ing.amount,
      unitId: ing.unitId,
      modifierId: ing.modifierId,
      sectionName: ing.sectionName,
    }));

    const aggregatedResult = {
      name: parsed.name,
      description: parsed.description,
      prepTime: parsed.prepTime,
      cookTime: parsed.cookTime,
      servings: parsed.servings,
      originalAuthor: parsed.originalAuthor,
      sourceUrl: parsed.sourceUrl,
      method: parsed.method,
      categoryId: parsed.categoryId,
      instructions: parsed.instructions,
      notes: parsed.notes,
      ingredients: ingredientsWithIds,
      nutrition,
    };

    setMatchedCount(ingredientsWithIds.length);
    setSkippedItems(parsed.skipped);
    setMissingUnitsList(parsed.missingUnits);
    setHasImported(true);
    onImport(aggregatedResult, parsed.skipped, parsed.missingUnits);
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
                      These lines didn&apos;t match your ingredient database and were skipped.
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
