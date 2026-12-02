import { db } from '../database/db'
import type { NourixDatabase } from '../database/db'
import { shoppingNames, starterShopping } from '../database/seed'
import type { Row } from '../domain/model'

export const shoppingUnits = ['г', 'кг', 'мл', 'л', 'шт.', 'банка', 'упаковка', 'пачка', 'бутылка']
type Template = Row<'shoppingTemplates'>
type Current = Row<'shoppingCurrent'>
export const defaultShoppingSettings: Row<'shoppingSettings'> = {
  id: 'shopping',
  checkedItemsDisplayMode: 'in-place',
  templateInitialized: true,
}
export function fromTemplate(value: Template): Current {
  const { id, name, quantity, unit, categoryId, notes, sortOrder } = value
  return {
    id: crypto.randomUUID(),
    templateItemId: id,
    name,
    quantity,
    unit,
    categoryId,
    notes,
    sortOrder,
    isChecked: false,
  }
}
export async function restoreShopping(database = db, requireAllChecked = false) {
  return database.transaction('rw', [database.shoppingTemplates, database.shoppingCurrent], async () => {
    if (requireAllChecked && (await database.shoppingCurrent.filter((item) => !item.isChecked).count()))
      return false
    const templates = await database.shoppingTemplates.toArray()
    await database.shoppingCurrent.clear()
    await database.shoppingCurrent.bulkAdd(templates.map(fromTemplate))
    return true
  })
}
export async function initializeShopping(useStarter: boolean, database = db) {
  await database.transaction(
    'rw',
    [
      database.shoppingSettings,
      database.shoppingCategories,
      database.shoppingTemplates,
      database.shoppingCurrent,
    ],
    async () => {
      if ((await database.shoppingSettings.get('shopping'))?.templateInitialized) return
      if (useStarter) {
        const categories = await database.shoppingCategories.toArray()
        const ordered = shoppingNames.map((name) => categories.find((category) => category.name === name)!)
        if (ordered.some((category) => !category))
          throw new Error('Не удалось найти категории стартового списка.')
        await database.shoppingTemplates.bulkAdd(starterShopping(ordered))
        await restoreShopping(database)
      }
      await database.shoppingSettings.put(defaultShoppingSettings)
    },
  )
}
export function shoppingProgress(items: Current[]) {
  const checked = items.filter((item) => item.isChecked).length
  return {
    checked,
    count: items.length,
    percent: items.length ? Math.round((checked / items.length) * 100) : 0,
  }
}
export async function applyToTemplate(item: Current, database: NourixDatabase = db) {
  await database.transaction('rw', [database.shoppingTemplates, database.shoppingCurrent], async () => {
    const id = item.templateItemId ?? crypto.randomUUID()
    const existing = await database.shoppingTemplates.get(id)
    const { name, quantity, unit, categoryId, notes, sortOrder } = item
    await database.shoppingTemplates.put({
      ...existing,
      id,
      name,
      quantity,
      unit,
      categoryId,
      notes,
      sortOrder,
    })
    await database.shoppingCurrent.update(item.id, { templateItemId: id })
  })
}
