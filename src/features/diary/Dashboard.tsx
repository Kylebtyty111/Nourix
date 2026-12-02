import { DateControl } from '../../components/controls'
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ChartNoAxesCombined, Ruler, Target } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { Button, Heading, IconButton } from '../../components/ui'
import { addDays, dateLabel, day } from '../../domain/dates'
import { format } from '../../domain/nutrition'
import { getTimeline } from '../../services/diary'
import DayView from './DayView'

export function DateTools({
  date,
  change,
  today,
}: {
  date: string
  change: (value: string) => void
  today: string
}) {
  return (
    <div className="date-tools">
      <IconButton
        label="Предыдущий день"
        disabled={date <= '0001-01-01'}
        onClick={() => change(addDays(date, -1))}
      >
        <ChevronLeft size={18} />
      </IconButton>
      <DateControl aria-label="Выбрать дату" value={date} onChange={(event) => change(event.target.value)} />
      <IconButton
        label="Следующий день"
        disabled={date >= '9999-12-31'}
        onClick={() => change(addDays(date, 1))}
      >
        <ChevronRight size={18} />
      </IconButton>
      {date !== today && (
        <Button kind="ghost" onClick={() => change(today)}>
          Сегодня
        </Button>
      )}
    </div>
  )
}
export default function Dashboard() {
  const [today, setToday] = useState(day)
  const [selected, setSelected] = useState<string>()
  useEffect(() => {
    const update = () => setToday(day())
    document.addEventListener('visibilitychange', update)
    const timer = window.setInterval(update, 30000)
    return () => {
      document.removeEventListener('visibilitychange', update)
      clearInterval(timer)
    }
  }, [])
  const date = selected ?? today
  const formatted = dateLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <>
      <Heading
        kicker="Дневник питания"
        title={date === today ? 'Сегодня' : formatted[0].toUpperCase() + formatted.slice(1)}
        description={date === today ? formatted[0].toUpperCase() + formatted.slice(1) : undefined}
        actions={
          <DateTools
            date={date}
            today={today}
            change={(value) => setSelected(value === today ? undefined : value)}
          />
        }
      />
      <DayView
        key={date}
        date={date}
        extras={
          <>
            <Week today={today} />
            <Link to="/analysis?tab=weight" className="card panel row">
              <span className="tile">
                <Ruler size={19} />
              </span>
              <span className="row-body">
                <strong>Вес и замеры</strong>
                <small>История измерений</small>
              </span>
              <ChevronRight size={18} />
            </Link>
            <Link to="/settings" className="card panel row">
              <span className="tile">
                <Target size={19} />
              </span>
              <span className="row-body">
                <strong>Дневные цели</strong>
                <small>Настройка калорий и БЖУ</small>
              </span>
              <ChevronRight size={18} />
            </Link>
          </>
        }
      />
    </>
  )
}
function Week({ today }: { today: string }) {
  const first = addDays(today, -6)
  const rows = useLiveQuery(() => getTimeline([first, today]), [first, today])
  const map = new Map(rows?.map((row) => [row.date, row]))
  const max = Math.max(1, ...(rows ?? []).map((row) => Math.max(row.targets.calories, row.totals.calories)))
  return (
    <section className="card week-card">
      <div className="week-head">
        <span className="tile">
          <ChartNoAxesCombined size={18} />
        </span>
        <div>
          <h3>Последние 7 дней</h3>
          <small>Калории по дням</small>
        </div>
        <Link className="button button-icon" to="/analysis" aria-label="Открыть анализ">
          <ChevronRight size={17} />
        </Link>
      </div>
      <div className="week-bars">
        {Array.from({ length: 7 }, (_, index) => {
          const date = addDays(first, index)
          const row = map.get(date)
          return (
            <Link
              to={'/history?date=' + date}
              key={date}
              className={'week-col ' + (date === today ? 'today' : '')}
              aria-label={
                dateLabel(date) + (row ? ' · ' + format(row.totals.calories, 0) + ' ккал' : ' · без записей')
              }
            >
              <span className="week-track">
                {row && <span style={{ height: Math.max(3, (row.totals.calories / max) * 100) + '%' }} />}
              </span>
              <span>{dateLabel(date, { weekday: 'short' })}</span>
            </Link>
          )
        })}
      </div>
      <div className="status-key">
        <span>
          <i className="dot" />
          {rows?.length ? 'Дней с записями: ' + rows.length : 'За неделю пока нет записей'}
        </span>
      </div>
    </section>
  )
}
