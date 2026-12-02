import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { InputHTMLAttributes, ReactNode, RefObject, SelectHTMLAttributes } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, dateLabel, day, localDate } from '../domain/dates'

type Anchor = RefObject<HTMLButtonElement | null>

function Popup({
  id,
  anchor,
  close,
  children,
  wide = false,
  role = 'group',
  label,
}: {
  id: string
  anchor: Anchor
  close: () => void
  children: ReactNode
  wide?: boolean
  role?: 'group' | 'listbox'
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onClose = useRef(close)
  onClose.current = close
  useLayoutEffect(() => {
    const panel = ref.current
    const button = anchor.current
    if (!panel || !button) return
    const topLayer = panel.hasAttribute('popover')
    if (topLayer) panel.showPopover()
    function position() {
      if (!panel || !button) return
      const bounds = button.getBoundingClientRect()
      const viewport = window.visualViewport
      const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - 10
      const left = (viewport?.offsetLeft ?? 0) + 10
      const top = (viewport?.offsetTop ?? 0) + 10
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 10
      const width = Math.min(right - left, Math.max(bounds.width, wide ? 320 : 185))
      const below = bottom - bounds.bottom - 7
      const above = bounds.top - top - 7
      const upward = below < Math.min(panel.scrollHeight, wide ? 400 : 250) && above > below
      const maxHeight = Math.max(100, Math.min(wide ? 450 : 285, upward ? above : below))
      panel.style.width = width + 'px'
      panel.style.maxHeight = maxHeight + 'px'
      panel.style.left = Math.max(left, Math.min(bounds.left, right - width)) + 'px'
      panel.style.top =
        (upward
          ? Math.max(top, bounds.top - 7 - panel.offsetHeight)
          : Math.max(top, Math.min(bounds.bottom + 7, bottom - panel.offsetHeight))) + 'px'
    }
    position()
    ;(
      panel.querySelector<HTMLElement>('[data-initial-focus]:not(:disabled)') ??
      panel.querySelector<HTMLElement>('button:not(:disabled)') ??
      panel
    ).focus({ preventScroll: true })
    const selection = panel.querySelector<HTMLElement>('[aria-selected=true]')
    if (selection) panel.scrollTop = Math.max(0, selection.offsetTop - 50)
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !panel?.contains(event.target) && !button?.contains(event.target))
        onClose.current()
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose.current()
      button?.focus()
    }
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      if (topLayer && panel.matches(':popover-open')) panel.hidePopover()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      window.visualViewport?.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('scroll', position)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [anchor, wide])
  return (
    <div
      id={id}
      ref={ref}
      role={role}
      aria-label={label}
      tabIndex={-1}
      popover={
        typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype ? 'manual' : undefined
      }
      className={'control-popup' + (wide ? ' calendar-popup' : '')}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget) &&
          event.relatedTarget !== anchor.current
        )
          close()
      }}
    >
      {children}
    </div>
  )
}

type Option = { value: string; text: string; disabled: boolean; index: number }
export function SelectControl({
  id,
  className,
  disabled,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const native = useRef<HTMLSelectElement>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const popupId = useId()
  useLayoutEffect(() => {
    const option = native.current?.selectedOptions[0]
    setSelected(option?.label ?? '')
  })
  const label =
    props['aria-label'] ??
    (id
      ? (document.querySelector<HTMLLabelElement>('label[for="' + CSS.escape(id) + '"]')?.textContent ??
        'Выберите значение')
      : 'Выберите значение')
  const options: Option[] = open
    ? Array.from(native.current?.options ?? [])
        .filter((option) => !option.hidden)
        .map((option) => ({
          value: option.value,
          text: option.label,
          disabled: option.disabled,
          index: option.index,
        }))
    : []
  return (
    <span className={'select-control ' + (className ?? '')}>
      <select {...props} disabled={disabled} ref={native} hidden tabIndex={-1} aria-hidden="true">
        {children}
      </select>
      <button
        id={id}
        type="button"
        ref={anchor}
        className="control-trigger"
        disabled={disabled}
        aria-label={props['aria-label']}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? popupId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span>{selected}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <Popup id={popupId} anchor={anchor} close={() => setOpen(false)} role="listbox" label={label}>
          {options.map((option) => {
            const active = native.current?.selectedIndex === option.index
            return (
              <button
                key={option.index}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={active}
                disabled={option.disabled}
                data-initial-focus={active || undefined}
                className="control-option"
                onKeyDown={(event) => {
                  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
                  if (!keys.includes(event.key)) return
                  event.preventDefault()
                  const elements = Array.from(
                    event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                      'button:not(:disabled)',
                    ),
                  )
                  const index = elements.indexOf(event.currentTarget)
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? elements.length - 1
                        : (index + (event.key === 'ArrowDown' ? 1 : -1) + elements.length) % elements.length
                  elements[next]?.focus()
                }}
                onClick={() => {
                  const control = native.current!
                  control.selectedIndex = option.index
                  setSelected(option.text)
                  control.dispatchEvent(new Event('input', { bubbles: true }))
                  control.dispatchEvent(new Event('change', { bubbles: true }))
                  setOpen(false)
                  anchor.current?.focus()
                }}
              >
                <span>{option.text}</span>
                {active && <Check size={16} aria-hidden="true" />}
              </button>
            )
          })}
        </Popup>
      )}
    </span>
  )
}

