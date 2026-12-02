import { db } from '../database/db'
import { day } from '../domain/dates'
import { dateSchema, defaultGoal, now, stamp } from '../domain/model'
import type { Entry, FoodItem, Meal, Nutrition, Row, Summary } from '../domain/model'
import { dayTotals, entryFrom, portion } from '../domain/nutrition'

export async function getDay(date: string) {
  return db.transaction('r', [db.entries, db.days, db.summaries, db.goals], async () => {
    const [entries, record, archive, goals] = await Promise.all([
      db.entries.where('date').equals(date).toArray(),
      db.days.get(date),
      db.summaries.get(date),
      db.goals.where('effectiveDate').belowOrEqual(date).toArray(),
    ])
    const totals = dayTotals(entries, archive ? [archive] : [], record ? [record] : [], goals)[0]
    const targets = goals
      .sort(
        (a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.createdAt.localeCompare(b.createdAt),
      )
      .at(-1)
    return {
      entries: entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      archive,
      record,
      totals,
      targets: totals?.targets ?? targets ?? defaultGoal,
    }
  })
}
export async function getTimeline(range: [string, string], database = db) {
  return database.transaction(
    'r',
    [database.entries, database.days, database.summaries, database.goals],
    async () => {
      const [entries, archives, days, goals] = await Promise.all([
        database.entries
          .where('date')
          .between(...range, true, true)
          .toArray(),
        database.summaries
          .where('date')
          .between(...range, true, true)
          .toArray(),
        database.days
          .where('date')
          .between(...range, true, true)
          .toArray(),
        database.goals.where('effectiveDate').belowOrEqual(range[1]).toArray(),
      ])
      return dayTotals(entries, archives, days, goals)
    },
  )
}
export async function addItems(items: FoodItem[], date: string, meal: Meal, database = db) {
  dateSchema.parse(date)
  await database.entries.bulkAdd(items.map((item) => entryFrom(item, date, meal)))
}
export async function editEntry(entry: Entry, quantity: number, unit: Entry['unit'], mealType: Meal) {
  await db.entries.update(entry.id, {
    quantity,
    unit,
    mealType,
    ...portion(entry.nutritionSnapshot, quantity, unit),
    updatedAt: now(),
  })
}
export async function setCompleted(date: string, complete: boolean, notes?: string) {
  await db.transaction('rw', [db.days, db.summaries], async () => {
    const existing = await db.days.get(date)
    const archive = await db.summaries.get(date)
    await db.days.put({
      date,
      isCompleted: complete,
      notes,
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    })
    if (archive) await db.summaries.update(date, { isCompleted: complete, updatedAt: now() })
  })
}
export async function copyEntries(
  from: string,
  to: string,
  scope?: { from: Meal; to: Meal },
  replace = false,
  database = db,
) {
  dateSchema.parse(from)
  dateSchema.parse(to)
  const sameScope = from === to && (!scope || scope.from === scope.to)
  if (sameScope && replace) throw new Error('Выберите другое место для замены.')
  return database.transaction('rw', [database.entries, database.days, database.summaries], async () => {
    if (!scope && (await database.summaries.get(from)))
      throw new Error(
        'В исходном дне сохранены архивные итоги. Можно скопировать отдельный приём пищи с подробными записями.',
      )
    const source = scope
      ? database.entries.where('[date+mealType]').equals([from, scope.from])
      : database.entries.where('date').equals(from)
    const items = await source.toArray()
    if (!items.length) throw new Error('В исходном рационе нет подробных записей.')
    if (replace && scope) await database.entries.where('[date+mealType]').equals([to, scope.to]).delete()
    if (replace && !scope) {
      await database.entries.where('date').equals(to).delete()
      await database.summaries.delete(to)
      await database.days.delete(to)
    }
    await database.entries.bulkAdd(items.map((item) => entryFrom(item, to, scope?.to ?? item.mealType)))
    return items.length
  })
}
export async function saveGoal(effectiveDate: string, values: Nutrition) {
  dateSchema.parse(effectiveDate)
  await db.transaction('rw', db.goals, async () => {
    const existing = await db.goals.where('effectiveDate').equals(effectiveDate).toArray()
    const record: Row<'goals'> = {
      ...values,
      id: existing[0]?.id ?? stamp().id,
      effectiveDate,
      createdAt: now(),
    }
    await db.goals.put(record)
    if (existing.length > 1) await db.goals.bulkDelete(existing.slice(1).map((goal) => goal.id))
  })
}
export async function clearDay(date: string) {
  await db.transaction('rw', [db.entries, db.days, db.summaries], async () => {
    await db.entries.where('date').equals(date).delete()
    await db.days.delete(date)
    await db.summaries.delete(date)
  })
}
export function suggestedMeal(date = new Date()): Meal {
  const hour = date.getHours()
  return hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 18 ? 'snack' : hour < 22 ? 'dinner' : 'night'
}
export function archiveRow(total: ReturnType<typeof dayTotals>[number], previous?: Summary): Summary {
  const { date, totals, targets, isCompleted, entriesCount } = total
  return {
    date,
    totals,
    targets,
    isCompleted,
    entriesCount,
    archivedAt: previous?.archivedAt ?? now(),
    updatedAt: now(),
  }
}
export const yesterday = () => {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return day(date)
}
