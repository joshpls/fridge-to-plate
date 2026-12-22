// src/components/recipes/RecipePreview.tsx
// Read-only draft preview — keep visually in sync with RecipeDetail.tsx.
// Mirrors RecipeDetail's section chrome/typography for the *unsaved* AddRecipe draft:
// content-only — no comments, ratings, favorites, pantry-match, substitutions,
// shopping list, cook mode, print/share, scaling, step checkboxes, or lightbox.
import { useEffect } from 'react';
import { getNetworkImageUrl } from '../../utils/apiConfig';
import { dehydrateIngredients, rehydrateIngredients, formatDecimalToQuantity } from '../../utils/recipeUtils';
import { dehydrateInstructions, parseStructuredInstructions, type InstructionItem } from '../../utils/instructionUtils';
import type { RecipeFormData, TaxonomyData } from '../../models/Recipe';
import { CompactNutritionDisplay } from './CompactNutrition';
import { SourceAttribution } from './RenderSourceAttribution';

const DEFAULT_BANNER_IMAGE = 'https://images.unsplash.com/photo-1495521821757-a1efb6729352?w=1200&q=80';

interface RecipePreviewProps {
    draft: RecipeFormData;
    instructionItems: InstructionItem[];
    taxonomy: TaxonomyData;
    isEditMode: boolean;
    saving: boolean;
    onBackToEdit: () => void;
    onCancel: () => void;
}

