export function day(date = new Date()) {
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  return parts.map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0')).join('-')
}
export function localDate(key: string) {
  const [year, month, date] = key.split('-').map(Number)
  const value = new Date(0)
  value.setFullYear(year, month - 1, date)
  value.setHours(12, 0, 0, 0)
  return value
}
export function addDays(key: string, amount: number) {
  const value = localDate(key)
  value.setDate(value.getDate() + amount)
  return day(value)
}
export function dateLabel(key: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }) {
  return new Intl.DateTimeFormat('ru-RU', options).format(localDate(key))
}
export function periodRange(period: string, today = day()): [string, string] {
  if (period === 'all') return ['0001-01-01', '9999-12-31']
  const first = today.slice(0, 8) + '01'
  if (period === 'month') return [first, today]
  if (period === 'previous') {
    const end = addDays(first, -1)
    return [end.slice(0, 8) + '01', end]
  }
  return [addDays(today, -(Number(period) - 1)), today]
}
export const between = (value: string, range: [string, string]) => value >= range[0] && value <= range[1]
