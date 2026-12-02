import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Activity,
  ArrowDownToLine,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  House,
  LibraryBig,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  WifiOff,
} from 'lucide-react'
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Button,
  errorText,
  hasActiveOperations,
  Loading,
  NoticeContext,
  Toast,
  useTask,
} from '../components/ui'
import type { NoticeTone } from '../components/ui'
import { db } from '../database/db'
import { addDays, day } from '../domain/dates'
import type { Theme } from '../domain/model'
import { workerMessage } from '../services/cache'
import { automaticCleanup } from '../services/storage'
import Dashboard from '../features/diary/Dashboard'

const History = lazy(() => import('../features/diary/History'))
const Catalog = lazy(() => import('../features/catalog/Catalog'))
const Shopping = lazy(() => import('../features/shopping/Shopping'))
const Analysis = lazy(() => import('../features/analysis/Analysis'))
const Preferences = lazy(() => import('../features/settings/Settings'))
const Storage = lazy(() => import('../features/settings/Storage'))
const nav = [
  { to: '/', name: 'Сегодня', icon: House },
  { to: '/history', name: 'История', icon: CalendarDays },
  { to: '/products', name: 'Продукты', icon: LibraryBig },
  { to: '/shopping', name: 'Покупки', icon: ShoppingBasket },
  { to: '/analysis', name: 'Анализ', icon: ChartNoAxesCombined },
] as const
const palettePairs: [Theme, Theme][] = [
  ['dark-mint', 'light-mint'],
  ['dark-blue', 'soft-blue'],
  ['dark-violet', 'light-violet'],
]