export function YearControl({
  id,
  month,
  change,
  min = '0001-01',
  max = '9999-12',
}: {
  id?: string
  month: string
  change: (month: string) => void
  min?: string
  max?: string
}) {
  const year = String(Number(month.slice(0, 4)))
  return (
    <input
      id={id}
      aria-label={id ? undefined : 'Год календаря'}
      key={year}
      defaultValue={year}
      inputMode="numeric"
      maxLength={4}
      className="calendar-year"
      onBlur={(event) => {
        const input = event.currentTarget
        const text = input.value.trim()
        if (
          !/^\d{1,4}$/.test(text) ||
          Number(text) < Number(min.slice(0, 4)) ||
          Number(text) > Number(max.slice(0, 4))
        ) {
          input.value = year
          return
        }
        const next = text.padStart(4, '0') + '-' + month.slice(5)
        change(next < min ? min : next > max ? max : next)
        input.value = String(Number(text))
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

export function shiftMonth(month: string, offset: number) {
  const date = localDate(month + '-01')
  date.setMonth(date.getMonth() + offset)
  return day(date).slice(0, 7)
}

export function monthEnd(month: string) {
  return month === '9999-12' ? '9999-12-31' : addDays(shiftMonth(month, 1) + '-01', -1)
}

export function CalendarGrid({
  month,
  selected,
  choose,
  min,
  max,
  mark,
  describe,
}: {
  month: string
  selected: string
  choose: (value: string) => void
  min?: string
  max?: string
  mark?: (value: string) => ReactNode
  describe?: (value: string) => string
}) {
  const first = month + '-01'
  const offset = (localDate(first).getDay() + 6) % 7
  const count = Number(monthEnd(month).slice(-2))
  const today = day()
  return (
    <div className="calendar">
      {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name) => (
        <small key={name}>{name}</small>
      ))}
      {Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
        const number = index - offset + 1
        if (number < 1 || number > count) return <span key={index} />
        const date = month + '-' + String(number).padStart(2, '0')
        return (
          <button
            key={index}
            className="calendar-day"
            type="button"
            aria-pressed={date === selected}
            aria-current={date === today ? 'date' : undefined}
            aria-label={dateLabel(date) + (describe?.(date) ?? '')}
            disabled={!!((min && date < min) || (max && date > max))}
            data-initial-focus={date === selected || undefined}
            onClick={() => choose(date)}
          >
            {number}
            {mark && <span className="calendar-mark">{mark(date)}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function DateControl({
  id,
  className,
  value,
  defaultValue,
  disabled,
  min,
  max,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const native = useRef<HTMLInputElement>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const [internal, setInternal] = useState(String(defaultValue ?? ''))
  const selected = value === undefined ? internal : String(value)
  const [month, setMonth] = useState((selected || day()).slice(0, 7))
  const [open, setOpen] = useState(false)
  const popupId = useId()
  const today = day()
  const start = typeof min === 'string' ? min : '0001-01-01'
  const end = typeof max === 'string' ? max : '9999-12-31'
  function choose(date: string) {
    const input = native.current!
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setValue.call(input, date)
    if (value === undefined) setInternal(date)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    setOpen(false)
    anchor.current?.focus()
  }
  function toggle() {
    if (!open) {
      const initial = selected || today
      setMonth((initial < start ? start : initial > end ? end : initial).slice(0, 7))
    }
    setOpen(!open)
  }
  return (
    <span className={'date-control ' + (className ?? '')}>
      <input
        type="date"
        {...props}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        min={min}
        max={max}
        ref={native}
        hidden
        tabIndex={-1}
        aria-hidden="true"
      />
      <button
        id={id}
        type="button"
        className="control-trigger date-trigger"
        ref={anchor}
        disabled={disabled}
        aria-label={props['aria-label']}
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        onClick={toggle}
      >
        <CalendarDays size={17} aria-hidden="true" />
        <span>
          {selected
            ? dateLabel(selected, { day: 'numeric', month: 'long', year: 'numeric' })
            : 'Выбрать дату'}
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <Popup id={popupId} anchor={anchor} close={() => setOpen(false)} wide label="Календарь">
          <div className="popup-calendar-toolbar">
            <button
              type="button"
              className="button button-icon"
              aria-label="Предыдущий месяц календаря"
              disabled={month <= start.slice(0, 7)}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={17} />
            </button>
            <div className="popup-month-label">
              <strong aria-live="polite">{dateLabel(month + '-01', { month: 'long' })}</strong>
              <YearControl month={month} change={setMonth} min={start.slice(0, 7)} max={end.slice(0, 7)} />
            </div>
            <button
              type="button"
              className="button button-icon"
              aria-label="Следующий месяц календаря"
              disabled={month >= end.slice(0, 7)}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <CalendarGrid month={month} selected={selected} choose={choose} min={start} max={end} />
          {today >= start && today <= end && (
            <button
              className="button button-ghost calendar-today"
              type="button"
              onClick={() => choose(today)}
            >
              Сегодня
            </button>
          )}
        </Popup>
      )}
    </span>
  )
}
