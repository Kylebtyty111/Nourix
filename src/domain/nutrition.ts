import { addDays } from './dates'
import { defaultGoal, nutrientKeys, stamp } from './model'
import type {
  Entry,
  FoodItem,
  Meal,
  Measurement,
  Nutrition,
  Product,
  Recipe,
  Row,
  Snapshot,
  Summary,
  Unit,
} from './model'

export const zero = (): Nutrition => ({ calories: 0, protein: 0, fat: 0, carbs: 0 })
export function format(value: number, digits = 1) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits }).format(value)
}
export function decimal(value: FormDataEntryValue | string | null, optional: true): number | undefined
export function decimal(value: FormDataEntryValue | string | null, optional?: false): number
export function decimal(value: FormDataEntryValue | string | null, optional = false) {
  const input = String(value ?? '')
    .trim()
    .replace(',', '.')
  if (!input && optional) return undefined
  const number = Number(input)
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) || !Number.isFinite(number)) {
    throw new Error('Введите неотрицательное число. Дробную часть можно отделить запятой.')
  }
  return number
}
export function sum(values: readonly Nutrition[]): Nutrition {
  return values.reduce((total, value) => {
    for (const key of nutrientKeys) total[key] += value[key]
    return total
  }, zero())
}
export function remaining(goal: Nutrition, total: Nutrition): Nutrition {
  return {
    calories: goal.calories - total.calories,
    protein: goal.protein - total.protein,
    fat: goal.fat - total.fat,
    carbs: goal.carbs - total.carbs,
  }
}
export function validUnits(snapshot: Snapshot): Unit[] {
  const units: Unit[] = [snapshot.baseUnit]
  if (snapshot.density) units.push(snapshot.baseUnit === 'г' ? 'мл' : 'г')
  if (snapshot.pieceWeightGrams && (snapshot.baseUnit === 'г' || snapshot.density)) units.push('шт.')
  if (snapshot.servingGrams) units.push('порц.')
  return units
}
export function portion(snapshot: Snapshot, quantity: number, unit: Unit): Nutrition {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Количество должно быть больше нуля.')
  if (!validUnits(snapshot).includes(unit))
    throw new Error('Для пересчёта этой единицы нужна плотность или вес порции.')
  const amount =
    unit === snapshot.baseUnit
      ? quantity
      : unit === 'порц.'
        ? quantity * snapshot.servingGrams!
        : unit === 'шт.'
          ? (quantity * snapshot.pieceWeightGrams!) / (snapshot.baseUnit === 'мл' ? snapshot.density! : 1)
          : unit === 'мл'
            ? quantity * snapshot.density!
            : quantity / snapshot.density!
  const result = zero()
  for (const key of nutrientKeys) result[key] = (snapshot.per100[key] * amount) / 100
  if (nutrientKeys.some((key) => !Number.isFinite(result[key]))) throw new Error('Количество слишком велико.')
  return result
}
export function productSnapshot(product: Product): Snapshot {
  return {
    name: product.name,
    baseUnit: product.baseUnit,
    per100: product.per100,
    pieceWeightGrams: product.pieceWeightGrams,
    density: product.density,
  }
}
export function recipeSnapshot(recipe: Recipe): Snapshot {
  const total = sum(
    recipe.ingredients.map((item) => portion(item.nutritionSnapshot, item.quantity, item.unit)),
  )
  for (const key of nutrientKeys) total[key] *= 100 / recipe.finishedWeightGrams
  return {
    name: recipe.name,
    baseUnit: 'г',
    per100: total,
    servingGrams: recipe.servingsCount ? recipe.finishedWeightGrams / recipe.servingsCount : undefined,
  }
}
export function newItem(
  sourceType: FoodItem['sourceType'],
  sourceId: string,
  snapshot: Snapshot,
  quantity: number,
  unit: Unit,
): FoodItem {
  portion(snapshot, quantity, unit)
  return { id: crypto.randomUUID(), sourceType, sourceId, nutritionSnapshot: snapshot, quantity, unit }
}
export function entryFrom(item: FoodItem, date: string, mealType: Meal): Entry {
  const { sourceType, sourceId, quantity, unit, nutritionSnapshot } = item
  return {
    ...stamp(),
    date,
    mealType,
    sourceType,
    sourceId,
    quantity,
    unit,
    nutritionSnapshot,
    ...portion(nutritionSnapshot, quantity, unit),
  }
}
export function goalOn(date: string, orderedGoals: Row<'goals'>[]): Nutrition {
  for (let index = orderedGoals.length - 1; index >= 0; index--) {
    if (orderedGoals[index].effectiveDate <= date) return orderedGoals[index]
  }
  return defaultGoal
}
export type DayTotal = {
  date: string
  totals: Nutrition
  targets: Nutrition
  isCompleted: boolean
  entriesCount: number
  kind: 'detail' | 'archive' | 'both'
}
export function dayTotals(
  entries: Entry[],
  summaries: Summary[],
  days: Row<'days'>[],
  goals: Row<'goals'>[],
): DayTotal[] {
  const results = new Map<string, DayTotal>()
  const completed = new Map(days.map((value) => [value.date, value.isCompleted]))
  const orderedGoals = [...goals].sort(
    (a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.createdAt.localeCompare(b.createdAt),
  )
  for (const archive of summaries)
    results.set(archive.date, {
      ...archive,
      totals: { ...archive.totals },
      kind: 'archive',
      isCompleted: completed.get(archive.date) ?? archive.isCompleted,
    })
  for (const entry of entries) {
    const total = results.get(entry.date) ?? {
      date: entry.date,
      totals: zero(),
      targets: goalOn(entry.date, orderedGoals),
      isCompleted: completed.get(entry.date) ?? false,
      entriesCount: 0,
      kind: 'detail',
    }
    if (total.kind === 'archive') total.kind = 'both'
    for (const key of nutrientKeys) total.totals[key] += entry[key]
    total.entriesCount++
    results.set(entry.date, total)
  }
  return [...results.values()].sort((a, b) => a.date.localeCompare(b.date))
}
export function averages(values: Nutrition[]) {
  const result = sum(values)
  if (values.length) for (const key of nutrientKeys) result[key] /= values.length
  return result
}
export function dayAverage(data: DayTotal[]) {
  return averages(data.map((value) => value.totals))
}
export function rollingMeasurements(data: Measurement[]) {
  const sorted = [...data].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
  )
  return sorted.map((record, index) => {
    const cutoff = addDays(record.date, -6)
    let start = index
    while (start > 0 && sorted[start - 1].date >= cutoff) start--
    let end = index + 1
    while (end < sorted.length && sorted[end].date === record.date) end++
    const observations = sorted.slice(start, end)
    return {
      ...record,
      count: observations.length,
      average: observations.reduce((total, value) => total + value.value, 0) / observations.length,
    }
  })
}
