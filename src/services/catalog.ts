import { db } from '../database/db'
import { nutrientKeys } from '../domain/model'
import type { FoodItem, Product, Recipe } from '../domain/model'
import { productSnapshot, recipeSnapshot } from '../domain/nutrition'

export const searchTerm = (value: string) => value.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim()
export async function productUse() {
  return (await db.entries.orderBy('updatedAt').reverse().toArray()).reduce((use, entry) => {
    const found = use.get(entry.sourceId)
    if (found) found.count++
    else
      use.set(entry.sourceId, {
        count: 1,
        quantity: entry.quantity,
        unit: entry.unit,
        updatedAt: entry.updatedAt,
      })
    return use
  }, new Map<string, { count: number; quantity: number; unit: FoodItem['unit']; updatedAt: string }>())
}
export function sourceOptions(products: Product[], recipes: Recipe[]) {
  return [
    ...products
      .filter((row) => !row.isArchived)
      .map((row) => ({
        id: row.id,
        sourceType: 'product' as const,
        name: row.name,
        snapshot: productSnapshot(row),
        favorite: row.isFavorite,
        defaultPortion: row.defaultPortion,
        detail: row.brand ?? row.state,
      })),
    ...recipes
      .filter((row) => !row.isArchived)
      .map((row) => ({
        id: row.id,
        sourceType: 'recipe' as const,
        name: row.name,
        snapshot: recipeSnapshot(row),
        favorite: row.isFavorite,
        defaultPortion: recipeSnapshot(row).servingGrams ?? 100,
        detail: 'Рецепт',
      })),
  ]
}
export function dependencyDetails(
  type: 'product' | 'recipe',
  ids: string[],
  recipes: Recipe[],
  templates: { name: string; items: FoodItem[] }[],
) {
  const selected = new Set(ids)
  const matches = (item: FoodItem) => item.sourceType === type && selected.has(item.sourceId)
  return [
    ...(type === 'product'
      ? recipes
          .filter((recipe) => recipe.ingredients.some(matches))
          .map((recipe) => 'Рецепт «' + recipe.name + '»')
      : []),
    ...templates
      .filter((template) => template.items.some(matches))
      .map((template) => 'Шаблон «' + template.name + '»'),
  ]
}
export function nutritionFields(data: FormData, parser: (entry: FormDataEntryValue | null) => number) {
  return Object.fromEntries(nutrientKeys.map((key) => [key, parser(data.get(key))])) as Product['per100']
}
