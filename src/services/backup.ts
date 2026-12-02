import { z } from 'zod'
import { db, schemaVersion, tableNames } from '../database/db'
import { day } from '../domain/dates'
import { defaultSettings, schemas } from '../domain/model'
import type { Data } from '../domain/model'
import { portion, recipeSnapshot } from '../domain/nutrition'
import { readData } from './storage'

const backupHeader = z.object({
  app: z.literal('Nourix'),
  schemaVersion: z.number().int().min(1).max(schemaVersion),
  createdAt: z.iso.datetime(),
  data: z.record(z.string(), z.array(z.unknown())),
})
export type Backup = { app: 'Nourix'; schemaVersion: number; createdAt: string; data: Data }
export async function createBackup() {
  const backup: Backup = {
    app: 'Nourix',
    schemaVersion,
    createdAt: new Date().toISOString(),
    data: await readData(),
  }
  return new File([JSON.stringify(backup)], 'Nourix_Backup_' + day() + '.json', { type: 'application/json' })
}
export function parseBackup(input: string): Backup {
  const header = backupHeader.parse(JSON.parse(input))
  const shopping = new Set(['shoppingCategories', 'shoppingTemplates', 'shoppingCurrent', 'shoppingSettings'])
  const data = Object.fromEntries(
    tableNames.map((name) => {
      let rows = header.data[name]
      if (
        !rows &&
        ((header.schemaVersion < 2 && name === 'summaries') ||
          (header.schemaVersion < 3 && shopping.has(name)))
      )
        rows = []
      if (name === 'settings' && header.schemaVersion < 2) {
        rows =
          rows?.map((value) =>
            typeof value === 'object' && value !== null ? { ...defaultSettings(), ...value } : value,
          ) ?? []
      }
      return [name, schemas[name].array().parse(rows)]
    }),
  ) as Data
  for (const name of tableNames) {
    const ids = data[name].map((row) => ('id' in row ? row.id : row.date))
    if (new Set(ids).size !== ids.length)
      throw new Error('Повторяющиеся идентификаторы в таблице «' + name + '».')
  }
  const categories = new Set(data.categories.map((row) => row.id))
  const products = new Set(data.products.map((row) => row.id))
  const templateIds = new Set(data.shoppingTemplates.map((row) => row.id))
  const shoppingCategories = new Set(data.shoppingCategories.map((row) => row.id))
  for (const product of data.products)
    if (!categories.has(product.categoryId))
      throw new Error('Не найдена категория продукта «' + product.name + '».')
  for (const item of [...data.shoppingTemplates, ...data.shoppingCurrent]) {
    if (!shoppingCategories.has(item.categoryId))
      throw new Error('Не найдена категория покупки «' + item.name + '».')
    if ('linkedProductId' in item && item.linkedProductId && !products.has(item.linkedProductId))
      throw new Error('Неверная ссылка на продукт покупки.')
  }
  for (const item of data.shoppingCurrent) {
    if (item.templateItemId && !templateIds.has(item.templateItemId))
      throw new Error('Неверная ссылка на позицию шаблона покупки.')
  }
  for (const recipe of data.recipes) {
    for (const item of recipe.ingredients) portion(item.nutritionSnapshot, item.quantity, item.unit)
    schemas.products.shape.per100.parse(recipeSnapshot(recipe).per100)
  }
  for (const item of data.templates.flatMap((template) => template.items))
    portion(item.nutritionSnapshot, item.quantity, item.unit)
  for (const entry of data.entries) {
    const calculated = portion(entry.nutritionSnapshot, entry.quantity, entry.unit)
    for (const key of Object.keys(calculated) as (keyof typeof calculated)[]) {
      if (Math.abs(entry[key] - calculated[key]) > Math.max(1e-8, calculated[key] * 1e-9))
        throw new Error('КБЖУ строки дневника не соответствует снимку.')
    }
  }
  if (!data.settings.length) data.settings.push(defaultSettings())
  if (!data.shoppingSettings.length)
    data.shoppingSettings.push({
      id: 'shopping',
      checkedItemsDisplayMode: 'in-place',
      templateInitialized: true,
    })
  return { ...header, data }
}
export async function restoreBackup(backup: Backup, database = db) {
  await database.transaction('rw', database.tables, async () => {
    for (const name of tableNames) {
      const table = database.table(name)
      await table.clear()
      await table.bulkAdd(backup.data[name])
    }
  })
}
export function downloadFile(file: File) {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
