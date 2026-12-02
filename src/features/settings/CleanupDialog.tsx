import { SelectControl, DateControl } from '../../components/controls'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Field, FileDelivery, Loading, Modal, useNotice, useTask } from '../../components/ui'
import { db } from '../../database/db'
import { addDays, dateLabel, day, periodRange } from '../../domain/dates'
import { dateSchema, now } from '../../domain/model'
import { createBackup } from '../../services/backup'
import { byteText, workerMessage } from '../../services/cache'
import { statisticsFile } from '../../services/statistics'
import { applyCleanup, cleanupCategories, cleanupPlan, dataLabels, readData } from '../../services/storage'
import type { Cleanup } from '../../services/storage'

const cuts = [
  ['recent7', 'Последние 7 дней'],
  ['recent30', 'Последние 30 дней'],
  ['recent90', 'Последние 90 дней'],
  ['7', 'Старше 7 дней'],
  ['30', 'Старше 30 дней'],
  ['90', 'Старше 90 дней'],
  ['180', 'Старше 180 дней'],
  ['older', 'Старше выбранной даты'],
  ['custom', 'Диапазон дат'],
  ['all', 'За всё время'],
] as const
const history = new Set(['entries', 'summaries', 'weights', 'waists', 'goals'])
const catalogue = ['products', 'recipes', 'templates'] as const
const labels = { ...dataLabels, shopping: 'Список покупок', cache: 'Устаревший кэш' }
export default function CleanupDialog({ close, refresh }: { close: () => void; refresh: () => void }) {
  const data = useLiveQuery(readData)
  const [selected, setSelected] = useState<Cleanup['categories']>(['entries'])
  const [period, setPeriod] = useState('30')
  const [first, setFirst] = useState(() => addDays(day(), -30))
  const [end, setEnd] = useState(day)
  const [mode, setMode] = useState<Cleanup['mode']>('archive')
  const [choices, setChoices] = useState<Cleanup['catalogue']>({})
  const [file, setFile] = useState<{ file: File; kind: 'json' | 'csv' | 'xlsx' }>()
  const [approval, setApproval] = useState(false)
  const [path, setPath] = useState<'export' | 'without'>()
  const [estimate, setEstimate] = useState<{ entries: number; bytes: number }>()
  const [confirming, setConfirming] = useState(false)
  const [expected, setExpected] = useState<ReturnType<typeof cleanupPlan>>()
  const { run, busy } = useTask()
  const notify = useNotice()
  const dated = selected.some((name) => history.has(name))
  const today = day()
  const range: [string, string] =
    !dated || period === 'all'
      ? periodRange('all')
      : period === 'custom'
        ? [first, end]
        : period === 'older'
          ? ['0001-01-01', dateSchema.safeParse(first).success ? addDays(first, -1) : '']
          : period.startsWith('recent')
            ? periodRange(period.slice(6))
            : ['0001-01-01', addDays(today, -Number(period) - 1)]
  const valid =
    dateSchema.safeParse(range[0]).success && dateSchema.safeParse(range[1]).success && range[0] <= range[1]
  const options: Cleanup = { categories: selected, range, mode, catalogue: choices }
  const plan = data && valid ? cleanupPlan(data, options) : undefined
  const mayLose = selected.some((name) => name !== 'cache' && (name !== 'entries' || mode === 'delete'))
  const hasCache = selected.includes('cache')
  const label =
    mode === 'archive' && selected.includes('entries')
      ? selected.length === 1
        ? 'Архивировать'
        : 'Применить очистку'
      : 'Удалить'
  const resetApproval = () => {
    setApproval(false)
    setFile(undefined)
    setConfirming(false)
    setExpected(undefined)
  }
  const editCategory = (
    key: (typeof catalogue)[number],
    policy: 'all' | 'unused' | 'selected',
    ids: string[],
  ) => {
    setChoices({ ...choices, [key]: { mode: policy, ids } })
    resetApproval()
  }
  return (
    <Modal
      intent={confirming ? (mayLose ? 'danger' : 'confirm') : undefined}
      title="Выборочная очистка"
      onClose={() => {
        if (!busy) close()
      }}
    >
      {!data ? (
        <Loading />
      ) : (
        <>
          {!confirming && (
            <>
              <div className="data-grid">
                {cleanupCategories.map((name) => (
                  <label key={name} className="check-label">
                    <input
                      type="checkbox"
                      checked={selected.includes(name)}
                      onChange={(event) => {
                        setSelected(
                          event.target.checked
                            ? [...selected, name]
                            : selected.filter((value) => value !== name),
                        )
                        if (name === 'cache' && event.target.checked && navigator.serviceWorker?.controller)
                          void workerMessage<{ entries: number; bytes: number }>('N_STALE')
                            .then(setEstimate)
                            .catch(() => setEstimate(undefined))
                        resetApproval()
                      }}
                    />
                    {labels[name]}
                  </label>
                ))}
              </div>
              {dated && (
                <div className="form-grid">
                  <Field label="Период исторических данных">
                    <SelectControl
                      value={period}
                      onChange={(event) => {
                        setPeriod(event.target.value)
                        resetApproval()
                      }}
                    >
                      {cuts.map(([id, title]) => (
                        <option value={id} key={id}>
                          {title}
                        </option>
                      ))}
                    </SelectControl>
                  </Field>
                  {(period === 'custom' || period === 'older') && (
                    <Field label={period === 'older' ? 'Граничная дата' : 'Начало'}>
                      <DateControl
                        value={first}
                        onChange={(event) => {
                          setFirst(event.target.value)
                          resetApproval()
                        }}
                      />
                    </Field>
                  )}
                  {period === 'custom' && (
                    <Field label="Конец">
                      <DateControl
                        value={end}
                        onChange={(event) => {
                          setEnd(event.target.value)
                          resetApproval()
                        }}
                      />
                    </Field>
                  )}
                </div>
              )}
              {selected.includes('entries') && (
                <Field label="Подробная история">
                  <SelectControl
                    value={mode}
                    onChange={(event) => {
                      setMode(event.target.value as Cleanup['mode'])
                      resetApproval()
                    }}
                  >
                    <option value="archive">Архивировать дневные итоги</option>
                    <option value="delete">Удалить подробные записи</option>
                  </SelectControl>
                </Field>
              )}
              {mode === 'archive' && selected.includes('entries') && selected.includes('summaries') && (
                <p className="notice warning">
                  Старые архивные итоги выбранных дат будут удалены. Из подробных записей сформируются новые
                  итоги.
                </p>
              )}
              {catalogue
                .filter((key) => selected.includes(key))
                .map((key) => {
                  const choice = choices[key] ?? { mode: 'all', ids: [] }
                  return (
                    <div key={key} className="stack-tight">
                      <Field label={dataLabels[key]}>
                        <SelectControl
                          value={choice.mode}
                          onChange={(event) =>
                            editCategory(key, event.target.value as typeof choice.mode, [])
                          }
                        >
                          <option value="all">Все элементы</option>
                          <option value="unused">Неиспользуемые</option>
                          <option value="selected">Выбрать элементы</option>
                        </SelectControl>
                      </Field>
                      {choice.mode === 'selected' && (
                        <div className="list-box">
                          {data[key].map((row) => (
                            <label className="check-label" key={row.id}>
                              <input
                                type="checkbox"
                                checked={choice.ids.includes(row.id)}
                                onChange={(event) =>
                                  editCategory(
                                    key,
                                    'selected',
                                    event.target.checked
                                      ? [...choice.ids, row.id]
                                      : choice.ids.filter((id) => id !== row.id),
                                  )
                                }
                              />
                              {row.name}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
            </>
          )}
          {plan ? (
            <div className="notice stack-tight">
              <div>
                <strong>
                  Дней: {plan.dates} · Записей: {plan.count} · Примерно {byteText(plan.bytes)}
                </strong>
              </div>
              {dated && (
                <small>
                  {range[0] === '0001-01-01' ? 'С начала истории' : dateLabel(range[0])} —{' '}
                  {range[1] === '9999-12-31' ? 'по всем датам' : dateLabel(range[1])}
                </small>
              )}
              <div className="data-grid">
                {plan.rows.map((row) => (
                  <div key={row.name}>
                    <span>{dataLabels[row.name]}</span>
                    <small>
                      {row.ids.length} · {byteText(row.bytes)}
                    </small>
                  </div>
                ))}
                {hasCache && (
                  <div>
                    <span>Устаревший кэш</span>
                    <small>
                      {estimate ? estimate.entries + ' · ' + byteText(estimate.bytes) : 'Оценка недоступна'}
                    </small>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="notice warning">Проверьте выбранные даты.</p>
          )}
          {!!plan?.dependencies.length && (
            <p className="notice warning">
              Используют выбранные позиции: {plan.dependencies.join(', ')}. В каталоге можно архивировать эти
              позиции. При удалении зависимые записи продолжат работать со снимками КБЖУ.
            </p>
          )}
          {!confirming && mayLose && (
            <div className="stack-tight">
              <Field label="Резервная копия перед удалением">
                <SelectControl
                  value={path ?? ''}
                  onChange={(event) => {
                    setPath(event.target.value as typeof path)
                    resetApproval()
                  }}
                >
                  <option value="" disabled>
                    Выберите действие
                  </option>
                  <option value="export">Экспортировать данные</option>
                  <option value="without">Продолжить без новой копии</option>
                </SelectControl>
              </Field>
              {path === 'export' && (
                <>
                  <div className="actions">
                    {(['xlsx', 'csv', 'json'] as const).map((kind) => (
                      <Button
                        disabled={busy || !valid}
                        key={kind}
                        onClick={() => {
                          setApproval(false)
                          setFile(undefined)
                          void run(
                            () => (kind === 'json' ? createBackup() : statisticsFile(kind, range)),
                            (value) => setFile({ kind, file: value }),
                          )
                        }}
                      >
                        {kind === 'json' ? 'Полный JSON-бэкап' : 'Итоги в ' + kind.toUpperCase()}
                      </Button>
                    ))}
                  </div>
                  {file && (
                    <>
                      <FileDelivery file={file.file} />
                      <label className="check-label">
                        <input
                          type="checkbox"
                          checked={approval}
                          onChange={(event) => setApproval(event.target.checked)}
                        />
                        Я сохранил файл
                      </label>
                    </>
                  )}
                </>
              )}
              {path === 'without' && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={approval}
                    onChange={(event) => setApproval(event.target.checked)}
                  />
                  Подтверждаю удаление без новой копии
                </label>
              )}
            </div>
          )}
          {confirming && (
            <p className="notice warning">
              Подтвердите выбранные действия. Удалённые записи можно вернуть из резервной копии.
            </p>
          )}
          <div className="actions dialog-actions">
            <Button disabled={busy} onClick={() => (confirming ? setConfirming(false) : close())}>
              {confirming ? 'Назад' : 'Отмена'}
            </Button>
            <Button
              kind={mayLose ? 'danger' : 'primary'}
              disabled={
                busy || !plan || (!plan.count && (!hasCache || !estimate?.entries)) || (mayLose && !approval)
              }
              onClick={() => {
                if (!plan) return
                if (!confirming) {
                  setExpected(plan)
                  setConfirming(true)
                  return
                }
                void run(
                  async () => {
                    if (hasCache && estimate?.entries) await workerMessage('N_TIDY')
                    if (expected?.count) await applyCleanup(options, expected)
                    if (approval && file)
                      await db.settings.update(
                        'user',
                        file.kind === 'json'
                          ? { lastFullBackupAt: now() }
                          : { lastStatisticsExportAt: now() },
                      )
                  },
                  () => {
                    notify('Очистка завершена')
                    refresh()
                    close()
                  },
                )
              }}
            >
              {confirming ? 'Подтвердить' : label}
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
