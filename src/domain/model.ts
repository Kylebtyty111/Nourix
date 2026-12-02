import { z } from 'zod'

export const mealTypes = ['breakfast', 'lunch', 'snack', 'dinner', 'night'] as const
export type Meal = (typeof mealTypes)[number]
export const meals: Record<Meal, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  snack: 'Перекус',
  dinner: 'Ужин',
  night: 'Перед сном',
}
export const states = ['Сухой', 'Сырой', 'Приготовленный', 'Готовый к употреблению'] as const
export const themes = [
  'dark-mint',
  'dark-blue',
  'dark-violet',
  'light-mint',
  'soft-blue',
  'light-violet',
] as const
export type Theme = (typeof themes)[number]
export const purposeOptions = [
  'Снижение веса',
  'Поддержание веса',
  'Набор мышечной массы',
  'Рекомпозиция тела',
] as const
export const quantityUnits = ['г', 'мл', 'шт.', 'порц.'] as const
export const nutrientKeys = ['calories', 'protein', 'fat', 'carbs'] as const
export const nutrientNames = {
  calories: 'Калории',
  protein: 'Белки',
  fat: 'Жиры',
  carbs: 'Углеводы',
} as const

const title = z.string().trim().min(1).max(180)
const id = z.uuid()
const optionalText = z.string().max(3000).optional()
export const dateSchema = z.iso.date()
const timestamp = z.iso.datetime()
const positive = z.number().positive()
const audit = z.object({ id, createdAt: timestamp, updatedAt: timestamp })
const unit = z.enum(quantityUnits)
const choice = z.enum(['product', 'recipe'])
const meal = z.enum(mealTypes)
export const nutritionSchema = z.object({
  calories: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
})
const snapshot = z.object({
  name: title,
  baseUnit: z.enum(['г', 'мл']),
  per100: nutritionSchema,
  pieceWeightGrams: positive.optional(),
  servingGrams: positive.optional(),
  density: positive.optional(),
})
const item = z.object({
  id,
  sourceType: choice,
  sourceId: id,
  quantity: positive,
  unit,
  nutritionSnapshot: snapshot,
})
const shoppingFields = z.object({
  id,
  name: title,
  quantity: positive,
  unit: z.string().trim().min(1).max(40),
  categoryId: id,
  notes: optionalText,
  sortOrder: z.number().int().nonnegative(),
})
const measurement = audit.extend({ date: dateSchema, value: positive, notes: optionalText })

export const schemas = {
  categories: z.object({ id, name: title, createdAt: timestamp }),
  products: audit.extend({
    name: title,
    brand: optionalText,
    categoryId: id,
    state: z.enum(states),
    baseUnit: z.enum(['г', 'мл']),
    per100: nutritionSchema,
    defaultPortion: positive.optional(),
    pieceWeightGrams: positive.optional(),
    density: positive.optional(),
    isFavorite: z.boolean(),
    isArchived: z.boolean(),
    isReference: z.boolean(),
    notes: optionalText,
  }),
  recipes: audit.extend({
    name: title,
    ingredients: z.array(item.extend({ sourceType: z.literal('product') })).min(1),
    finishedWeightGrams: positive,
    servingsCount: z.number().int().positive().optional(),
    notes: optionalText,
    isFavorite: z.boolean(),
    isArchived: z.boolean(),
  }),
  templates: audit.extend({
    name: title,
    items: z.array(item).min(1),
    defaultMealType: meal,
    isFavorite: z.boolean(),
    lastUsedAt: timestamp.optional(),
  }),
  entries: audit
    .extend(item.shape)
    .extend(nutritionSchema.shape)
    .extend({ date: dateSchema, mealType: meal }),
  days: z.object({
    date: dateSchema,
    isCompleted: z.boolean(),
    notes: optionalText,
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  goals: nutritionSchema.extend({ id, effectiveDate: dateSchema, createdAt: timestamp }),
  weights: measurement,
  waists: measurement,
  settings: z.object({
    id: z.literal('user'),
    heightCm: positive,
    age: z.number().int().positive().optional(),
    initialWeightKg: positive,
    targetWeightKg: positive.optional(),
    nutritionGoalType: z.enum(purposeOptions),
    themeMode: z.enum(['manual', 'system']),
    theme: z.enum(themes),
    lastFullBackupAt: timestamp.optional(),
    lastStatisticsExportAt: timestamp.optional(),
    lastCleanupAt: timestamp.optional(),
    cleanupMode: z.enum(['off', 'archive', 'delete']),
    retentionDays: z.number().int().positive().nullable(),
    archiveRetentionDays: z.number().int().positive().nullable(),
    backupReminderIntervalDays: z.union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)]),
    initializedAt: timestamp,
  }),
  summaries: z.object({
    date: dateSchema,
    totals: nutritionSchema,
    targets: nutritionSchema,
    isCompleted: z.boolean(),
    entriesCount: z.number().int().nonnegative(),
    archivedAt: timestamp,
    updatedAt: timestamp,
  }),
  shoppingCategories: z.object({ id, name: title, sortOrder: z.number().int().nonnegative() }),
  shoppingTemplates: shoppingFields.extend({ linkedProductId: id.optional() }),
  shoppingCurrent: shoppingFields.extend({ templateItemId: id.optional(), isChecked: z.boolean() }),
  shoppingSettings: z.object({
    id: z.literal('shopping'),
    checkedItemsDisplayMode: z.enum(['in-place', 'bottom', 'hide']),
    templateInitialized: z.boolean(),
  }),
}
export type TableName = keyof typeof schemas
export type Row<K extends TableName> = z.output<(typeof schemas)[K]>
export type Data = { [K in TableName]: Row<K>[] }
export type Nutrition = z.output<typeof nutritionSchema>
export type Snapshot = z.output<typeof snapshot>
export type FoodItem = z.output<typeof item>
export type Unit = z.output<typeof unit>
export type Product = Row<'products'>
export type Recipe = Row<'recipes'>
export type Entry = Row<'entries'>
export type Settings = Row<'settings'>
export type Summary = Row<'summaries'>
export type Measurement = Row<'weights'>

export const defaultGoal: Nutrition = { calories: 2250, protein: 160, fat: 70, carbs: 245 }
export const now = () => new Date().toISOString()
export const stamp = () => {
  const time = now()
  return { id: crypto.randomUUID(), createdAt: time, updatedAt: time }
}
export const defaultSettings = (): Settings => ({
  id: 'user',
  heightCm: 174,
  initialWeightKg: 79,
  nutritionGoalType: 'Рекомпозиция тела',
  themeMode: 'manual',
  theme: 'dark-mint',
  cleanupMode: 'off',
  retentionDays: 30,
  archiveRetentionDays: null,
  backupReminderIntervalDays: 30,
  initializedAt: now(),
})
