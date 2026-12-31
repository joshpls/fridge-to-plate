export interface TaxonomyUnit {
  id: string;
  name: string;
  abbreviation?: string | null;
  aliases?: string[];
}

export interface TaxonomyIngredient {
  id: string;
  name: string;
  categoryId?: string | null;
  userId?: string | null;
  aliases?: string[];
}

export interface TaxonomyModifier {
  id: string;
  name: string;
}

export interface Taxonomy {
  units?: TaxonomyUnit[];
  ingredients?: TaxonomyIngredient[];
  modifiers?: TaxonomyModifier[];
  recipeCategories?: { id: string; name: string }[];
}

export interface SkippedItem {
  section: string;
  line: string;
}

export interface MissingUnitItem {
  ingredientName: string;
  line: string;
}

export interface ParsedIngredient {
  ingredientId: string;
  amount: string;
  hasExplicitAmount: boolean;
  unitId: string;
  modifierId: string;
  sectionName: string;
  rawLine: string;
}

export interface ParsedRecipeResult {
  name: string;
  description: string;
  prepTime: string;
  cookTime: string;
  servings: string;
  originalAuthor: string;
  sourceUrl: string;
  method: string;
  categoryId: string;
  instructions: string;
  notes: string;
  ingredients: ParsedIngredient[];
  skipped: SkippedItem[];
  missingUnits: MissingUnitItem[];
  nutrition: Record<string, string>;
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

const IRREGULAR_UNIT_FORMS: Record<string, string[]> = {
  leaf: ['leaf', 'leaves'],
  loaf: ['loaf', 'loaves'],
  clove: ['clove', 'cloves'],
  bunch: ['bunch', 'bunches'],
  pinch: ['pinch', 'pinches'],
  dash: ['dash', 'dashes'],
  box: ['box', 'boxes'],
  can: ['can', 'cans'],
  stalk: ['stalk', 'stalks'],
  sprig: ['sprig', 'sprigs'],
};

const STOP_QUALIFIERS = new Set([
  'fresh',
  'dried',
  'canned',
  'frozen',
  'boneless',
  'skinless',
  'raw',
  'cooked',
  'chopped',
  'diced',
  'minced',
  'sliced',
  'grated',
  'shredded',
  'organic',
  'whole',
]);

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeFractions(text: string): string {
  let out = text;
  for (const [glyph, ascii] of Object.entries(UNICODE_FRACTIONS)) {
    // Turn "1½" into "1 1/2" so qtyRegex captures the whole mixed number
    out = out.replace(new RegExp(`(\\d)\\s*${escapeRegex(glyph)}`, 'g'), `$1 ${ascii}`);
    out = out.replace(new RegExp(escapeRegex(glyph), 'g'), ascii);
  }
  return out;
}

function buildUnitForms(unit: TaxonomyUnit): string[] {
  const rawForms = new Set<string>();
  const regexForms = new Set<string>();

  const add = (val?: string | null) => {
    if (!val) return;
    const cleaned = val.trim().toLowerCase().replace(/\.+$/, '');
    if (!cleaned) return;
    rawForms.add(cleaned);
    if (IRREGULAR_UNIT_FORMS[cleaned]) {
      IRREGULAR_UNIT_FORMS[cleaned].forEach((f) => rawForms.add(f));
    } else if (cleaned.length > 2 && !cleaned.endsWith('s')) {
      rawForms.add(`${cleaned}s`);
    }
  };

  add(unit.name);

  if (unit.abbreviation && unit.abbreviation.length <= 5) {
    const abbr = unit.abbreviation.trim().toLowerCase().replace(/\.+$/, '');
    if (abbr) {
      rawForms.add(abbr);
      regexForms.add(`${escapeRegex(abbr)}\\.`);
    }
  } else {
    add(unit.abbreviation);
  }

  unit.aliases?.forEach(add);

  for (const form of rawForms) {
    regexForms.add(escapeRegex(form));
  }

  return [...regexForms].sort((a, b) => b.length - a.length);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_QUALIFIERS.has(t));
}

