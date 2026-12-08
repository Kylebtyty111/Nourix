import { db } from '../database/db'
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
export async function addShoppingTemplate(database = db) {
  return database.transaction('rw', [database.shoppingTemplates, database.shoppingCurrent], async () => {
    const [templates, current] = await Promise.all([
      database.shoppingTemplates.orderBy('sortOrder').toArray(),
      database.shoppingCurrent.orderBy('sortOrder').toArray(),
    ])
    const present = new Set(current.map((item) => item.templateItemId))
    const firstOrder = (current.at(-1)?.sortOrder ?? -1) + 1
    const additions = templates
      .filter((item) => !present.has(item.id))
      .map((item, index) => ({
        ...fromTemplate(item),
        sortOrder: firstOrder + index,
      }))
    await database.shoppingCurrent.bulkAdd(additions)
    return additions.length
  })
}

export async function finishShopping(database = db, requireAllChecked = false) {
  return database.transaction('rw', database.shoppingCurrent, async () => {
    if (requireAllChecked && (await database.shoppingCurrent.filter((item) => !item.isChecked).count()))
      return false
    await database.shoppingCurrent.clear()
    return true
  })
}

export async function initializeShopping(useStarter: boolean, database = db) {
  await database.transaction(
    'rw',
    [database.shoppingSettings, database.shoppingCategories, database.shoppingTemplates],
    async () => {
      if ((await database.shoppingSettings.get('shopping'))?.templateInitialized) return
      if (useStarter) {
        const categories = await database.shoppingCategories.toArray()
        const ordered = shoppingNames.map((name) => categories.find((category) => category.name === name)!)
        if (ordered.some((category) => !category))
          throw new Error('Не удалось найти категории стартового списка.')
        await database.shoppingTemplates.bulkAdd(starterShopping(ordered))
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
