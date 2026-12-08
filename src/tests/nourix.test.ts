import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { coreStores, db, NourixDatabase, schemaVersion } from '../database/db'
import { addDays, periodRange } from '../domain/dates'
import { defaultGoal, defaultSettings, schemas, stamp } from '../domain/model'
import type { Recipe, Snapshot } from '../domain/model'
import {
  dayAverage,
  dayTotals,
  decimal,
  entryFrom,
  goalOn,
  newItem,
  portion,
  recipeSnapshot,
  remaining,
  rollingMeasurements,
} from '../domain/nutrition'
import { errorText } from '../components/ui'
import { estimateStorage } from '../services/cache'
import { createBackup, parseBackup, restoreBackup } from '../services/backup'
import { addItems, copyEntries, getDay, getTimeline, saveGoal, setCompleted } from '../services/diary'
import {
  addShoppingTemplate,
  finishShopping,
  initializeShopping,
  shoppingProgress,
} from '../services/shopping'
import { applyCleanup, automaticCleanup, cleanupPlan, readData, resetData } from '../services/storage'
import {
  decodeCsv,
  importStatistics,
  parseStatistics,
  statisticsConflicts,
  statisticsFile,
} from '../services/statistics'

const rice: Snapshot = {
  name: 'Рис',
  baseUnit: 'г',
  per100: { calories: 350, protein: 7, fat: 1, carbs: 78 },
}
const milk: Snapshot = {
  name: 'Молоко',
  baseUnit: 'мл',
  per100: { calories: 44, protein: 3, fat: 1.5, carbs: 4.7 },
}
function item(amount = 70, snapshot = rice) {
  return newItem('product', crypto.randomUUID(), snapshot, amount, snapshot.baseUnit)
}
const first = '2026-01-01'
const later = '2026-03-10'
const range: [string, string] = [first, later]

describe('Расчёты питания и измерений', () => {
  it('масштабирует КБЖУ по данным упаковки и принимает дробные граммы', () => {
    expect(portion(rice, 70, 'г')).toEqual({ calories: 245, protein: 4.9, fat: 0.7, carbs: 54.6 })
    expect(portion(rice, decimal('70,5'), 'г').calories).toBe(246.75)
    expect(decimal('70.5')).toBe(70.5)
    expect(() => decimal('-1')).toThrow()
    expect(() => portion(rice, 0, 'г')).toThrow()
  })
  it('использует плотность жидкости и массу штуки только при их наличии', () => {
    expect(portion(milk, 250, 'мл').calories).toBe(110)
    expect(() => portion(milk, 250, 'г')).toThrow()
    expect(portion({ ...milk, density: 1.25 }, 250, 'г').calories).toBe(88)
    expect(portion({ ...rice, pieceWeightGrams: 25 }, 2, 'шт.').calories).toBe(175)
  })
  it('учитывает выход готового блюда и размер порции', () => {
    const recipe: Recipe = {
      ...stamp(),
      name: 'Рис',
      finishedWeightGrams: 200,
      servingsCount: 4,
      isFavorite: false,
      isArchived: false,
      ingredients: [{ ...item(100), sourceType: 'product' }],
    }
    expect(recipeSnapshot(recipe).per100.calories).toBe(175)
    expect(portion(recipeSnapshot(recipe), 2, 'порц.').calories).toBe(175)
    expect(recipeSnapshot({ ...recipe, finishedWeightGrams: 100 }).per100.calories).toBe(350)
  })
  it('суммирует записи и сохраняет отрицательный остаток при превышении', () => {
    const entries = [entryFrom(item(400), first, 'breakfast'), entryFrom(item(400), first, 'lunch')]
    const total = dayTotals(entries, [], [], [])[0]
    expect(total.totals.calories).toBe(2800)
    expect(remaining(defaultGoal, total.totals)).toEqual({
      calories: -550,
      protein: 104,
      fat: 62,
      carbs: -379,
    })
  })
  it('не учитывает пропущенные дни при среднем КБЖУ', () => {
    const stats = dayTotals(
      [entryFrom(item(100), first, 'lunch'), entryFrom(item(200), later, 'dinner')],
      [],
      [],
      [],
    )
    expect(stats).toHaveLength(2)
    expect(dayAverage(stats).calories).toBe(525)
  })
  it('считает скользящее среднее по семи календарным дням и фактическим записям', () => {
    const rolling = rollingMeasurements([
      { ...stamp(), date: '2026-01-08', value: 75 },
      { ...stamp(), date: '2026-01-01', value: 79 },
      { ...stamp(), date: '2026-01-02', value: 77 },
    ])
    expect(rolling[1]).toMatchObject({ average: 78, count: 2 })
    expect(rolling[2]).toMatchObject({ average: 76, count: 2 })
  })
  it('формирует диапазоны локальных дат при смене месяца и года', () => {
    expect(periodRange('previous', '2026-01-15')).toEqual(['2025-12-01', '2025-12-31'])
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
  })
})

