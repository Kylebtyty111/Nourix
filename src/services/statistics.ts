import { db } from '../database/db'
import { day } from '../domain/dates'
import { dateSchema, nutrientKeys, now } from '../domain/model'
import type { Nutrition, Summary } from '../domain/model'
import { dayAverage, goalOn } from '../domain/nutrition'
import { getTimeline } from './diary'

const columns = ['Дата', 'Калории, ккал', 'Белки, г', 'Жиры, г', 'Углеводы, г']
const extras = [
  'Цель калорий',
  'Цель белков',
  'Цель жиров',
  'Цель углеводов',
  'Отклонение от цели',
  'Статус заполнения дня',
  'Тип записи',
]
const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export type ExportOptions = { extra?: boolean; weight?: boolean; waist?: boolean; totals?: boolean }
export function encodeCsv(rows: (string | number)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const cell = typeof value === 'number' ? String(value).replace('.', ',') : value
            const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(cell) ? "'" + cell : cell
            return '"' + safe.replaceAll('"', '""') + '"'
          })
          .join(';'),
      )
      .join('\r\n')
  )
}
export async function statisticsFile(
  kind: 'xlsx' | 'csv',
  range: [string, string],
  options: ExportOptions = {},
) {
  const timeline = await getTimeline(range)
  const list = timeline.map((row) => [
    row.date,
    ...nutrientKeys.map((key) => row.totals[key]),
    ...(options.extra
      ? [
          ...nutrientKeys.map((key) => row.targets[key]),
          row.totals.calories - row.targets.calories,
          row.isCompleted ? 'Заполнен' : 'Не завершён',
          { detail: 'Подробная', archive: 'Архивная', both: 'Архивная и подробная' }[row.kind],
        ]
      : []),
  ])
  const headings = [...columns, ...(options.extra ? extras : [])]
  const from = range[0] === '0001-01-01' ? (timeline[0]?.date ?? day()) : range[0]
  const to = range[1] === '9999-12-31' ? (timeline.at(-1)?.date ?? day()) : range[1]
  const name = 'Nourix_Nutrition_' + from + '_' + to + '.' + kind
  if (kind === 'csv')
    return new File([encodeCsv([headings, ...list])], name, { type: 'text/csv;charset=utf-8' })
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Nourix'
  function addSheet(title: string, headers: string[], values: (string | number | Date)[][], dates = true) {
    const sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.addRows([headers, ...values])
    sheet.columns.forEach((column, index) => {
      column.width = Math.max(index === 0 ? 16 : 17, headers[index].length + 4)
      if (dates && index === 0) column.numFmt = 'dd.mm.yyyy'
      else column.numFmt = '#,##0.0'
    })
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, values.length + 1), column: headers.length },
    }
    sheet.getRow(1).height = 23
    sheet.getRow(1).eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD5EFE4' } }
      cell.font = { bold: true, color: { argb: 'FF24473D' } }
      cell.alignment = { vertical: 'middle' }
    })
  }
  const excelDate = (key: string) => new Date(key + 'T00:00:00Z')
  addSheet(
    'Питание',
    headings,
    list.map((row) => [excelDate(String(row[0])), ...row.slice(1)]),
  )
  const measures = [
    ['weights', options.weight, 'Вес', 'Вес, кг'],
    ['waists', options.waist, 'Обхват талии', 'Обхват, см'],
  ] as const
  for (const [table, enabled, title, header] of measures) {
    if (!enabled) continue
    const data = await db[table]
      .where('date')
      .between(...range, true, true)
      .toArray()
    addSheet(
      title,
      ['Дата', header, 'Заметка'],
      data.map((row) => [excelDate(row.date), row.value, row.notes ?? '']),
    )
  }
  if (options.totals) {
    const average = dayAverage(timeline)
    addSheet(
      'Сводная статистика',
      ['Показатель', 'Значение'],
      [
        ['Дней с данными', timeline.length],
        ['Полностью заполнено', timeline.filter((row) => row.isCompleted).length],
        ...nutrientKeys.map((key, index) => [columns[index + 1], average[key]] as [string, number]),
      ],
      false,
    )
  }
  return new File([(await workbook.xlsx.writeBuffer()) as ArrayBuffer], name, { type: xlsxType })
}
export async function measurementsFile(type: 'weights' | 'waists') {
  const data = await db[type].orderBy('date').toArray()
  const label = type === 'weights' ? 'Вес, кг' : 'Талия, см'
  return new File(
    [encodeCsv([['Дата', label, 'Заметка'], ...data.map((row) => [row.date, row.value, row.notes ?? ''])])],
    'Nourix_' + type + '_' + day() + '.csv',
    { type: 'text/csv;charset=utf-8' },
  )
}
export function decodeCsv(input: string) {
  const value = input.replace(/^\uFEFF/, '')
  const first = value.split(/\r?\n/, 1)[0]
  const delimiter = first.includes(';') ? ';' : first.includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let field = ''
  let row: string[] = []
  let quote = false
  for (let index = 0; index < value.length; index++) {
    const character = value[index]
    if (character === '"') {
      if (quote && value[index + 1] === '"') {
        field += '"'
        index++
      } else if (quote || field === '') quote = !quote
      else throw new Error('Некорректная кавычка в CSV.')
    } else if (!quote && character === delimiter) {
      row.push(field)
      field = ''
    } else if (!quote && character === '\n') {
      row.push(field.replace(/\r$/, ''))
      rows.push(row)
      row = []
      field = ''
    } else field += character
  }
  if (quote) throw new Error('Незакрытая кавычка в CSV.')
  if (field || row.length) rows.push([...row, field.replace(/\r$/, '')])
  return rows
}
const normalize = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
function parseDate(value: unknown) {
  if (value instanceof Date) return dateSchema.parse(value.toISOString().slice(0, 10))
  if (typeof value === 'number' && Number.isInteger(value) && value > 60 && value < 2_958_466) {
    return dateSchema.parse(new Date(Date.UTC(1899, 11, 30) + value * 86_400_000).toISOString().slice(0, 10))
  }
  const text = String(value).trim()
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
  return dateSchema.parse(
    match ? match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0') : text,
  )
}
export async function parseStatistics(file: File) {
  let rows: unknown[][]
  if (/\.xlsx$/i.test(file.name)) {
    const { default: ExcelJS } = await import('exceljs')
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await file.arrayBuffer())
    const sheet = book.getWorksheet('Питание') ?? book.worksheets[0]
    rows = []
    sheet?.eachRow((row, rowNumber) => {
      const cells = Array.from(
        { length: Math.max(row.cellCount, 1) },
        (_, index) => row.getCell(index + 1).value,
      )
      if (book.properties.date1904 && typeof cells[0] === 'number' && rowNumber > 1) cells[0] += 1462
      rows.push(cells)
    })
  } else if (/\.csv$/i.test(file.name)) rows = decodeCsv(await file.text())
  else throw new Error('Выберите файл XLSX или CSV.')
  const [head = [], ...data] = rows
  const headings = head.map(normalize)
  const indexOf = (...names: string[]) => headings.findIndex((header) => names.includes(header))
  const dateIndex = indexOf('дата', 'date')
  const base = [
    indexOf('калории, ккал', 'калории', 'calories'),
    indexOf('белки, г', 'белки', 'protein'),
    indexOf('жиры, г', 'жиры', 'fat'),
    indexOf('углеводы, г', 'углеводы', 'carbs'),
  ]
  const goal = extras.slice(0, 4).map((label) => indexOf(normalize(label)))
  const completed = indexOf(normalize(extras[5]))
  if (dateIndex < 0 || base.some((index) => index < 0))
    throw new Error('Отсутствуют обязательные столбцы Дата, Калории, Белки, Жиры и Углеводы.')
  const goals = await db.goals.orderBy('effectiveDate').toArray()
  const dates = new Set<string>()
  const result: Summary[] = []
  for (const [index, row] of data.entries()) {
    if (row.every((cell) => cell == null || String(cell).trim() === '')) continue
    try {
      const date = parseDate(row[dateIndex])
      if (dates.has(date)) throw new Error('Дата повторяется.')
      dates.add(date)
      const fallback = goalOn(date, goals)
      const read = (input: unknown) => {
        if (
          typeof input !== 'number' &&
          (typeof input !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(input.trim()))
        )
          throw new Error('КБЖУ должно быть числом.')
        const value = Number(String(input).trim().replace(',', '.'))
        if (!Number.isFinite(value) || value < 0) throw new Error('КБЖУ должно быть неотрицательным.')
        return value
      }
      const totals = Object.fromEntries(nutrientKeys.map((key, i) => [key, read(row[base[i]])])) as Nutrition
      const targets = Object.fromEntries(
        nutrientKeys.map((key, i) => [
          key,
          goal[i] >= 0 && row[goal[i]] != null && row[goal[i]] !== '' ? read(row[goal[i]]) : fallback[key],
        ]),
      ) as Nutrition
      result.push({
        date,
        totals,
        targets,
        isCompleted: ['заполнен', 'да', 'true', '1'].includes(normalize(row[completed])),
        entriesCount: 0,
        archivedAt: now(),
        updatedAt: now(),
      })
    } catch (error) {
      throw new Error(
        'Строка ' + (index + 2) + '. ' + (error instanceof Error ? error.message : String(error)),
      )
    }
  }
  if (!result.length) throw new Error('В файле нет дневных итогов.')
  return result.sort((a, b) => a.date.localeCompare(b.date))
}
export async function statisticsConflicts(rows: Summary[]) {
  const dates = rows.map((row) => row.date)
  const [details, summaries, days] = await Promise.all([
    db.entries.where('date').anyOf(dates).uniqueKeys(),
    db.summaries.where('date').anyOf(dates).primaryKeys(),
    db.days.where('date').anyOf(dates).primaryKeys(),
  ])
  return { total: new Set([...details, ...summaries, ...days]).size, detailed: details.length }
}
export async function importStatistics(
  rows: Summary[],
  replace: boolean,
  expected: { total: number; detailed: number },
) {
  return db.transaction('rw', [db.entries, db.summaries, db.days], async () => {
    const conflicts = await statisticsConflicts(rows)
    if (conflicts.total !== expected.total || conflicts.detailed !== expected.detailed)
      throw new Error('Конфликты изменились. Повторите проверку файла.')
    const incoming: Summary[] = []
    for (const row of rows) {
      const entries = db.entries.where('date').equals(row.date)
      if (
        !replace &&
        ((await entries.count()) || (await db.summaries.get(row.date)) || (await db.days.get(row.date)))
      )
        continue
      if (replace) {
        await entries.delete()
        await db.days.delete(row.date)
      }
      incoming.push(row)
    }
    await db.summaries.bulkPut(incoming)
    return incoming.length
  })
}