function matchIngredient(
  candidate: string,
  ingredients: TaxonomyIngredient[]
): TaxonomyIngredient | null {
  const norm = candidate.trim().toLowerCase();
  if (!norm) return null;

  // 1. Exact name or alias match
  for (const ing of ingredients) {
    if (ing.name.toLowerCase() === norm) return ing;
    if (ing.aliases?.some((a) => a.toLowerCase() === norm)) return ing;
  }

  // 2. Token-overlap + length-weighted fallback (avoids blind 2-way includes)
  const candTokens = new Set(tokenize(norm));
  if (candTokens.size === 0) return null;

  let best: { ing: TaxonomyIngredient; score: number } | null = null;
  for (const ing of ingredients) {
    const names = [ing.name, ...(ing.aliases || [])];
    for (const n of names) {
      const nLower = n.toLowerCase();
      const ingTokens = tokenize(nLower);
      if (ingTokens.length === 0) continue;

      const overlap = ingTokens.filter((t) => candTokens.has(t)).length;
      if (overlap === 0) continue;

      const coverage = overlap / ingTokens.length;
      const precision = overlap / candTokens.size;
      const exactSub = norm.includes(nLower) ? 0.25 : 0;
      const score =
        coverage * 0.5 +
        precision * 0.35 +
        exactSub +
        Math.min(nLower.length, 30) * 0.002;

      if (coverage >= 0.6 && (!best || score > best.score)) {
        best = { ing, score };
      }
    }
  }

  return best?.ing ?? null;
}

