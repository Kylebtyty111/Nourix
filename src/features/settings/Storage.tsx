import { SelectControl } from '../../components/controls'
import { useEffect, useState } from 'react'
import { ArrowLeft, Database, HardDrive, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Confirm, Field, Heading, Loading, SubmitForm, useNotice, useTask } from '../../components/ui'
import { db } from '../../database/db'
import { dateLabel } from '../../domain/dates'
import { schemas } from '../../domain/model'
import type { Settings } from '../../domain/model'
import { decimal } from '../../domain/nutrition'
import { byteText, estimateStorage, refreshApp, workerMessage } from '../../services/cache'
import { dataLabels, resetData } from '../../services/storage'
import CleanupDialog from './CleanupDialog'
import Transfer from './Transfer'

const groups = [
  { label: 'Файлы приложения', names: [], tone: 'calories' },
  { label: 'Подробная история', names: ['entries', 'days'], tone: 'protein' },
  { label: 'Архивные итоги', names: ['summaries'], tone: 'fat' },
  {
    label: 'Продукты, рецепты, шаблоны и покупки',
    names: [
      'categories',
      'products',
      'recipes',
      'templates',
      'shoppingCategories',
      'shoppingTemplates',
      'shoppingCurrent',
      'shoppingSettings',
    ],
    tone: 'carbs',
  },
  { label: 'Измерения и настройки', names: ['weights', 'waists', 'settings', 'goals'], tone: 'storage' },
]
export default function Storage() {
  const settings = useLiveQuery(() => db.settings.get('user'))
  const [estimate, setEstimate] = useState<Awaited<ReturnType<typeof estimateStorage>>>()
  const [revision, setRevision] = useState(0)
  const [cleanup, setCleanup] = useState(false)
  const [reset, setReset] = useState(0)
  const [online, setOnline] = useState(navigator.onLine)
  const { run, busy } = useTask()
  const notify = useNotice()
  const refresh = () => setRevision((value) => value + 1)
  useEffect(() => {
    let active = true
    void estimateStorage()
      .then((result) => {
        if (active) setEstimate(result)
      })
      .catch(() => {
        if (active) notify('Не удалось оценить размер хранилища.')
      })
    return () => {
      active = false
    }
  }, [revision, settings?.lastCleanupAt, notify])
  useEffect(() => {
    const network = () => setOnline(navigator.onLine)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [])
  if (!settings) return <Loading />
  const segments = groups.map((group) => ({
    ...group,
    bytes: group.names.length
      ? estimate?.rows
          .filter((row) => group.names.includes(row.name))
          .reduce((sum, row) => sum + row.bytes, 0)
      : estimate?.cacheBytes,
  }))
  const total = segments.reduce((sum, row) => sum + (row.bytes ?? 0), 0)
  return (
    <>
      <Link to="/settings" className="text-link mb-2">
        <ArrowLeft size={16} />
        Настройки
      </Link>
      <Heading
        title="Хранилище и данные"
        description="Локальный объём, сроки хранения и резервное копирование"
      />
      <div className="stack">
        <section className="card panel stack">
          <div className="section-title">
            <div className="actions">
              <span className="tile">
                <HardDrive size={20} />
              </span>
              <div>
                <h2>Использование памяти</h2>
                <small>Размеры приблизительные</small>
              </div>
            </div>
            <Button onClick={refresh}>
              <RefreshCw size={16} />
              Обновить информацию
            </Button>
          </div>
          {estimate && (
            <>
              <div className="stats-grid">
                <div className="stat">
                  <small>
                    {estimate.cacheBytes === undefined ? 'Размер доступных данных' : 'Итого Nourix'}
                  </small>
                  <strong>{byteText(total)}</strong>
                </div>
                <div className="stat">
                  <small>IndexedDB</small>
                  <strong>{byteText(estimate.indexedBytes)}</strong>
                </div>
                <div className="stat">
                  <small>Дней · записей</small>
                  <strong>
                    {estimate.days} · {estimate.rows.reduce((sum, row) => sum + row.count, 0)}
                  </strong>
                </div>
              </div>
              <div className="storage-meter" aria-label="Распределение объёма данных">
                {segments
                  .filter((row) => row.bytes)
                  .map((row) => (
                    <span
                      className={'tone-' + row.tone}
                      key={row.label}
                      style={{ width: ((row.bytes ?? 0) / Math.max(1, total)) * 100 + '%' }}
                    />
                  ))}
              </div>
              <div className="data-grid">
                {segments.map((row) => (
                  <div key={row.label}>
                    <span>
                      <i className={'dot tone-' + row.tone + ' mr-2'} />
                      {row.label}
                    </span>
                    <small>{byteText(row.bytes)}</small>
                  </div>
                ))}
              </div>
              <details>
                <summary className="text-link">По категориям и записям</summary>
                <div className="data-grid">
                  {estimate.rows.map((row) => (
                    <div key={row.name}>
                      <span>{dataLabels[row.name]}</span>
                      <small>
                        {row.count} шт. · {byteText(row.bytes)}
                      </small>
                    </div>
                  ))}
                </div>
              </details>
              <p className="muted text-sm">
                Старейшая запись питания: {estimate.oldest ? dateLabel(estimate.oldest) : '—'}. Последняя
                очистка:{' '}
                {estimate.lastCleanupAt ? new Date(estimate.lastCleanupAt).toLocaleString('ru-RU') : '—'}.
              </p>
              <p className="muted text-sm">
                Общий объём для адреса сайта: {byteText(estimate.estimate?.usage)}. Браузерная квота:{' '}
                {byteText(estimate.estimate?.quota)}. Эти показатели могут включать данные других приложений
                на том же адресе.
              </p>
              <div className="actions">
                <ShieldCheck size={18} />
                <span className="muted">
                  {estimate.persisted === undefined
                    ? 'Статус постоянного хранения недоступен'
                    : estimate.persisted
                      ? 'Браузер предоставил постоянное хранение'
                      : 'Постоянное хранение не предоставлено'}
                </span>
                {navigator.storage?.persist && !estimate.persisted && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => navigator.storage.persist(),
                        (value) => {
                          notify(
                            value
                              ? 'Постоянное хранение предоставлено'
                              : 'Браузер не предоставил постоянное хранение',
                          )
                          refresh()
                        },
                      )
                    }
                  >
                    Запросить
                  </Button>
                )}
              </div>
            </>
          )}
        </section>
        <Retention
          key={JSON.stringify([
            settings.cleanupMode,
            settings.retentionDays,
            settings.archiveRetentionDays,
            settings.backupReminderIntervalDays,
          ])}
          settings={settings}
        />
        <Transfer settings={settings} refresh={refresh} />
        <section className="card panel stack">
          <div className="actions">
            <span className="tile">
              <Database size={20} />
            </span>
            <div>
              <h2>Очистка данных и файлов</h2>
              <small>Файлы приложения и пользовательские записи управляются отдельно</small>
            </div>
          </div>
          <div className="actions">
            <Button onClick={() => setCleanup(true)}>
              <Trash2 size={17} />
              Очистить данные
            </Button>
            <Button
              disabled={busy || !navigator.serviceWorker?.controller}
              onClick={() =>
                void run(
                  () => workerMessage<number>('N_TIDY'),
                  (count) => {
                    notify(count ? 'Удалено устаревших кэшей: ' + count : 'Устаревших кэшей нет')
                    refresh()
                  },
                )
              }
            >
              Очистить устаревший кэш
            </Button>
            <Button
              disabled={!online || busy || !navigator.serviceWorker?.controller}
              onClick={() =>
                void run(refreshApp, (message) => {
                  notify(message)
                  refresh()
                })
              }
            >
              Перезагрузить файлы приложения
            </Button>
          </div>
          <p className="muted text-sm">Физическое освобождение места зависит от браузера и системы.</p>
          <div>
            <Button kind="danger" onClick={() => setReset(1)}>
              Удалить все пользовательские данные
            </Button>
          </div>
        </section>
      </div>
      {cleanup && <CleanupDialog close={() => setCleanup(false)} refresh={refresh} />}
      {reset > 0 && (
        <Confirm
          title={reset === 1 ? 'Удалить все данные Nourix?' : 'Подтвердите сброс'}
          description={
            reset === 1
              ? 'Будут удалены дневник, каталог, архив, измерения, покупки и настройки. Перед сбросом можно создать JSON-бэкап.'
              : 'Восстановить данные после сброса можно только из резервной копии.'
          }
          action={reset === 1 ? 'Продолжить' : 'Удалить все данные'}
          onClose={() => setReset(0)}
          onConfirm={async () => {
            if (reset === 1) {
              setReset(2)
              return false
            }
            await resetData()
            notify('Пользовательские данные удалены')
            refresh()
          }}
        />
      )}
    </>
  )
}