export const RecipePreview = ({ draft, instructionItems, taxonomy, isEditMode, saving, onBackToEdit, onCancel }: RecipePreviewProps) => {
    // The component only mounts while the preview is open (AddRecipe renders it conditionally),
    // so mount/unmount effects are exactly the open/close lifecycle.
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onBackToEdit();
        };
        window.addEventListener('keydown', handleKeyDown);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [onBackToEdit]);

    // Same pipeline the server receives on save (dehydrate), then re-inflated for grouped
    // display — mirrors RecipeDetail's rehydrateIngredients flow (recipeUtils).
    const savedIngredients = dehydrateIngredients(draft.ingredients);
    const displayList = rehydrateIngredients(savedIngredients, false);
    const instructionSections = parseStructuredInstructions(dehydrateInstructions(instructionItems));

    const category = taxonomy.categories.find(c => c.id === draft.categoryId);
    const subcategory = category?.subcategories.find(s => s.id === draft.subcategoryId);
    const selectedTags = draft.tagIds
        .map(tagId => taxonomy.tags.find(t => t.id === tagId))
        .filter(Boolean);

    // Derived exactly like the server does (recipeService): prep + cook.
    const totalTime = (Number(draft.prepTime) || 0) + (Number(draft.cookTime) || 0);

    // Draft ingredient rows persist only ids — resolve display names from taxonomy.
    const ingredientName = (ingredientId: string) =>
        taxonomy.ingredients.find(i => i.id === ingredientId)?.name || 'Unknown ingredient';
    const ingredientUnit = (unitId: string) =>
        taxonomy.units.find(u => u.id === unitId)?.name || '';
    const ingredientModifier = (modifierId?: string) =>
        modifierId ? (taxonomy.modifiers?.find(m => m.id === modifierId)?.name || '') : '';

    return (
        <div className="fixed inset-0 z-[60] bg-white dark:bg-gray-950 flex flex-col" role="dialog" aria-modal="true" aria-label="Recipe preview">
            {/* Action bar — always reachable while previewing (form never unmounts behind it) */}
            <div className="shrink-0 bg-white dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800 px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="flex items-center gap-4 w-full sm:w-auto">
                    <button
                        type="button"
                        onClick={onBackToEdit}
                        className="bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 px-6 py-3 sm:py-3.5 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-gray-700 transition-all active:scale-95"
                    >
                        ← Back to Edit
                    </button>
                    <div className="hidden sm:block">
                        <p className="text-sm font-black text-gray-900 dark:text-white tracking-tight">Preview</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">Read-only draft — nothing has been saved yet.</p>
                    </div>
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <button
                        type="button"
                        onClick={onCancel}
                        className="w-full sm:w-auto bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 px-6 py-3 sm:py-3.5 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-gray-700 transition-all active:scale-95"
                    >
                        Cancel
                    </button>
                    {/* Native submit: AddRecipe's handleSubmit + the form's native validation
                        run unchanged while the draft lives behind this overlay. */}
                    <button
                        type="submit"
                        disabled={saving}
                        className="w-full sm:w-auto bg-gray-900 dark:bg-orange-500 text-white px-8 py-3 sm:py-3.5 rounded-xl font-black hover:bg-orange-600 dark:hover:bg-orange-600 transition-all shadow-lg shadow-gray-200 dark:shadow-none active:scale-95 disabled:opacity-50"
                    >
                        {saving ? 'Saving...' : (isEditMode ? 'Update Recipe' : 'Save Recipe')}
                    </button>
                </div>
            </div>

            {/* Scrollable preview body — mirrors RecipeDetail.tsx layout */}
            <div className="flex-1 overflow-y-auto">
                <div className="max-w-5xl mx-auto p-4 sm:p-6 pb-24">

                    {/* Breadcrumb — mirrors RecipeDetail's nav chrome (static, read-only) */}
                    <nav className="flex items-center gap-2 text-sm font-bold text-gray-400 dark:text-gray-200 mb-6 uppercase tracking-wider">
                        <span>Discovery</span>
                        {category && (
                            <>
                                <span>/</span>
                                <span className="text-gray-600 dark:text-gray-400 truncate max-w-[100px] sm:max-w-none">{category.name}</span>
                            </>
                        )}
                        {subcategory && (
                            <>
                                <span>/</span>
                                <span className="text-orange-600 truncate max-w-[100px] sm:max-w-none">{subcategory.name}</span>
                            </>
                        )}
                    </nav>

                    {/* Banner Image */}
                    <div className="w-full h-64 sm:h-80 md:h-96 rounded-3xl overflow-hidden mb-4 relative shadow-sm">
                        <img src={getNetworkImageUrl(draft.imageUrl || DEFAULT_BANNER_IMAGE)} alt={draft.name || 'Untitled Recipe'} className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-linear-to-t from-black/60 to-transparent" />
                    </div>

                    {/* Main Header Info */}
                    <header className="mb-10 text-center md:text-left">
                        <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-gray-900 dark:text-white tracking-tight leading-tight mb-6">
                            {draft.name || 'Untitled Recipe'}
                        </h1>

                        {/* Metadata Row — author shown with RecipeDetail's @chef fallback (the
                            draft carries no author data); no rating (draft has none). */}
                        <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-2 text-sm font-bold text-gray-500 dark:text-gray-400 mb-6 px-4 md:px-0">
                            <span className="flex items-center gap-1.5">
                                👨‍🍳 By <span className="text-gray-900 dark:text-gray-200">@chef</span>
                            </span>
                            {(draft.sourceName || draft.sourceUrl) && (
                                <>
                                    <span className="hidden sm:inline text-gray-300 dark:text-gray-600">•</span>
                                    <div className="px-4 md:px-0 flex items-center">
                                        <SourceAttribution sourceName={draft.sourceName} sourceUrl={draft.sourceUrl} />
                                    </div>
                                </>
                            )}
                        </div>

                        <p className="text-base sm:text-lg text-gray-600 dark:text-gray-200 mb-6 font-medium leading-relaxed max-w-3xl mx-auto md:mx-0 px-4 md:px-0">
                            {draft.summary || "A delicious recipe ready to be cooked."}
                        </p>

                        {/* Tag chips — mirrors RecipeDetail's chip row, without the % Match badge */}
                        <div className="flex flex-wrap justify-center md:justify-start gap-2 items-center px-4 md:px-0">
                            {selectedTags.map((tag: any) => (
                                <span key={tag.id} className="bg-gray-100 text-gray-600 dark:text-gray-200 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 px-4 py-1.5 rounded-xl text-xs font-black uppercase tracking-widest">
                                    {tag.name}
                                </span>
                            ))}
                        </div>
                    </header>

                    {/* Metadata Hero Bar — servings shown unscaled; times fall back to '--' */}
                    <div className={`grid grid-cols-2 gap-4 sm:gap-6 mb-10 bg-orange-50 dark:bg-orange-500/10 border border-orange-100 dark:border-orange-500/20 rounded-3xl p-4 sm:p-6 ${draft.method ? 'md:grid-cols-3 lg:grid-cols-5' : 'md:grid-cols-4'}`}>
                        {draft.method && (
                            <div className="flex flex-col items-center md:items-start text-center md:text-left col-span-2 md:col-span-1">
                                <span className="text-[10px] font-black uppercase tracking-widest text-orange-800/50 dark:text-orange-400/70 mb-1">Method</span>
                                <span className="text-xl md:text-2xl font-black text-orange-900 dark:text-orange-400 capitalize leading-tight truncate max-w-full">
                                    {draft.method}
                                </span>
                            </div>
                        )}
                        <div className="flex flex-col items-center md:items-start text-center md:text-left">
                            <span className="text-[10px] font-black uppercase tracking-widest text-orange-800/50 dark:text-orange-400/70 mb-1">Prep Time</span>
                            <span className="text-xl md:text-2xl font-black text-orange-900 dark:text-orange-400 leading-tight">{draft.prepTime ? `${draft.prepTime}m` : '--'}</span>
                        </div>
                        <div className="flex flex-col items-center md:items-start text-center md:text-left">
                            <span className="text-[10px] font-black uppercase tracking-widest text-orange-800/50 dark:text-orange-400/70 mb-1">Cook Time</span>
                            <span className="text-xl md:text-2xl font-black text-orange-900 dark:text-orange-400 leading-tight">{draft.cookTime ? `${draft.cookTime}m` : '--'}</span>
                        </div>
                        <div className="flex flex-col items-center md:items-start text-center md:text-left">
                            <span className="text-[10px] font-black uppercase tracking-widest text-orange-800/50 dark:text-orange-400/70 mb-1">Total Time</span>
                            <span className="text-xl md:text-2xl font-black text-orange-900 dark:text-orange-400 leading-tight">{totalTime ? `${totalTime}m` : '--'}</span>
                        </div>
                        <div className="flex flex-col items-center md:items-start text-center md:text-left">
                            <span className="text-[10px] font-black uppercase tracking-widest text-orange-800/50 dark:text-orange-400/70 mb-1">Yields</span>
                            <span className="text-lg sm:text-xl md:text-2xl font-black text-orange-900 dark:text-orange-400 leading-tight">
                                {draft.servings ? `${draft.servings} servings` : '--'}
                            </span>
                        </div>
                    </div>

                    {/* Photo Gallery Section — static tiles (no lightbox in preview) */}
                    {draft.images.length > 0 && (
                        <div className="mb-10 bg-gray-50 dark:bg-gray-800/50 p-6 rounded-3xl border-2 border-gray-100 dark:border-gray-800">
                            <h3 className="text-sm font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-4">Recipe Gallery ({draft.images.length} photos)</h3>
                            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                                {draft.images.map((img, idx) => (
                                    <div key={idx} className="relative h-24 rounded-2xl overflow-hidden border-2 border-gray-200 dark:border-gray-700 shadow-sm">
                                        <img src={getNetworkImageUrl(img.url)} alt={`Gallery photo ${idx}`} className="w-full h-full object-cover" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Main Content Grid */}
                    <div className="grid lg:grid-cols-3 gap-8 md:gap-12 clear-both">

                        {/* Left Sidebar: Ingredients & Nutrition */}
                        <aside className="lg:col-span-1 space-y-10">
                            <section>
                                <div className="flex flex-col gap-4 mb-6">
                                    <h2 className="text-2xl font-black flex items-center gap-2">
                                        Ingredients <span className="text-sm font-medium text-gray-400 bg-gray-100 dark:text-gray-400 dark:bg-gray-800 px-3 py-1 rounded-full">{displayList.filter((i: any) => !i.isHeader).length} Items</span>
                                    </h2>
                                </div>

                                {/* Ingredients List — only rows that survive dehydration (i.e.
                                    exactly what would be saved) are shown, grouped by section. */}
                                <ul className="space-y-3">
                                    {displayList.map((item: any) => {
                                        if (item.isHeader) {
                                            if (!item.name) return null;
                                            return (
                                                <li key={item.id} className="pt-4 pb-1">
                                                    <h3 className="text-sm font-black uppercase tracking-widest text-orange-600 dark:text-orange-400">
                                                        {item.name}
                                                    </h3>
                                                </li>
                                            );
                                        }

                                        // RecipeDetail's amount/unit convention: fraction-formatted
                                        // amount over the unit name; names resolved from taxonomy.
                                        const amount = formatDecimalToQuantity(item.amount);
                                        const unit = ingredientUnit(item.unitId);
                                        const modifier = ingredientModifier(item.modifierId);
                                        return (
                                            <li key={item.id} className="flex items-center justify-between p-3.5 bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800/50 shadow-sm">
                                                <div className="flex items-center gap-3 w-full pr-2">
                                                    <div className="min-w-0 flex-1">
                                                        <p className="font-bold text-sm truncate sm:whitespace-normal text-gray-800 dark:text-white">
                                                            {ingredientName(item.ingredientId)}
                                                            {modifier && (
                                                                <span className="text-gray-500 dark:text-gray-400 font-medium">, {modifier.toLowerCase()}</span>
                                                            )}
                                                            {item.isOptional && (
                                                                <span className="ml-2 text-[10px] font-black uppercase tracking-widest text-gray-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">Optional</span>
                                                            )}
                                                        </p>
                                                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">
                                                            {amount} {unit}
                                                        </p>
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>

                            {/* Nutrition — AddRecipe passes the same cleaned payload the save sends,
                                so empty fields render as '--' exactly like the saved RecipeDetail. */}
                            <CompactNutritionDisplay nutrition={draft.nutrition} />
                        </aside>

                        {/* Right Content: Instructions & Notes */}
                        <main className="lg:col-span-2 space-y-12">
                            <section>
                                <h2 className="text-2xl font-black mb-6">Instructions</h2>
                                <div className="space-y-6">
                                    {(() => {
                                        let globalStepIndex = 0;

                                        return instructionSections.map((sec, secIdx) => {
                                            return (
                                                <div key={secIdx} className="space-y-4">
                                                    {sec.sectionName && (
                                                        <div className="bg-orange-50 dark:bg-orange-500/10 border-2 border-orange-200 dark:border-orange-500/30 text-orange-800 dark:text-orange-400 font-black uppercase tracking-widest px-5 py-3 rounded-2xl text-sm sm:text-base">
                                                            🏷️ {sec.sectionName}
                                                        </div>
                                                    )}
                                                    <div className="space-y-4">
                                                        {sec.steps.map((step: string) => {
                                                            const index = globalStepIndex++;
                                                            return (
                                                                <div key={index}
                                                                    className="p-4 sm:p-6 rounded-3xl border-2 bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800/50 flex gap-4 sm:gap-5"
                                                                >
                                                                    <div className="w-8 h-8 rounded-full border-2 border-gray-300 flex items-center justify-center shrink-0">
                                                                        <span className="text-xs font-bold text-gray-400">{index + 1}.</span>
                                                                    </div>
                                                                    {/* Step text rendered plainly — [[recipe:slug]]
                                                                        links are not expanded in the preview. */}
                                                                    <p className="text-base sm:text-lg leading-relaxed text-gray-800 dark:text-white font-medium">
                                                                        {step}
                                                                    </p>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        });
                                    })()}
                                </div>
                            </section>

                            {draft.notes && (
                                <section className="bg-yellow-50 dark:bg-yellow-500/10 p-6 rounded-3xl border-2 border-yellow-100 dark:border-yellow-500/20">
                                    <h2 className="text-lg font-black text-yellow-900 dark:text-yellow-500 mb-2">Notes</h2>
                                    <p className="text-yellow-800/80 dark:text-yellow-200/80 leading-relaxed font-medium whitespace-pre-wrap">
                                        {draft.notes}
                                    </p>
                                </section>
                            )}
                        </main>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default RecipePreview;