import Dexie, { type Table } from 'dexie'
import { defaultSettings } from '../domain/model'
import type { Row, TableName } from '../domain/model'
import { seedDatabase, shoppingNames } from './seed'

export const schemaVersion = 3
export const coreStores = {
  categories: 'id, name',
  products: 'id, name, categoryId',
  recipes: 'id, name',
  templates: 'id, name',
  entries: 'id, date, [date+mealType], sourceId, updatedAt',
  days: 'date',
  goals: 'id, effectiveDate',
  weights: 'id, date',
  waists: 'id, date',
  settings: 'id',
}
const shoppingStores = {
  shoppingCategories: 'id, sortOrder',
  shoppingTemplates: 'id, categoryId, sortOrder',
  shoppingCurrent: 'id, categoryId, sortOrder, templateItemId',
  shoppingSettings: 'id',
}
export const tableNames = [
  ...Object.keys(coreStores),
  'summaries',
  ...Object.keys(shoppingStores),
] as TableName[]

export class NourixDatabase extends Dexie {
  declare categories: Table<Row<'categories'>, string>
  declare products: Table<Row<'products'>, string>
  declare recipes: Table<Row<'recipes'>, string>
  declare templates: Table<Row<'templates'>, string>
  declare entries: Table<Row<'entries'>, string>
  declare days: Table<Row<'days'>, string>
  declare goals: Table<Row<'goals'>, string>
  declare weights: Table<Row<'weights'>, string>
  declare waists: Table<Row<'waists'>, string>
  declare settings: Table<Row<'settings'>, string>
  declare summaries: Table<Row<'summaries'>, string>
  declare shoppingCategories: Table<Row<'shoppingCategories'>, string>
  declare shoppingTemplates: Table<Row<'shoppingTemplates'>, string>
  declare shoppingCurrent: Table<Row<'shoppingCurrent'>, string>
  declare shoppingSettings: Table<Row<'shoppingSettings'>, string>

  constructor(name = 'Nourix') {
    super(name)
    this.version(1).stores(coreStores)
    this.version(2)
      .stores({ summaries: 'date, archivedAt' })
      .upgrade((transaction) =>
        transaction
          .table('settings')
          .toCollection()
          .modify((settings) => {
            settings.cleanupMode ??= 'off'
            if (settings.retentionDays === undefined) settings.retentionDays = 30
            settings.archiveRetentionDays ??= null
            settings.backupReminderIntervalDays ??= 30
            settings.initializedAt ??= defaultSettings().initializedAt
          }),
      )
    this.version(3)
      .stores(shoppingStores)
      .upgrade(async (transaction) => {
        await transaction.table('shoppingCategories').bulkAdd(
          shoppingNames.map((name, sortOrder) => ({
            id: crypto.randomUUID(),
            name,
            sortOrder,
          })),
        )
        await transaction
          .table('shoppingSettings')
          .put({ id: 'shopping', checkedItemsDisplayMode: 'in-place', templateInitialized: false })
      })
    this.on('populate', () => seedDatabase(this))
  }
}
export const db = new NourixDatabase()
