import { SelectControl, DateControl } from '../../components/controls'
import { useState } from 'react'
import { Activity, ChartNoAxesCombined, Pencil, Plus, Ruler, Scale, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  analysisPeriods,
  Button,
  Confirm,
  DecimalInput,
  Empty,
  Field,
  Heading,
  IconButton,
  Loading,
  Modal,
  PeriodFields,
  SubmitForm,
  Tabs,
  useNotice,
  usePeriod,
} from '../../components/ui'
import { db } from '../../database/db'
import { addDays, between, dateLabel, day, localDate } from '../../domain/dates'
import { nutrientKeys, nutrientNames, now, schemas, stamp } from '../../domain/model'
import type { Measurement, Nutrition } from '../../domain/model'
import { averages, dayAverage, decimal, format, remaining, rollingMeasurements } from '../../domain/nutrition'
import { getTimeline } from '../../services/diary'

const tabs = [
  ['food', 'Питание'],
  ['weight', 'Вес'],
  ['waist', 'Замеры'],
] as const
type Tab = (typeof tabs)[number][0]
const colors: Record<keyof Nutrition, string> = {
  calories: 'var(--accent)',
  protein: 'var(--protein)',
  fat: 'var(--fat)',
  carbs: 'var(--carbs)',
}
const chartTooltip = {
  background: 'var(--card)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  color: 'var(--text)',
}
const shortDate = (value: string) => dateLabel(value, { day: 'numeric', month: 'short' })
const shortTick = (value: number) =>
  new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(value)

export default function Analysis() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: Tab = requested === 'weight' || requested === 'waist' ? requested : 'food'
  const period = usePeriod('30')
  return (
    <>
      <Heading title="Анализ" description="Динамика питания, веса и обхвата талии" />
      <div className="stack">
        <div className="section-title">
          <Tabs
            options={tabs}
            value={tab}
            onChange={(value) => setParams({ tab: value }, { replace: true })}
            label="Виды анализа"
          />
          <PeriodFields value={period} options={analysisPeriods} />
        </div>
        {!period.valid ? (
          <Empty title="Укажите корректный диапазон дат" />
        ) : tab === 'food' ? (
          <FoodAnalytics range={period.range} />
        ) : (
          <Measures key={tab} type={tab} range={period.range} />
        )}
      </div>
    </>
  )
}