const detailed = [7, 14, 30, 60, 90, 180, 365]
const archival = [30, 90, 180, 365]
function RetentionOption({
  options,
  value,
  name,
  label,
  fallback,
}: {
  options: number[]
  value: number | null
  name: string
  label: string
  fallback: number
}) {
  const [mode, setMode] = useState(
    value === null ? 'forever' : options.includes(value) ? String(value) : 'custom',
  )
  return (
    <div className="stack-tight">
      <Field label={label}>
        <SelectControl name={name} value={mode} onChange={(event) => setMode(event.target.value)}>
          {options.map((value) => (
            <option key={value} value={value}>
              {value} дней
            </option>
          ))}
          <option value="forever">Бессрочно</option>
          <option value="custom">Свой срок</option>
        </SelectControl>
      </Field>
      {mode === 'custom' && (
        <Field label="Количество дней">
          <input name={name + '-custom'} inputMode="numeric" defaultValue={value ?? fallback} required />
        </Field>
      )}
    </div>
  )
}
function Retention({ settings }: { settings: Settings }) {
  const notify = useNotice()
  const [pending, setPending] = useState<Partial<Settings>>()
  async function save(values: Partial<Settings>) {
    await db.settings.update('user', values)
    notify('Настройки хранения сохранены')
  }
  return (
    <section className="card panel stack">
      <div className="section-title">
        <div>
          <h2>Сроки хранения</h2>
          <small>Подробная история и архив обрабатываются по отдельным правилам</small>
        </div>
      </div>
      <SubmitForm
        save={async (data) => {
          function retention(name: string) {
            const value = data.get(name)
            if (value === 'forever') return null
            const parsed = decimal(value === 'custom' ? data.get(name + '-custom') : value)
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > 730000)
              throw new Error('Укажите целое количество дней от 1 до 730 000.')
            return parsed
          }
          const row = schemas.settings.parse({
            ...settings,
            cleanupMode: data.get('mode'),
            retentionDays: retention('detail'),
            archiveRetentionDays: retention('archive'),
            backupReminderIntervalDays: Number(data.get('reminder')),
          })
          const { cleanupMode, retentionDays, archiveRetentionDays, backupReminderIntervalDays } = row
          const values = { cleanupMode, retentionDays, archiveRetentionDays, backupReminderIntervalDays }
          const deletingDetails =
            cleanupMode === 'delete' &&
            retentionDays !== null &&
            (settings.cleanupMode !== cleanupMode || settings.retentionDays !== retentionDays)
          const deletingArchive =
            archiveRetentionDays !== null && settings.archiveRetentionDays !== archiveRetentionDays
          if (deletingDetails || deletingArchive) setPending(values)
          else await save(values)
        }}
      >
        {(busy) => (
          <>
            <div className="form-grid">
              <Field label="Действие с подробной историей">
                <SelectControl name="mode" defaultValue={settings.cleanupMode}>
                  <option value="off">Очистка отключена</option>
                  <option value="archive">Архивировать итоги</option>
                  <option value="delete">Удалять подробные записи</option>
                </SelectControl>
              </Field>
              <RetentionOption
                name="detail"
                label="Подробная история"
                value={settings.retentionDays}
                fallback={30}
                options={detailed}
              />
              <RetentionOption
                name="archive"
                label="Архивные дневные итоги"
                value={settings.archiveRetentionDays}
                fallback={180}
                options={archival}
              />
              <Field label="Напоминание о бэкапе">
                <SelectControl name="reminder" defaultValue={settings.backupReminderIntervalDays}>
                  <option value="0">Отключено</option>
                  <option value="7">Раз в неделю</option>
                  <option value="30">Раз в месяц</option>
                  <option value="90">Раз в три месяца</option>
                </SelectControl>
              </Field>
            </div>
            <div className="actions">
              <Button kind="primary" type="submit" disabled={busy}>
                Сохранить сроки
              </Button>
            </div>
          </>
        )}
      </SubmitForm>
      {pending && (
        <Confirm
          title="Разрешить автоматическое удаление?"
          description="Данные старше установленных сроков могут быть удалены сразу. Перед включением сохраните резервную копию или экспорт статистики."
          action="Разрешить удаление"
          onClose={() => setPending(undefined)}
          onConfirm={() => save(pending)}
        />
      )}
    </section>
  )
}
