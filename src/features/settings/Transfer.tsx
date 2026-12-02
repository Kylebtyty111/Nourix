import { SelectControl } from '../../components/controls'
import { useState } from 'react'
import { Download, FileSpreadsheet, HardDriveDownload, Upload } from 'lucide-react'
import {
  Button,
  Confirm,
  Field,
  FileDelivery,
  PeriodFields,
  exportPeriods,
  useNotice,
  usePeriod,
  useTask,
} from '../../components/ui'
import { db } from '../../database/db'
import { dateLabel } from '../../domain/dates'
import { now } from '../../domain/model'
import type { Settings, Summary } from '../../domain/model'
import { createBackup, parseBackup, restoreBackup } from '../../services/backup'
import type { Backup } from '../../services/backup'
import { dataLabels } from '../../services/storage'
import {
  importStatistics,
  measurementsFile,
  parseStatistics,
  statisticsConflicts,
  statisticsFile,
} from '../../services/statistics'
import type { ExportOptions } from '../../services/statistics'

type DataFile = { file: File; kind: 'json' | 'statistics' | 'measurement' }
type Import =
  | { type: 'json'; backup: Backup }
  | { type: 'stats'; rows: Summary[]; conflicts: { total: number; detailed: number } }
export default function Transfer({ settings, refresh }: { settings: Settings; refresh: () => void }) {
  const { run, busy } = useTask()
  const notify = useNotice()
  const [dataFile, setDataFile] = useState<DataFile>()
  const [importing, setImporting] = useState<Import>()
  const [apply, setApply] = useState(false)
  const [options, setOptions] = useState<ExportOptions>({})
  const period = usePeriod('30')
  function prepareFile(kind: DataFile['kind'], action: () => Promise<File>) {
    void run(action, (file) => setDataFile({ file, kind }))
  }
  const outputOptions = [
    ['extra', 'Цели, отклонение и статус дня'],
    ['weight', 'Лист «Вес»'],
    ['waist', 'Лист «Обхват талии»'],
    ['totals', 'Лист «Сводная статистика»'],
  ] as const
  return (
    <>
      <section className="card panel stack">
        <div className="actions">
          <span className="tile">
            <HardDriveDownload size={20} />
          </span>
          <div>
            <h2>Резервная копия</h2>
            <small>Полное восстановление данных Nourix</small>
          </div>
        </div>
        <div className="actions">
          <Button kind="primary" disabled={busy} onClick={() => prepareFile('json', createBackup)}>
            <Download size={17} />
            Создать JSON-бэкап
          </Button>
          <label className="button button-secondary file-control">
            <Upload size={17} />
            Восстановить из JSON
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Восстановить из JSON"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (!file) return
                void run(
                  async () => parseBackup(await file.text()),
                  (backup) => {
                    setApply(false)
                    setImporting({ type: 'json', backup })
                  },
                )
              }}
            />
          </label>
        </div>
        <p className="muted text-sm">
          Последняя сохранённая копия:{' '}
          {settings.lastFullBackupAt ? new Date(settings.lastFullBackupAt).toLocaleString('ru-RU') : '—'}. iOS
          может удалить локальные данные, поэтому храните копию в «Файлах» или вне браузера.
        </p>
        {dataFile?.kind === 'json' && delivery(dataFile)}
      </section>
      <section className="card panel stack">
        <div className="actions">
          <span className="tile">
            <FileSpreadsheet size={20} />
          </span>
          <div>
            <h2>Экспорт и импорт статистики</h2>
            <small>Дневные итоги питания, вес и обхват талии</small>
          </div>
        </div>
        <PeriodFields value={period} options={exportPeriods} />
        <div className="actions">
          {outputOptions.map(([key, name]) => (
            <label key={key} className="check-label">
              <input
                type="checkbox"
                checked={!!options[key]}
                onChange={(event) => setOptions({ ...options, [key]: event.target.checked })}
              />
              {name}
            </label>
          ))}
        </div>
        <div className="actions">
          <Button
            kind="primary"
            disabled={busy || !period.valid}
            onClick={() => prepareFile('statistics', () => statisticsFile('xlsx', period.range, options))}
          >
            Экспорт XLSX
          </Button>
          <Button
            disabled={busy || !period.valid}
            onClick={() =>
              prepareFile('statistics', () => statisticsFile('csv', period.range, { extra: options.extra }))
            }
          >
            Экспорт CSV
          </Button>
          <label className="button button-secondary file-control">
            <Upload size={17} />
            Импорт XLSX или CSV
            <input
              type="file"
              accept=".xlsx,.csv,text/csv"
              aria-label="Импорт XLSX или CSV"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (!file) return
                void run(
                  async () => {
                    const rows = await parseStatistics(file)
                    return { rows, conflicts: await statisticsConflicts(rows) }
                  },
                  (value) => {
                    setApply(false)
                    setImporting({ type: 'stats', ...value })
                  },
                )
              }}
            />
          </label>
        </div>
        <div className="actions">
          <Button
            disabled={busy}
            onClick={() => prepareFile('measurement', () => measurementsFile('weights'))}
          >
            Вес в CSV
          </Button>
          <Button
            disabled={busy}
            onClick={() => prepareFile('measurement', () => measurementsFile('waists'))}
          >
            Обхват талии в CSV
          </Button>
        </div>
        <p className="muted text-sm">
          Последний сохранённый экспорт:{' '}
          {settings.lastStatisticsExportAt
            ? new Date(settings.lastStatisticsExportAt).toLocaleString('ru-RU')
            : '—'}
          .
        </p>
        {dataFile && dataFile.kind !== 'json' && delivery(dataFile)}
      </section>
      {importing?.type === 'json' && (
        <Confirm
          title="Восстановить резервную копию?"
          description={
            'Локальные данные будут заменены содержимым копии от ' +
            new Date(importing.backup.createdAt).toLocaleString('ru-RU') +
            '.'
          }
          action="Заменить данные"
          onClose={() => setImporting(undefined)}
          onConfirm={async () => {
            await restoreBackup(importing.backup)
            notify('Резервная копия восстановлена')
            refresh()
          }}
        >
          <div className="data-grid">
            {Object.entries(importing.backup.data)
              .filter(([, rows]) => rows.length)
              .map(([name, rows]) => (
                <div key={name}>
                  <span>{dataLabels[name as keyof typeof dataLabels]}</span>
                  <strong>{rows.length}</strong>
                </div>
              ))}
          </div>
        </Confirm>
      )}
      {importing?.type === 'stats' && (
        <Confirm
          title="Импорт дневных итогов"
          description={
            'Дней в файле: ' +
            importing.rows.length +
            '. Конфликтов: ' +
            importing.conflicts.total +
            '. Дней с подробными записями: ' +
            importing.conflicts.detailed +
            '.'
          }
          action="Импортировать"
          danger={apply && !!importing.conflicts.detailed}
          onClose={() => setImporting(undefined)}
          onConfirm={async () => {
            notify(
              'Импортировано дней: ' + (await importStatistics(importing.rows, apply, importing.conflicts)),
            )
            refresh()
          }}
        >
          <div className="list-box">
            {importing.rows.slice(0, 8).map((row) => (
              <div className="row" key={row.date}>
                <span className="row-body">{dateLabel(row.date)}</span>
                <small>
                  {row.totals.calories} ккал · Б {row.totals.protein} · Ж {row.totals.fat} · У{' '}
                  {row.totals.carbs}
                </small>
              </div>
            ))}
          </div>
          {importing.conflicts.total > 0 && (
            <Field label="При совпадении даты">
              <SelectControl
                value={apply ? 'replace' : 'skip'}
                onChange={(event) => setApply(event.target.value === 'replace')}
              >
                <option value="skip">Пропустить совпадения</option>
                <option value="replace">Заменить совпадающие дни</option>
              </SelectControl>
            </Field>
          )}
          {apply && !!importing.conflicts.detailed && (
            <p className="notice warning">
              Подробные записи совпавших дней будут удалены при подтверждении импорта.
            </p>
          )}
        </Confirm>
      )}
    </>
  )
  function delivery(value: DataFile) {
    return (
      <div className="stack-tight">
        <FileDelivery file={value.file} />
        <div className="actions">
          <Button kind="ghost" onClick={() => setDataFile(undefined)}>
            Закрыть
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              void run(
                async () => {
                  if (value.kind === 'json') await db.settings.update('user', { lastFullBackupAt: now() })
                  else if (value.kind === 'statistics')
                    await db.settings.update('user', { lastStatisticsExportAt: now() })
                },
                () => {
                  notify('Сохранение отмечено')
                  setDataFile(undefined)
                  refresh()
                },
              )
            }
          >
            Файл сохранён
          </Button>
        </div>
      </div>
    )
  }
}