function FoodAnalytics({ range }: { range: [string, string] }) {
  const [complete, setComplete] = useState(false)
  const [key, setKey] = useState<keyof Nutrition>('calories')
  const data = useLiveQuery(() => getTimeline(range), range)
  if (!data) return <Loading />
  const filtered = complete ? data.filter((row) => row.isCompleted) : data
  const avg = dayAverage(filtered)
  const dev = averages(filtered.map((row) => remaining(row.totals, row.targets)))
  const points = filtered.map((row) => ({
    date: row.date,
    time: localDate(row.date).getTime(),
    actual: row.totals[key],
    target: row.targets[key],
  }))
  const distribution = (['protein', 'fat', 'carbs'] as const).map((id) => ({
    id,
    name: nutrientNames[id],
    value: avg[id] * (id === 'fat' ? 9 : 4),
  }))
  const unit = key === 'calories' ? 'ккал' : 'г'
  return (
    <>
      <div className="section-title">
        <h2>Итоги питания</h2>
        <label className="check-label">
          <input type="checkbox" checked={complete} onChange={(event) => setComplete(event.target.checked)} />
          Только заполненные дни
        </label>
      </div>
      {!filtered.length ? (
        <section className="card">
          <Empty title="За этот период нет записей" icon={<ChartNoAxesCombined size={23} />}>
            Добавьте продукты в дневник или выберите другой период.
          </Empty>
        </section>
      ) : (
        <>
          <div className="stats-grid">
            {nutrientKeys.map((id) => (
              <Stat
                key={id}
                tone={id}
                label={'В среднем · ' + nutrientNames[id].toLowerCase()}
                value={format(avg[id], id === 'calories' ? 0 : 1) + (id === 'calories' ? ' ккал' : ' г')}
                detail={
                  'Отклонение: ' + (dev[id] > 0 ? '+' : '') + format(dev[id], id === 'calories' ? 0 : 1)
                }
              />
            ))}
            <Stat
              label="Дней с записями"
              value={String(filtered.length)}
              detail={'Полностью заполнено: ' + filtered.filter((row) => row.isCompleted).length}
            />
          </div>
          <section className="card chart">
            <div className="section-title">
              <div>
                <h2>Питание по дням</h2>
                <small>Фактические показатели и цели на дату записи</small>
              </div>
              <SelectControl
                aria-label="Показатель графика"
                value={key}
                onChange={(event) => setKey(event.target.value as keyof Nutrition)}
              >
                {nutrientKeys.map((id) => (
                  <option value={id} key={id}>
                    {nutrientNames[id]}
                  </option>
                ))}
              </SelectControl>
            </div>
            <div className="chart-space">
              <ResponsiveContainer height={245} width="100%" minWidth={0}>
                <ComposedChart data={points} margin={{ top: 10, right: 13, bottom: 5, left: 0 }}>
                  <CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis
                    type="number"
                    dataKey="time"
                    domain={domain(points)}
                    tickFormatter={shortTick}
                    stroke="var(--muted)"
                    minTickGap={22}
                  />
                  <YAxis width={41} stroke="var(--muted)" />
                  <Tooltip
                    trigger="click"
                    contentStyle={chartTooltip}
                    labelFormatter={(value) => shortTick(Number(value))}
                    formatter={(value) => format(Number(value)) + ' ' + unit}
                    cursor={{ fill: 'var(--layer)' }}
                  />
                  <Legend wrapperStyle={{ color: 'var(--text)' }} />
                  <Bar
                    name="Употреблено"
                    dataKey="actual"
                    fill={colors[key]}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={38}
                    isAnimationActive={false}
                  />
                  <Line
                    name="Дневная цель"
                    dataKey="target"
                    stroke="var(--muted)"
                    strokeDasharray="6 4"
                    dot={points.length === 1}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>
          {distribution.some((value) => value.value > 0) && (
            <section className="card chart">
              <div className="section-title">
                <div>
                  <h2>Распределение макронутриентов</h2>
                  <small>Доли рассчитаны по энергии из БЖУ</small>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={230} minWidth={0}>
                <PieChart>
                  <Pie
                    data={distribution}
                    innerRadius="48%"
                    outerRadius="74%"
                    nameKey="name"
                    dataKey="value"
                    paddingAngle={2}
                    isAnimationActive={false}
                    stroke="var(--card)"
                  >
                    {distribution.map((row) => (
                      <Cell fill={colors[row.id]} key={row.id} />
                    ))}
                  </Pie>
                  <Tooltip
                    trigger="click"
                    contentStyle={chartTooltip}
                    formatter={(value) => format(Number(value), 0) + ' ккал'}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </section>
          )}
        </>
      )}
    </>
  )
}
function domain(points: { time: number }[]): [number, number] {
  const first = points[0]?.time ?? Date.now()
  const last = points.at(-1)?.time ?? first
  const padding = (last - first) * 0.05 || 43200000
  return [Math.floor(first - padding), Math.ceil(last + padding)]
}
function Stat({
  tone = '',
  label,
  value,
  detail,
}: {
  tone?: string
  label: string
  value: string
  detail?: string
}) {
  return (
    <div className={'card stat tone-' + tone}>
      <small>{label}</small>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  )
}

