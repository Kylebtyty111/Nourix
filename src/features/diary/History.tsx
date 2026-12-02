import { SelectControl, CalendarGrid, monthEnd, shiftMonth, YearControl } from '../../components/controls'
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import { Field, Heading, IconButton } from '../../components/ui'
import { db } from '../../database/db'
import { dateLabel, day } from '../../domain/dates'
import { dateSchema } from '../../domain/model'
import { getTimeline } from '../../services/diary'
import { DateTools } from './Dashboard'
import DayView from './DayView'

export default function History() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('date')
  const valid = dateSchema.safeParse(requested)
  const date = valid.success ? valid.data : day()
  const [month, setMonth] = useState(date.slice(0, 7))
  const first = month + '-01'
  const last = monthEnd(month)
  const totals = useLiveQuery(() => getTimeline([first, last]), [first, last])
  const days = useLiveQuery(
    () => db.days.where('date').between(first, last, true, true).toArray(),
    [first, last],
  )
  const rows = new Map((totals ?? []).map((row) => [row.date, row]))
  const statuses = new Set((days ?? []).filter((row) => row.isCompleted).map((row) => row.date))
  const choose = (value: string) => {
    setMonth(value.slice(0, 7))
    setParams({ date: value }, { replace: true })
  }
  const title = dateLabel(first, { month: 'long', year: 'numeric' })
  return (
    <>
      <Heading
        title="История"
        description="Календарь питания и сохранённые итоги"
        actions={<DateTools date={date} today={day()} change={choose} />}
      />
      <section className="card panel stack mb-5">
        <div className="history-calendar-header">
          <div>
            <h2>{title}</h2>
          </div>
          <div className="history-month-tools">
            <IconButton
              label="Предыдущий месяц"
              disabled={month <= '0001-01'}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={18} />
            </IconButton>
            <Field label="Месяц">
              <SelectControl
                value={month.slice(5)}
                onChange={(event) => setMonth(month.slice(0, 5) + event.target.value)}
              >
                {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((key) => (
                  <option key={key} value={key}>
                    {dateLabel('2026-' + key + '-01', { month: 'long' })}
                  </option>
                ))}
              </SelectControl>
            </Field>
            <Field label="Год">
              <YearControl month={month} change={setMonth} />
            </Field>
            <IconButton
              label="Следующий месяц"
              disabled={month >= '9999-12'}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={18} />
            </IconButton>
          </div>
        </div>
        <CalendarGrid
          month={month}
          selected={date}
          choose={choose}
          describe={(current) => {
            const row = rows.get(current)
            const complete = row?.isCompleted ?? statuses.has(current)
            return (
              (row ? (row.kind === 'archive' ? ', архив' : ', есть записи') : ', нет записей') +
              (complete ? ', день заполнен' : '')
            )
          }}
          mark={(current) => {
            const row = rows.get(current)
            const complete = row?.isCompleted ?? statuses.has(current)
            return (
              <>
                {row && row.kind !== 'detail' && <i className="dot calendar-archive" />}
                {row && row.kind !== 'archive' && <i className="dot" />}
                {complete && <i className="dot calendar-complete" />}
              </>
            )
          }}
        />
        <div className="status-key">
          <span>
            <i className="dot" />
            Есть записи
          </span>
          <span>
            <i className="dot calendar-archive" />
            Архив
          </span>
          <span>
            <i className="dot calendar-complete" />
            День заполнен
          </span>
          <span>Без метки — нет записей</span>
        </div>
      </section>
      <DayView key={date} date={date} history />
    </>
  )
}