function Shell({ notify }: { notify: (message: string) => void }) {
  const settings = useLiveQuery(() => db.settings.get('user'))
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [ready, setReady] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const { run, busy } = useTask()
  const location = useLocation()
  useEffect(() => {
    const theme = settings?.theme ?? 'dark-mint'
    const media = matchMedia('(prefers-color-scheme: dark)')
    function apply() {
      const palette = palettePairs.find((pair) => pair.includes(theme)) ?? palettePairs[0]
      const selected = settings?.themeMode === 'system' ? palette[media.matches ? 0 : 1] : theme
      const root = document.documentElement
      root.dataset.theme = selected
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim())
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings?.theme, settings?.themeMode])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  useEffect(() => {
    const network = () => setOnline(navigator.onLine)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [])
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let activating = false
    let cancelled = false
    const service = navigator.serviceWorker
    const current = () => {
      if (activating) window.location.reload()
      else setReady(!!service.controller)
    }
    service.addEventListener('controllerchange', current)
    let registration: ServiceWorkerRegistration | undefined
    const installed = () => {
      if (cancelled) return
      setWaiting(registration?.waiting ?? null)
      if (service.controller) setReady(true)
    }
    const found = () => registration?.installing?.addEventListener('statechange', installed)
    function checkUpdate() {
      if (navigator.onLine && document.visibilityState === 'visible')
        void registration?.update().catch(() => undefined)
    }
    void service
      .register(import.meta.env.BASE_URL + 'sw.js', {
        scope: import.meta.env.BASE_URL,
        updateViaCache: 'none',
      })
      .then((result) => {
        if (cancelled) return
        registration = result
        installed()
        found()
        result.addEventListener('updatefound', found)
        document.addEventListener('visibilitychange', checkUpdate)
      })
      .catch(() => {
        if (!cancelled) notify('Офлайн-файлы пока недоступны. Перезагрузите страницу при подключении к сети.')
      })
    const activationRequested = () => {
      activating = true
    }
    const activationFailed = () => {
      activating = false
    }
    window.addEventListener('nourix-activation', activationRequested)
    window.addEventListener('nourix-activation-failed', activationFailed)
    return () => {
      cancelled = true
      service.removeEventListener('controllerchange', current)
      registration?.removeEventListener('updatefound', found)
      document.removeEventListener('visibilitychange', checkUpdate)
      window.removeEventListener('nourix-activation', activationRequested)
      window.removeEventListener('nourix-activation-failed', activationFailed)
    }
  }, [notify])
  useEffect(() => {
    let lastDay = day()
    const cleanup = () => {
      lastDay = day()
      void automaticCleanup(lastDay)
        .then((count) => {
          if (count.dates)
            notify(
              'Обработано дней: ' +
                count.dates +
                '. Подробных записей: ' +
                count.detailed +
                ', архивных: ' +
                count.archived +
                '.',
            )
        })
        .catch((error) => notify(errorText(error)))
    }
    cleanup()
    const wake = () => {
      if (document.visibilityState === 'visible') cleanup()
    }
    document.addEventListener('visibilitychange', wake)
    const timer = window.setInterval(() => {
      if (lastDay !== day() && document.visibilityState === 'visible') cleanup()
    }, 30000)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.clearInterval(timer)
    }
  }, [settings?.cleanupMode, settings?.retentionDays, settings?.archiveRetentionDays, notify])

  const remind =
    settings &&
    settings.backupReminderIntervalDays > 0 &&
    day(new Date(settings.lastFullBackupAt ?? settings.initializedAt)) <=
      addDays(day(), -settings.backupReminderIntervalDays)
  const [reminderDismissed, dismissReminder] = useState(false)
  function refresh() {
    if (!waiting) return
    if (document.querySelector('dialog[open], form[data-dirty]')) {
      notify('Сохраните или закройте форму перед обновлением.')
      return
    }
    if (hasActiveOperations() || document.querySelector('.file-delivery')) {
      notify('Завершите текущую операцию перед обновлением.')
      return
    }
    void run(async () => {
      window.dispatchEvent(new Event('nourix-activation'))
      try {
        await workerMessage<boolean>('N_ACTIVATE', waiting)
      } catch (error) {
        window.dispatchEvent(new Event('nourix-activation-failed'))
        throw error
      }
    })
  }
  const links = nav.map(({ to, name, icon: Icon }) => (
    <NavLink end={to === '/'} key={to} to={to}>
      <Icon size={20} />
      <span>{name}</span>
    </NavLink>
  ))
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand">
          <span className="brand-icon">
            <Activity size={24} strokeWidth={2.6} />
          </span>
          <span>
            Nourix<small>ДНЕВНИК ПИТАНИЯ</small>
          </span>
        </NavLink>
        <nav className="side-nav" aria-label="Основное меню">
          {links}
        </nav>
        <div className="side-bottom">
          <NavLink to="/settings" className="side-setting">
            <Settings size={19} />
            <span>Настройки</span>
            <ChevronRight size={16} />
          </NavLink>
          <div className="local-status">
            <ShieldCheck size={19} />
            <div>
              <strong>Данные на устройстве</strong>
              <small>
                {ready
                  ? 'Доступно офлайн'
                  : import.meta.env.DEV
                    ? 'Локальный запуск'
                    : 'Подготовка офлайн-режима'}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <div className="mobile-top">
        <NavLink to="/" className="brand">
          <span className="brand-icon">
            <Activity size={21} strokeWidth={2.6} />
          </span>
          <span>Nourix</span>
        </NavLink>
        <div className="mobile-tools">
          {(!online || ready) && (
            <span title={online ? 'Доступно офлайн' : 'Нет подключения'}>
              {online ? <ShieldCheck size={18} /> : <WifiOff size={18} />}
            </span>
          )}
          <NavLink to="/settings" aria-label="Настройки" title="Настройки" className="button button-icon">
            <Settings size={21} />
          </NavLink>
        </div>
      </div>
      <main className="workspace">
        {waiting && (
          <div className="banner">
            <ArrowDownToLine size={20} />
            <span>Доступна новая версия Nourix.</span>
            <Button onClick={refresh} disabled={busy}>
              Обновить
            </Button>
          </div>
        )}
        {remind && !reminderDismissed && (
          <div className="banner">
            <span>Пора создать резервную копию.</span>
            <NavLink className="button button-secondary" to="/settings/storage">
              Хранилище и данные
            </NavLink>
            <Button kind="ghost" onClick={() => dismissReminder(true)}>
              Позже
            </Button>
          </div>
        )}
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/history" element={<History />} />
            <Route path="/products" element={<Catalog />} />
            <Route path="/shopping" element={<Shopping />} />
            <Route path="/analysis" element={<Analysis />} />
            <Route path="/settings" element={<Preferences />} />
            <Route path="/settings/storage" element={<Storage />} />
            <Route path="*" element={<Navigate replace to="/" />} />
          </Routes>
        </Suspense>
      </main>
      <nav className="bottom-nav" aria-label="Нижняя навигация">
        {links}
      </nav>
    </div>
  )
}
export default function App() {
  const [notice, setNotice] = useState<{
    message: string
    undo?: () => Promise<unknown>
    tone?: NoticeTone
  } | null>(null)
  const [notify] = useState(
    () => (message: string, undo?: () => Promise<unknown>, tone?: NoticeTone) =>
      setNotice({ message, undo, tone }),
  )
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.undo ? 11000 : 7500)
    return () => window.clearTimeout(timer)
  }, [notice])
  return (
    <NoticeContext.Provider value={notify}>
      <Shell notify={notify} />
      {notice && <Toast {...notice} close={() => setNotice(null)} />}
    </NoticeContext.Provider>
  )
}
