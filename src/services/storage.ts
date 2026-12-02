import { db, tableNames } from '../database/db'
import type { NourixDatabase } from '../database/db'
import { addDays, between, day } from '../domain/dates'
import { defaultSettings, now } from '../domain/model'
import type { Data, Entry, TableName } from '../domain/model'
import { dayTotals } from '../domain/nutrition'
import { archiveRow } from './diary'
import { dependencyDetails } from './catalog'
import { defaultShoppingSettings } from './shopping'

export const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length
export const dataLabels: Record<TableName, string> = {
  categories: 'Категории продуктов',
  products: 'База продуктов',
  recipes: 'Рецепты',
  templates: 'Шаблоны питания',
  entries: 'Подробная история',
  days: 'Статусы дней',
  summaries: 'Архивные итоги',
  goals: 'История целей',
  weights: 'История веса',
  waists: 'История талии',
  settings: 'Настройки',
  shoppingCategories: 'Категории покупок',
  shoppingTemplates: 'Шаблон покупок',
  shoppingCurrent: 'Текущий список',
  shoppingSettings: 'Настройки покупок',
}
export async function readData(database = db): Promise<Data> {
  return database.transaction(
    'r',
    database.tables,
    async () =>
      Object.fromEntries(
        await Promise.all(tableNames.map(async (name) => [name, await database.table(name).toArray()])),
      ) as Data,
  )
}
async function archiveEntries(database: NourixDatabase, entries: Entry[]) {
  if (!entries.length) return 0
  const dates = [...new Set(entries.map((entry) => entry.date))]
  const [summaries, records, goals] = await Promise.all([
    database.summaries.where('date').anyOf(dates).toArray(),
    database.days.where('date').anyOf(dates).toArray(),
    database.goals.toArray(),
  ])
  const previous = new Map(summaries.map((summary) => [summary.date, summary]))
  const totals = dayTotals(entries, summaries, records, goals)
  await database.summaries.bulkPut(totals.map((total) => archiveRow(total, previous.get(total.date))))
  await database.entries.bulkDelete(entries.map((entry) => entry.id))
  return dates.length
}
export async function automaticCleanup(today = day(), database = db) {
  return database.transaction(
    'rw',
    [database.entries, database.summaries, database.days, database.goals, database.settings],
    async () => {
      const settings = await database.settings.get('user')
      const changed = new Set<string>()
      let detailed = 0
      let archived = 0
      if (!settings) return { dates: 0, detailed, archived }
      if (settings.cleanupMode !== 'off' && settings.retentionDays) {
        const cutoff = addDays(today, -settings.retentionDays)
        const old = await database.entries.where('date').below(cutoff).toArray()
        detailed = old.length
        old.forEach((entry) => changed.add(entry.date))
        if (settings.cleanupMode === 'archive') {
          await archiveEntries(database, old)
          const orphanDays = await database.days.where('date').below(cutoff).toArray()
          const existingSummaries = new Map(
            (await database.summaries.where('date').below(cutoff).toArray()).map((row) => [row.date, row]),
          )
          const removable = orphanDays.filter(
            (row) => !row.notes && existingSummaries.get(row.date)?.isCompleted === row.isCompleted,
          )
          await database.days.bulkDelete(removable.map((row) => row.date))
        } else {
          await database.entries.bulkDelete(old.map((entry) => entry.id))
          const summaries = new Set(
            (await database.summaries.where('date').below(cutoff).toArray()).map((row) => row.date),
          )
          const statusRows = await database.days.where('date').below(cutoff).toArray()
          const removable = statusRows.filter((row) => !summaries.has(row.date))
          removable.forEach((row) => changed.add(row.date))
          await database.days.bulkDelete(removable.map((row) => row.date))
        }
      }
      if (settings.archiveRetentionDays) {
        const cutoff = addDays(today, -settings.archiveRetentionDays)
        const old = await database.summaries.where('date').below(cutoff).toArray()
        archived = old.length
        old.forEach((row) => changed.add(row.date))
        await database.summaries.bulkDelete(old.map((row) => row.date))
        for (const row of old)
          if (
            !(await database.entries.where('date').equals(row.date).count()) &&
            !(await database.days.get(row.date))?.notes
          )
            await database.days.delete(row.date)
      }
      if (changed.size) await database.settings.update('user', { lastCleanupAt: now() })
      return { dates: changed.size, detailed, archived }
    },
  )
}
const historical = new Set<TableName>(['entries', 'days', 'summaries', 'goals', 'weights', 'waists'])
const shopping = ['shoppingCategories', 'shoppingTemplates', 'shoppingCurrent', 'shoppingSettings'] as const
export const cleanupCategories = [
  'entries',
  'summaries',
  'products',
  'recipes',
  'templates',
  'weights',
  'waists',
  'shopping',
  'goals',
  'settings',
  'cache',
] as const
type CleanupCategory = (typeof cleanupCategories)[number]
export type Cleanup = {
  categories: CleanupCategory[]
  range: [string, string]
  mode: 'delete' | 'archive'
  catalogue: Partial<
    Record<'products' | 'recipes' | 'templates', { mode: 'all' | 'unused' | 'selected'; ids: string[] }>
  >
}
export function cleanupPlan(data: Data, options: Cleanup) {
  const tables = new Set<TableName>()
  for (const category of options.categories) {
    if (category === 'shopping') shopping.forEach((name) => tables.add(name))
    else if (category !== 'cache') tables.add(category)
  }
  if (tables.has('entries') && options.mode === 'delete') tables.add('days')
  const allItems = [
    ...data.recipes.flatMap((recipe) => recipe.ingredients),
    ...data.templates.flatMap((template) => template.items),
    ...data.entries,
  ]
  const references = new Set(allItems.map((item) => item.sourceId))
  for (const item of data.shoppingTemplates) if (item.linkedProductId) references.add(item.linkedProductId)
  const dates = new Set<string>()
  const rows = [...tables].map((name) => {
    const selection =
      name === 'products' || name === 'recipes' || name === 'templates' ? options.catalogue[name] : undefined
    const ids = new Set(selection?.ids)
    const values = data[name].filter((row) => {
      if (
        selection?.mode === 'unused' &&
        (('id' in row && references.has(row.id)) || ('lastUsedAt' in row && row.lastUsedAt))
      )
        return false
      if (selection?.mode === 'selected' && 'id' in row && !ids.has(row.id)) return false
      if (!historical.has(name)) return true
      const date = 'date' in row ? row.date : 'effectiveDate' in row ? row.effectiveDate : ''
      if (
        !between(date, options.range) ||
        (options.mode === 'archive' && name === 'entries' && date >= day())
      )
        return false
      dates.add(date)
      return true
    })
    return {
      name,
      values,
      ids: values.map((row) => ('id' in row ? row.id : row.date)),
      bytes: values.reduce((n, row) => n + bytesOf(row), 0),
    }
  })
  const dependencies = (['products', 'recipes'] as const).flatMap((name) =>
    dependencyDetails(
      name === 'products' ? 'product' : 'recipe',
      rows.find((row) => row.name === name)?.ids ?? [],
      data.recipes,
      data.templates,
    ),
  )
  return {
    rows,
    dates: dates.size,
    count: rows.reduce((n, row) => n + row.ids.length, 0),
    bytes: rows.reduce((n, row) => n + row.bytes, 0),
    dependencies: [...new Set(dependencies)],
  }
}
export async function applyCleanup(
  options: Cleanup,
  expected: ReturnType<typeof cleanupPlan>,
  database = db,
) {
  return database.transaction('rw', database.tables, async () => {
    const plan = cleanupPlan(await readData(database), options)
    if (JSON.stringify(plan.rows) !== JSON.stringify(expected.rows))
      throw new Error('Данные изменились. Обновите предварительный просмотр.')
    const ordered =
      options.mode === 'archive'
        ? [...plan.rows].sort((a, b) => Number(b.name === 'summaries') - Number(a.name === 'summaries'))
        : plan.rows
    for (const { name, values, ids } of ordered) {
      if (!ids.length) continue
      if (name === 'entries' && options.mode === 'archive') await archiveEntries(database, values as Entry[])
      else await database.table(name).bulkDelete(ids)
    }
    const removedTemplates = plan.rows.find((row) => row.name === 'products')?.ids ?? []
    if (removedTemplates.length)
      await database.shoppingTemplates
        .filter((item) => !!item.linkedProductId && removedTemplates.includes(item.linkedProductId))
        .modify((item) => {
          delete item.linkedProductId
        })
    if (options.categories.includes('settings')) await database.settings.put(defaultSettings())
    if (options.categories.includes('shopping')) await database.shoppingSettings.put(defaultShoppingSettings)
    await database.settings.update('user', { lastCleanupAt: now() })
    return plan
  })
}
export async function resetData(database = db) {
  await database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((table) => table.clear()))
    await database.settings.add(defaultSettings())
    await database.shoppingSettings.add(defaultShoppingSettings)
  })
}