export function parseRecipeText(pasteText: string, taxonomy: Taxonomy): ParsedRecipeResult {
  const normalizedText = normalizeFractions(pasteText).replace(
    /\b(\d+)\s+and\s+(\d+\/\d+)\b/gi,
    '$1 $2'
  );
  const lines = normalizedText.split('\n').map((l) => l.trim());
  const filteredLines = lines.filter(Boolean);

  let title = '';
  let titleIndex = -1;
  for (let i = 0; i < filteredLines.length; i++) {
    if (
      filteredLines[i].length > 3 &&
      !/^(print|pin|share|★|\d|http|course|cuisine|author|prep|cook|total|yield|category)/i.test(
        filteredLines[i]
      )
    ) {
      title = filteredLines[i].replace(/\|.*$/, '').trim();
      titleIndex = i;
      break;
    }
  }

  let description = '';
  if (titleIndex !== -1) {
    for (let i = titleIndex + 1; i < Math.min(filteredLines.length, titleIndex + 6); i++) {
      const line = filteredLines[i];
      if (
        /^(prep|cook|total|yield|servings|ingredients|instructions|directions|course|cuisine|author|nutrition)/i.test(
          line
        ) ||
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

  const prepTime = normalizedText.match(/(?:Prep\s*Time|Prep)[:\s]*(\d+)/i)?.[1] || '';
  const cookTime = normalizedText.match(/(?:Cook\s*Time|Cook)[:\s]*(\d+)/i)?.[1] || '';
  const servings =
    normalizedText.match(
      /(?:Serving|Servings|Yield|Serves)[:\s]*(\d+(?:\s*-\s*\d+)?|\d+)/i
    )?.[1] || '';
  const originalAuthor = (
    normalizedText.match(/(?:Author|Adapted\s*from)[:\s]*(.*)/i)?.[1] || ''
  ).trim();
  const method = (normalizedText.match(/(?:Method)[:\s]*(.*)/i)?.[1] || '').trim();
  const extractedCategory = (
    normalizedText.match(/(?:Category|Course)[:\s]*(.*)/i)?.[1] || ''
  ).trim();

  const urlMatch = normalizedText.match(/https?:\/\/[^\s]+/i);
  const sourceUrl =
    urlMatch && !urlMatch[0].includes('www.dotenvx.com') ? urlMatch[0].trim() : '';

  let categoryId = '';
  if (extractedCategory && taxonomy?.recipeCategories) {
    const catLower = extractedCategory.toLowerCase();
    const found = taxonomy.recipeCategories.find(
      (c) =>
        c.name.toLowerCase().includes(catLower) ||
        catLower.includes(c.name.toLowerCase())
    );
    if (found) categoryId = found.id;
  }

  const nutrition: Record<string, string> = {
    calories: '',
    carbohydrates: '',
    protein: '',
    fat: '',
    fiber: '',
    sugar: '',
    sodium: '',
    potassium: '',
    vitaminA: '',
    vitaminB6: '',
    vitaminC: '',
    vitaminE: '',
    calcium: '',
    iron: '',
    zinc: '',
    saturatedFat: '',
    polyunsaturatedFat: '',
    monounsaturatedFat: '',
    transFat: '',
    omega3: '',
    omega6: '',
  };

  const unitsWithForms = [...(taxonomy?.units || [])]
    .map((u) => ({ unit: u, forms: buildUnitForms(u) }))
    .filter((entry) => entry.forms.length > 0)
    .sort((a, b) => (b.forms[0]?.length ?? 0) - (a.forms[0]?.length ?? 0));

  const parsedInstructions: string[] = [];
  const parsedNotes: string[] = [];
  const ingredients: ParsedIngredient[] = [];
  const skipped: SkippedItem[] = [];
  const missingUnits: MissingUnitItem[] = [];

  let currentSection = 'Ingredients';
  let currentMode: 'NONE' | 'INGREDIENTS' | 'INSTRUCTIONS' | 'NOTES' = 'NONE';

  for (const line of lines) {
    if (!line) continue;

    if (/^Ingredients/i.test(line)) {
      currentMode = 'INGREDIENTS';
      continue;
    }
    if (/^(Instructions|Directions|Preparation|Method)/i.test(line)) {
      currentMode = 'INSTRUCTIONS';
      continue;
    }
    if (/^(Notes|Recipe Notes)/i.test(line)) {
      currentMode = 'NOTES';
      continue;
    }
    if (/^(Nutrition|Nutrition Information)/i.test(line)) {
      currentMode = 'NONE';
      continue;
    }

    if (currentMode === 'INGREDIENTS') {
      if (line.toLowerCase() === 'scale') continue;

      const isSubHeader =
        line.endsWith(':') ||
        /^(For the|Topping|Base|Sauce|Filling|Dressing|For pasta)/i.test(line) ||
        (!/^\d|^[•\-*]/.test(line) &&
          /\b(batter|topping|crumb|streusel|glaze|frosting|icing|filling|sauce|crust|dough)\b$/i.test(
            line
          ) &&
          line.split(/\s+/).length <= 4);

      if (isSubHeader) {
        currentSection = line.replace(/:$/, '').trim();
        continue;
      }

      const cleanLine = line
        .replace(/^[\s•\-\d\.]+\.\s+/, '')
        .replace(/^[\s•\-\*]+/, '')
        .trim();

      const qtyMatch = cleanLine.match(
        /^((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\.\d+|\d+(?:\s*-\s*\d+)?))\s*(.*)/i
      );
      const hasExplicitAmount = Boolean(qtyMatch);
      const amount = qtyMatch ? qtyMatch[1].trim() : '';
      let restOfLine = qtyMatch ? qtyMatch[2].trim() : cleanLine;

      let matchedUnit: TaxonomyUnit | null = null;
      for (const { unit, forms } of unitsWithForms) {
        const pattern = forms.join('|');
        const regex = new RegExp(`^(?:${pattern})(?=\\s|$)`, 'i');
        if (regex.test(restOfLine)) {
          matchedUnit = unit;
          restOfLine = restOfLine.replace(regex, '').trim();
          break;
        }
      }

      const candidateName = restOfLine
        .replace(/\([^)]+\)/g, ' ')
        .replace(/,\s*.*$/, '')
        .replace(/\s+/g, ' ')
        .trim();

      const matchedIngredient = taxonomy?.ingredients
        ? matchIngredient(candidateName, taxonomy.ingredients)
        : null;

      // Strip parenthetical prep notes before checking modifiers to reduce false positives
      const modifierSearchText = cleanLine.replace(/\([^)]+\)/g, ' ');
      const matchedModifier = taxonomy?.modifiers?.find((m) => {
        const modName = m.name?.trim();
        if (!modName) return false;
        return new RegExp(`(?:^|\\s|-)${escapeRegex(modName)}(?=$|\\s|,|-|;)`, 'i').test(
          modifierSearchText
        );
      });

      if (matchedIngredient) {
        if (hasExplicitAmount && !matchedUnit) {
          missingUnits.push({ ingredientName: matchedIngredient.name, line: cleanLine });
        }
        ingredients.push({
          ingredientId: matchedIngredient.id,
          amount: amount || '1',
          hasExplicitAmount,
          unitId: matchedUnit ? matchedUnit.id : '',
          modifierId: matchedModifier ? matchedModifier.id : '',
          sectionName: currentSection === 'Ingredients' ? '' : currentSection,
          rawLine: line,
        });
      } else {
        skipped.push({ section: currentSection, line });
      }
    } else if (currentMode === 'INSTRUCTIONS') {
      const cleanIns = line.replace(/^\d+[\.\s\-]+/, '').trim();
      if (cleanIns && cleanIns.length > 5 && !/^(notes|nutrition)/i.test(cleanIns)) {
        parsedInstructions.push(cleanIns);
      }
    } else if (currentMode === 'NOTES') {
      const cleanNote = line.replace(/^[\s•\-\*]+/, '').trim();
      if (cleanNote && !/^(nutrition)/i.test(cleanNote)) {
        parsedNotes.push(cleanNote);
      }
    }
  }

  return {
    name: title,
    description,
    prepTime,
    cookTime,
    servings,
    originalAuthor,
    sourceUrl,
    method,
    categoryId,
    instructions: parsedInstructions.join('\n\n'),
    notes: parsedNotes.join('\n\n'),
    ingredients,
    skipped,
    missingUnits,
    nutrition,
  };
}