function Measures({ type, range }: { type: 'weight' | 'waist'; range: [string, string] }) {
  const table = db[type === 'weight' ? 'weights' : 'waists']
  const weight = type === 'weight'
  const unit = weight ? 'кг' : 'см'
  const data = useLiveQuery(() => table.orderBy('date').toArray(), [table])
  const [editing, setEditing] = useState<{ row?: Measurement }>()
  const [removing, setRemoving] = useState<Measurement>()
  const notify = useNotice()
  if (!data) return <Loading />
  const selected = data.filter((row) => between(row.date, range))
  const initial = data[0]
  const last = data.at(-1)
  const difference = selected.length > 1 ? selected.at(-1)!.value - selected[0].value : undefined
  const ending = day()
  const observations = data.filter((row) => between(row.date, [addDays(ending, -6), ending]))
  const seven = observations.length
    ? observations.reduce((sum, row) => sum + row.value, 0) / observations.length
    : undefined
  const points = rollingMeasurements(data)
    .filter((row) => between(row.date, range))
    .map((row) => ({ ...row, time: localDate(row.date).getTime() }))
  const show = (value?: number) => (value == null ? '—' : format(value) + ' ' + unit)
  const Icon = weight ? Scale : Ruler
  return (
    <>
      <div className="section-title">
        <div className="actions">
          <span className="tile">
            <Icon size={20} />
          </span>
          <h2>{weight ? 'Вес тела' : 'Обхват талии'}</h2>
        </div>
        <Button kind="primary" onClick={() => setEditing({})}>
          <Plus size={17} />
          Добавить {weight ? 'взвешивание' : 'замер'}
        </Button>
      </div>
      <div className="stats-grid">
        <Stat
          label={weight ? 'Текущий вес' : 'Последний замер'}
          value={show(last?.value)}
          detail={last && shortDate(last.date)}
        />
        <Stat
          label={weight ? 'Начальный вес по записям' : 'Начальный замер'}
          value={show(initial?.value)}
          detail={initial && shortDate(initial.date)}
        />
        <Stat
          label="Изменение за период"
          value={difference === undefined ? '—' : (difference > 0 ? '+' : '') + show(difference)}
        />
        {weight && (
          <>
            <Stat
              label="Минимум · максимум"
              value={
                selected.length
                  ? show(Math.min(...selected.map((row) => row.value))) +
                    ' · ' +
                    show(Math.max(...selected.map((row) => row.value)))
                  : '—'
              }
            />
            <Stat
              label="Средний вес за 7 дней"
              value={show(seven)}
              detail={'Измерений: ' + observations.length}
            />
          </>
        )}
      </div>
      {selected.length ? (
        <>
          <section className="card chart">
            <div className="section-title">
              <div>
                <h2>Динамика измерений</h2>
                <small>
                  {weight ? 'Отдельные измерения и среднее за 7 календарных дней' : 'Замеры по датам'}
                </small>
              </div>
            </div>
            <ResponsiveContainer width="100%" height={245} minWidth={0}>
              <LineChart data={points} margin={{ top: 10, right: 14, bottom: 5, left: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={domain(points)}
                  tickFormatter={shortTick}
                  minTickGap={20}
                  stroke="var(--muted)"
                />
                <YAxis width={41} stroke="var(--muted)" domain={['auto', 'auto']} />
                <Tooltip
                  trigger="click"
                  contentStyle={chartTooltip}
                  labelFormatter={(value) => shortTick(Number(value))}
                  formatter={(value, name, row) => [
                    show(Number(value)) +
                      (name === 'Среднее за 7 дней' ? ' · ' + row.payload.count + ' изм.' : ''),
                    name,
                  ]}
                />
                <Legend />
                <Line
                  name={weight ? 'Вес' : 'Обхват'}
                  type="monotone"
                  dataKey="value"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={points.length <= 60}
                  isAnimationActive={false}
                />
                {weight && (
                  <Line
                    name="Среднее за 7 дней"
                    dataKey="average"
                    stroke="var(--protein)"
                    strokeDasharray="6 4"
                    dot={points.length === 1}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </section>
          <section className="card panel">
            <h2>История измерений</h2>
            {[...selected].reverse().map((row) => (
              <div key={row.id} className="row">
                <span className="row-body">
                  <strong>{show(row.value)}</strong>
                  <small>
                    {dateLabel(row.date)}
                    {row.notes && ' · ' + row.notes}
                  </small>
                </span>
                <IconButton label={'Изменить ' + dateLabel(row.date)} onClick={() => setEditing({ row })}>
                  <Pencil size={16} />
                </IconButton>
                <IconButton label={'Удалить ' + dateLabel(row.date)} onClick={() => setRemoving(row)}>
                  <Trash2 size={16} />
                </IconButton>
              </div>
            ))}
          </section>
        </>
      ) : (
        <section className="card">
          <Empty title="Нет измерений за выбранный период" icon={<Activity size={20} />}>
            Можно добавить первое измерение или изменить период.
          </Empty>
        </section>
      )}
      {editing && (
        <Modal
          title={editing.row ? 'Редактировать измерение' : 'Новое измерение'}
          onClose={() => setEditing(undefined)}
        >
          <SubmitForm
            save={async (fields) => {
              const base = editing.row ? { ...editing.row, updatedAt: now() } : stamp()
              await table.put(
                schemas.weights.parse({
                  ...base,
                  date: fields.get('date'),
                  value: decimal(fields.get('value')),
                  notes: String(fields.get('notes') ?? '').trim() || undefined,
                }),
              )
            }}
            saved={() => {
              notify('Измерение сохранено')
              setEditing(undefined)
            }}
          >
            {(busy) => (
              <>
                <div className="form-grid">
                  <Field label="Дата">
                    <DateControl name="date" required defaultValue={editing.row?.date ?? day()} />
                  </Field>
                  <Field label={weight ? 'Вес, кг' : 'Обхват, см'}>
                    <DecimalInput name="value" initial={editing.row?.value} />
                  </Field>
                </div>
                <Field label="Заметка">
                  <textarea name="notes" maxLength={3000} defaultValue={editing.row?.notes} />
                </Field>
                <Button type="submit" kind="primary" disabled={busy}>
                  Сохранить
                </Button>
              </>
            )}
          </SubmitForm>
        </Modal>
      )}
      {removing && (
        <Confirm
          title="Удалить измерение?"
          description={dateLabel(removing.date) + ' · ' + show(removing.value)}
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            await table.delete(removing.id)
            notify('Измерение удалено', () => table.add(removing))
          }}
        />
      )}
    </>
  )
}