describe('Данные IndexedDB и обмен файлами', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  afterEach(async () => {
    await db.delete()
  })
  it('показывает доступную оценку базы без браузерных Storage API', async () => {
    const estimate = await estimateStorage()
    expect(estimate.indexedBytes).toBeGreaterThan(0)
    expect(estimate.cacheBytes).toBeUndefined()
    expect(estimate.persisted).toBeUndefined()
  })
  it('объясняет переполнение квоты и не очищает данные', async () => {
    expect(errorText({ name: 'QuotaExceededError' })).toMatch(/резервную копию/)
    expect(errorText({ inner: { name: 'QuotaExceededError' } })).toMatch(/архивируйте/)
    expect(await db.products.count()).toBe(26)
  })
  it('создаёт справочный каталог и настройки без фиктивного дневника и замеров', async () => {
    expect(await db.products.count()).toBe(26)
    expect((await db.products.toArray()).every((row) => row.isReference)).toBe(true)
    expect(await db.entries.count()).toBe(0)
    expect(await db.weights.count()).toBe(0)
    expect(await db.waists.count()).toBe(0)
    expect(await db.settings.get('user')).toMatchObject({ cleanupMode: 'off', archiveRetentionDays: null })
  })
  it('копирует день без смены приёма пищи и создаёт независимые записи', async () => {
    await addItems([item()], first, 'breakfast')
    await addItems([item(100)], first, 'lunch')
    await copyEntries(first, later)
    const duplicate = await db.entries.where('date').equals(later).toArray()
    expect(duplicate.map((row) => row.mealType).sort()).toEqual(['breakfast', 'lunch'])
    await db.entries.delete(duplicate[0].id)
    expect(await db.entries.where('date').equals(first).count()).toBe(2)
  })
  it('заменяет только выбранный приём пищи и переносит копию в другой приём', async () => {
    await addItems([item()], first, 'lunch')
    await addItems([item(100)], later, 'dinner')
    await addItems([item(30)], later, 'breakfast')
    await copyEntries(first, later, { from: 'lunch', to: 'dinner' }, true)
    const result = await getDay(later)
    expect(result.entries.map((row) => row.quantity).sort()).toEqual([30, 70])
    expect(result.entries.find((row) => row.mealType === 'dinner')?.quantity).toBe(70)
  })
  it('добавляет шаблон с изменённой граммовкой и сохраняет исходные данные', async () => {
    const template = {
      ...stamp(),
      name: 'Шаблон',
      items: [item()],
      defaultMealType: 'dinner' as const,
      isFavorite: false,
    }
    await db.templates.add(template)
    await addItems(
      template.items.map((row) => ({ ...row, quantity: 40 })),
      first,
      template.defaultMealType,
    )
    expect((await getDay(first)).entries[0].calories).toBe(140)
    expect((await db.templates.get(template.id))?.items[0].quantity).toBe(70)
  })
  it('сохраняет снимок пищевой ценности после редактирования и удаления продукта', async () => {
    const product = (await db.products.toArray()).find((row) => row.per100.calories === 350)!
    await addItems([newItem('product', product.id, rice, 70, 'г')], first, 'lunch')
    await db.products.update(product.id, { per100: { ...rice.per100, calories: 300 } })
    await db.products.delete(product.id)
    const record = (await getDay(first)).entries[0]
    expect(record.calories).toBe(245)
    expect(portion(record.nutritionSnapshot, 100, 'г').calories).toBe(350)
  })
  it('подбирает действовавшую цель для каждого дня', async () => {
    await saveGoal(later, { ...defaultGoal, calories: 2150 })
    const goals = await db.goals.orderBy('effectiveDate').toArray()
    expect(goalOn(first, goals).calories).toBe(2250)
    expect(goalOn(later, goals).calories).toBe(2150)
  })
  it('архивирует транзакционно, добавляет новые записи к архиву, повторно архивирует без удвоения', async () => {
    await addItems([item()], first, 'lunch')
    await addItems([item()], later, 'lunch')
    await setCompleted(first, true)
    await db.settings.update('user', { cleanupMode: 'archive', retentionDays: 30 })
    expect(await automaticCleanup(later)).toEqual({ detailed: 1, archived: 0, dates: 1 })
    expect((await getTimeline(range))[0]).toMatchObject({
      kind: 'archive',
      totals: { calories: 245 },
      isCompleted: true,
    })
    await addItems([item(50)], first, 'lunch')
    expect((await getTimeline(range))[0]).toMatchObject({
      kind: 'both',
      totals: { calories: 420 },
      entriesCount: 2,
    })
    await expect(copyEntries(first, later)).rejects.toThrow('архивные итоги')
    await automaticCleanup(later)
    expect((await getTimeline(range))[0]).toMatchObject({
      kind: 'archive',
      totals: { calories: 420 },
      entriesCount: 2,
    })
    expect(await automaticCleanup(later)).toEqual({ detailed: 0, archived: 0, dates: 0 })
  })
  it('сохраняет подробную историю при ошибке записи архива', async () => {
    await addItems([item()], first, 'lunch')
    await db.settings.update('user', { cleanupMode: 'archive', retentionDays: 30 })
    const exhaustQuota = () => {
      throw new DOMException('Хранилище заполнено', 'QuotaExceededError')
    }
    db.summaries.hook('creating', exhaustQuota)
    try {
      await expect(automaticCleanup(later)).rejects.toThrow()
      expect(await db.entries.count()).toBe(1)
      expect(await db.summaries.count()).toBe(0)
    } finally {
      db.summaries.hook('creating').unsubscribe(exhaustQuota)
    }
  })
  it('соблюдает независимые сроки архивных итогов и подробных записей', async () => {
    await addItems([item()], first, 'lunch')
    await db.settings.update('user', { cleanupMode: 'archive', retentionDays: 30 })
    await automaticCleanup(later)
    await addItems([item(50)], first, 'dinner')
    await db.settings.update('user', { cleanupMode: 'off', archiveRetentionDays: 30 })
    expect(await automaticCleanup(later)).toEqual({ detailed: 0, archived: 1, dates: 1 })
    expect((await getTimeline(range))[0]).toMatchObject({ kind: 'detail', totals: { calories: 175 } })
    await db.settings.update('user', { cleanupMode: 'archive', archiveRetentionDays: null })
    await automaticCleanup(later)
    await addItems([item()], first, 'dinner')
    await db.settings.update('user', { cleanupMode: 'delete' })
    await automaticCleanup(later)
    expect((await getTimeline(range))[0]).toMatchObject({ kind: 'archive', totals: { calories: 175 } })
  })
  it('очищает выбранную историю, сохраняя измерения, каталог и покупки', async () => {
    await initializeShopping(true)
    await addShoppingTemplate()
    await addItems([item()], first, 'lunch')
    await addItems([item()], later, 'lunch')
    await db.weights.add({ ...stamp(), date: first, value: 79 })
    await db.waists.add({ ...stamp(), date: first, value: 84 })
    const options = {
      categories: ['entries'] as ['entries'],
      range: [first, first] as [string, string],
      mode: 'delete' as const,
      catalogue: {},
    }
    const plan = cleanupPlan(await readData(), options)
    expect(plan.count).toBe(1)
    await applyCleanup(options, plan)
    expect(await db.entries.count()).toBe(1)
    expect([
      await db.weights.count(),
      await db.waists.count(),
      await db.products.count(),
      await db.shoppingCurrent.count(),
    ]).toEqual([1, 1, 26, 18])
  })
  it('не выполняет устаревший план удаления', async () => {
    await addItems([item()], first, 'lunch')
    const options = { categories: ['entries'] as ['entries'], range, mode: 'delete' as const, catalogue: {} }
    const plan = cleanupPlan(await readData(), options)
    await addItems([item()], later, 'dinner')
    await expect(applyCleanup(options, plan)).rejects.toThrow('Данные изменились')
    expect(await db.entries.count()).toBe(2)
  })
  it('пополняет покупки без дублей и очищает текущий список при завершении', async () => {
    await initializeShopping(true)
    await addShoppingTemplate()
    expect(await addShoppingTemplate()).toBe(0)
    const sample = (await db.shoppingCurrent.toArray()).find((row) => row.unit === 'кг')!
    const sampleTemplate = await db.shoppingTemplates.get(sample.templateItemId!)
    await db.shoppingCurrent.update(sample.id, { quantity: 12.5, unit: 'мешок', isChecked: true })
    await db.shoppingCurrent.add({
      ...sample,
      id: crypto.randomUUID(),
      name: 'Временная позиция',
      templateItemId: undefined,
      isChecked: false,
    })
    db.close()
    await db.open()
    expect(shoppingProgress(await db.shoppingCurrent.toArray())).toMatchObject({
      checked: 1,
      count: 19,
      percent: 5,
    })
    expect(await finishShopping(db, true)).toBe(false)
    await db.shoppingCurrent.toCollection().modify({ isChecked: false })
    expect(await db.shoppingCurrent.get(sample.id)).toMatchObject({
      quantity: 12.5,
      unit: 'мешок',
      isChecked: false,
    })
    expect(await addShoppingTemplate()).toBe(0)
    await finishShopping()
    expect(await db.shoppingCurrent.count()).toBe(0)
    expect(await db.shoppingTemplates.count()).toBe(18)
    expect(await addShoppingTemplate()).toBe(18)
    expect(shoppingProgress(await db.shoppingCurrent.toArray())).toEqual({
      checked: 0,
      count: 18,
      percent: 0,
    })
    const rows = await db.shoppingCurrent.toArray()
    expect(rows.find((row) => row.templateItemId === sample.templateItemId)?.quantity).toBe(
      sampleTemplate?.quantity,
    )
    expect(rows.some((row) => row.name === 'Временная позиция')).toBe(false)
    expect(db.tables.some((row) => row.name.toLowerCase().includes('shoppinghistory'))).toBe(false)
    await db.shoppingTemplates.clear()
    await initializeShopping(true)
    await addShoppingTemplate()
    expect(await db.shoppingTemplates.count()).toBe(0)
  })
  it('создаёт шаблон отдельно и добавляет только отсутствующие позиции, сохраняя разовые покупки и галочки', async () => {
    await initializeShopping(true)
    expect(await db.shoppingCurrent.count()).toBe(0)
    const firstTemplate = (await db.shoppingTemplates.toArray())[0]
    await addShoppingTemplate()
    const existing = (await db.shoppingCurrent.where('templateItemId').equals(firstTemplate.id).first())!
    await db.shoppingCurrent.update(existing.id, { quantity: 12, isChecked: true })
    await db.shoppingCurrent.add({
      ...existing,
      id: crypto.randomUUID(),
      name: 'Разовая покупка',
      templateItemId: undefined,
    })
    await db.shoppingTemplates.add({ ...firstTemplate, id: crypto.randomUUID(), name: 'Новая позиция' })
    expect(await addShoppingTemplate()).toBe(1)
    expect(await db.shoppingCurrent.get(existing.id)).toMatchObject({ quantity: 12, isChecked: true })
    expect(await db.shoppingCurrent.count()).toBe(20)
  })
  it('проверяет и восстанавливает полный JSON вместе с отметками и архивом', async () => {
    await initializeShopping(true)
    await addShoppingTemplate()
    const sample = (await db.shoppingCurrent.toArray())[0]
    await db.shoppingCurrent.update(sample.id, { isChecked: true })
    await addItems([item()], first, 'lunch')
    await db.settings.update('user', { cleanupMode: 'archive', retentionDays: 30 })
    await automaticCleanup(later)
    const backup = parseBackup(await (await createBackup()).text())
    await resetData()
    expect(await db.products.count()).toBe(0)
    await restoreBackup(backup)
    expect(await db.shoppingCurrent.get(sample.id)).toMatchObject({ isChecked: true })
    expect((await db.summaries.get(first))?.totals.calories).toBe(245)
    expect(await db.products.count()).toBe(26)
  })
  it('отклоняет повреждённые снимки, неизвестные версии и невозможные ссылки', async () => {
    await addItems([item()], first, 'lunch')
    const text = await (await createBackup()).text()
    const damaged = JSON.parse(text)
    damaged.data.entries[0].calories = 1
    expect(() => parseBackup(JSON.stringify(damaged))).toThrow()
    damaged.schemaVersion = 999
    expect(() => parseBackup(JSON.stringify(damaged))).toThrow()
    const wrongCategory = JSON.parse(text)
    wrongCategory.data.products[0].categoryId = crypto.randomUUID()
    expect(() => parseBackup(JSON.stringify(wrongCategory))).toThrow('Не найдена категория')
    expect(await db.entries.count()).toBe(1)
  })
  it('создаёт настоящий XLSX и BOM CSV, импортирует итоги с разрешением конфликтов', async () => {
    await addItems([item()], first, 'lunch')
    const xlsx = await statisticsFile('xlsx', range, { extra: true, weight: true, waist: true, totals: true })
    expect(Array.from(new Uint8Array(await xlsx.slice(0, 2).arrayBuffer()))).toEqual([80, 75])
    const excel = await parseStatistics(xlsx)
    expect(excel[0]).toMatchObject({
      date: first,
      totals: { calories: 245, protein: 4.9 },
      targets: { calories: 2250 },
    })
    const csv = await statisticsFile('csv', range)
    expect(Array.from(new Uint8Array(await csv.slice(0, 3).arrayBuffer()))).toEqual([239, 187, 191])
    expect(decodeCsv(await csv.text())[0]).toHaveLength(5)
    const rows = await parseStatistics(csv)
    const conflicts = await statisticsConflicts(rows)
    expect(conflicts).toEqual({ total: 1, detailed: 1 })
    expect(await importStatistics(rows, false, conflicts)).toBe(0)
    expect(await importStatistics(rows, true, conflicts)).toBe(1)
    expect(await db.entries.count()).toBe(0)
    expect((await db.summaries.get(first))?.totals.protein).toBe(4.9)
  })
  it('обновляет локальную схему с версии 1, сохраняя записи', async () => {
    const name = 'Nourix-migration-' + crypto.randomUUID()
    const old = new Dexie(name)
    old.version(1).stores(coreStores)
    await old.open()
    const record = entryFrom(item(), first, 'breakfast')
    const {
      cleanupMode,
      retentionDays,
      archiveRetentionDays,
      backupReminderIntervalDays,
      initializedAt,
      ...legacy
    } = defaultSettings()
    await old.table('entries').add(record)
    await old.table('settings').add(legacy)
    old.close()
    const upgraded = new NourixDatabase(name)
    try {
      await upgraded.open()
      expect(upgraded.verno).toBe(schemaVersion)
      expect(await upgraded.entries.get(record.id)).toEqual(record)
      expect(schemas.settings.parse(await upgraded.settings.get('user')).cleanupMode).toBe('off')
      expect(await upgraded.shoppingCategories.count()).toBe(10)
      expect(await upgraded.summaries.count()).toBe(0)
    } finally {
      await upgraded.delete()
    }
  })
})
