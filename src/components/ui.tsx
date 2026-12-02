import { SelectControl, DateControl } from './controls'
import { cloneElement, createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, FormEvent, ReactElement, ReactNode } from 'react'
import { Check, CircleAlert, LoaderCircle, X } from 'lucide-react'
import { day, periodRange } from '../domain/dates'
import { dateSchema } from '../domain/model'
import { downloadFile } from '../services/backup'

export type NoticeTone = 'success' | 'error'
type Notify = (message: string, undo?: () => Promise<unknown>, tone?: NoticeTone) => void
export const NoticeContext = createContext<Notify>(() => {})
export const useNotice = () => useContext(NoticeContext)

export function errorText(error: unknown) {
  const source = error as {
    name?: string
    inner?: { name?: string }
    issues?: { path: unknown[]; message: string }[]
  }
  if (source?.name === 'QuotaExceededError' || source?.inner?.name === 'QuotaExceededError') {
    return 'Не хватает места. Создайте резервную копию, архивируйте историю или очистите ненужные записи и устаревший кэш в настройках.'
  }
  if (source?.issues) return 'Проверьте формат и значения полей. Числовые количества должны быть допустимыми.'
  return error instanceof Error ? error.message : String(error)
}
let activeOperations = 0
export const hasActiveOperations = () => activeOperations > 0
export async function trackOperation<T>(action: () => Promise<T>) {
  activeOperations++
  try {
    return await action()
  } finally {
    activeOperations--
  }
}
export function useTask() {
  const notify = useNotice()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  async function run<T>(action: () => Promise<T>, done?: string | ((value: T) => void)) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      const value = await trackOperation(action)
      if (typeof done === 'string') notify(done)
      else done?.(value)
      return value
    } catch (error) {
      notify(errorText(error), undefined, 'error')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { run, busy }
}
export function Button({
  children,
  kind = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon'
}) {
  return (
    <button type="button" {...props} className={'button button-' + kind + ' ' + className}>
      {children}
    </button>
  )
}
export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Button kind="icon" aria-label={label} title={label} {...props}>
      {children}
    </Button>
  )
}
export function Heading({
  title,
  description,
  actions,
  kicker,
}: {
  title: string
  description?: string
  actions?: ReactNode
  kicker?: string
}) {
  return (
    <header className="page-heading">
      <div>
        {kicker && <p className="eyebrow">{kicker}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </header>
  )
}
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <span className="tile empty-icon">{icon}</span>}
      <strong>{title}</strong>
      {children && <div className="empty-content">{children}</div>}
    </div>
  )
}
export function Loading() {
  return (
    <div className="empty" role="status">
      <LoaderCircle className="spinner" size={24} />
      <span>Загрузка…</span>
    </div>
  )
}
export function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  )
}
export function DecimalInput({
  id,
  name,
  initial,
  required = true,
}: {
  id?: string
  name: string
  initial?: number | string
  required?: boolean
}) {
  return (
    <input
      id={id}
      name={name}
      defaultValue={initial}
      inputMode="decimal"
      required={required}
      maxLength={28}
      placeholder="0"
    />
  )
}
export function Modal({
  title,
  onClose,
  children,
  intent,
}: {
  title: string
  intent?: 'danger' | 'confirm'
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const element = ref.current
    if (element && !element.open) element.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={intent ? 'sheet sheet-confirm' : 'sheet'}
      data-intent={intent}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) {
          const rect = ref.current.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            onClose()
        }
      }}
    >
      <div className="sheet-head">
        <div className={intent ? 'confirm-title' : undefined}>
          {intent && (
            <span className="tile" aria-hidden="true">
              {intent === 'danger' ? <CircleAlert size={19} /> : <Check size={19} />}
            </span>
          )}
          <h2 id={id}>{title}</h2>
        </div>
        <IconButton label="Закрыть" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </div>
      <div className="sheet-content">{children}</div>
    </dialog>
  )
}
export function SubmitForm({
  children,
  save,
  saved,
  className = 'stack',
}: {
  children: (busy: boolean) => ReactNode
  save: (data: FormData) => Promise<unknown>
  saved?: () => void
  className?: string
}) {
  const { run, busy } = useTask()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    void run(
      () => save(new FormData(form)),
      () => {
        delete form.dataset.dirty
        saved?.()
      },
    )
  }
  return (
    <form
      className={className}
      onSubmit={submit}
      onInput={(event) => {
        event.currentTarget.dataset.dirty = 'true'
      }}
    >
      <fieldset className={className} disabled={busy} data-pending={busy || undefined}>
        {children(busy)}
      </fieldset>
    </form>
  )
}
export function Confirm({
  title,
  description,
  action = 'Удалить',
  children,
  onClose,
  onConfirm,
  danger = true,
}: {
  title: string
  description: string
  action?: string
  children?: ReactNode
  onClose: () => void
  onConfirm: () => Promise<unknown>
  danger?: boolean
}) {
  const { run, busy } = useTask()
  return (
    <Modal
      title={title}
      intent={danger ? 'danger' : 'confirm'}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <p className="confirm-description">{description}</p>
      {children}
      <div className="actions dialog-actions">
        <Button onClick={onClose} disabled={busy}>
          Отмена
        </Button>
        <Button
          kind={danger ? 'danger' : 'primary'}
          disabled={busy}
          onClick={() =>
            void run(onConfirm, (result) => {
              if (result !== false) onClose()
            })
          }
        >
          {action}
        </Button>
      </div>
    </Modal>
  )
}
export function Progress({
  value,
  tone = 'calories',
  label,
}: {
  value: number
  tone?: string
  label: string
}) {
  const percent = Math.min(100, Math.max(0, value))
  return (
    <div
      className={'progress tone-' + tone}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <span style={{ width: percent + '%' }} />
    </div>
  )
}
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(([key, name]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
          {name}
        </button>
      ))}
    </div>
  )
}
export const analysisPeriods = [
  ['7', '7 дней'],
  ['14', '14 дней'],
  ['30', '30 дней'],
  ['90', '90 дней'],
  ['month', 'Текущий месяц'],
  ['custom', 'Выбрать даты'],
] as const
export const exportPeriods = [
  ['7', '7 дней'],
  ['30', '30 дней'],
  ['90', '90 дней'],
  ['180', '180 дней'],
  ['month', 'Текущий месяц'],
  ['previous', 'Прошлый месяц'],
  ['all', 'Вся история'],
  ['custom', 'Выбрать даты'],
] as const
export function usePeriod(initial: string) {
  const [period, setPeriod] = useState(initial)
  const [from, setFrom] = useState(() => periodRange('30')[0])
  const [to, setTo] = useState(day)
  const valid =
    period !== 'custom' ||
    (dateSchema.safeParse(from).success && dateSchema.safeParse(to).success && from <= to)
  const range = period === 'custom' ? ([from, to] as [string, string]) : periodRange(period)
  return { period, setPeriod, from, setFrom, to, setTo, range, valid }
}
export function PeriodFields({
  value,
  options,
  label = 'Период',
}: {
  value: ReturnType<typeof usePeriod>
  options: readonly (readonly [string, string])[]
  label?: string
}) {
  return (
    <div className="form-grid time-fields">
      <Field label={label}>
        <SelectControl value={value.period} onChange={(event) => value.setPeriod(event.target.value)}>
          {options.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </SelectControl>
      </Field>
      {value.period === 'custom' && (
        <>
          <Field label="Начало">
            <DateControl value={value.from} onChange={(event) => value.setFrom(event.target.value)} />
          </Field>
          <Field label="Конец">
            <DateControl value={value.to} onChange={(event) => value.setTo(event.target.value)} />
          </Field>
        </>
      )}
      {!value.valid && <p className="notice warning">Проверьте даты периода.</p>}
    </div>
  )
}
export function FileDelivery({ file }: { file: File }) {
  const notify = useNotice()
  const canShare = (() => {
    try {
      return navigator.canShare?.({ files: [file] })
    } catch {
      return false
    }
  })()
  return (
    <div className="file-delivery">
      <span>{file.name}</span>
      <div className="actions">
        <Button onClick={() => downloadFile(file)}>Скачать</Button>
        {canShare && (
          <Button
            onClick={() =>
              void navigator.share({ files: [file] }).catch((error: unknown) => {
                if ((error as Error).name !== 'AbortError') notify(errorText(error))
              })
            }
          >
            Поделиться
          </Button>
        )}
      </div>
    </div>
  )
}
export function Toast({
  message,
  undo,
  tone,
  close,
}: {
  message: string
  tone?: NoticeTone
  undo?: () => Promise<unknown>
  close: () => void
}) {
  const { run } = useTask()
  const ref = useRef<HTMLDivElement>(null)
  const supportsPopover = 'showPopover' in HTMLElement.prototype
  useEffect(() => {
    const element = ref.current
    if (!element || !supportsPopover) return
    element.showPopover()
    return () => {
      if (element.matches(':popover-open')) element.hidePopover()
    }
  }, [message, supportsPopover])
  return (
    <div
      ref={ref}
      popover={supportsPopover ? 'manual' : undefined}
      className={tone === 'error' ? 'toast toast-error' : 'toast'}
      role="status"
    >
      {undo || tone === 'error' ? <CircleAlert size={18} /> : <Check size={18} />}
      <span>{message}</span>
      {undo && (
        <Button kind="ghost" onClick={() => void run(undo, close)}>
          Отменить
        </Button>
      )}
      <IconButton label="Скрыть сообщение" onClick={close}>
        <X size={17} />
      </IconButton>
    </div>
  )
}
