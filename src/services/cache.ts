import { db } from '../database/db'
import { format } from '../domain/nutrition'
import { bytesOf, dataLabels, readData } from './storage'

export function byteText(bytes?: number) {
  if (bytes === undefined) return 'Недоступно'
  if (bytes === 0) return '0 Б'
  return bytes >= 1_000_000 ? format(bytes / 1_000_000, 2) + ' МБ' : format(bytes / 1000, 2) + ' КБ'
}

export function workerMessage<T>(type: string, worker = navigator.serviceWorker?.controller): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!worker) {
      reject(new Error('Офлайн-режим ещё подготавливается.'))
      return
    }
    const channel = new MessageChannel()
    const finish = () => {
      window.clearTimeout(timer)
      channel.port1.close()
    }
    const timer = window.setTimeout(() => {
      finish()
      reject(new Error('Сервис приложения не ответил. Повторите операцию.'))
    }, 50_000)
    channel.port1.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(new Error(data.error))
      else resolve(data.value)
    }
    worker.postMessage({ type }, [channel.port2])
  })
}
export async function estimateStorage() {
  const data = await readData()
  const rows = Object.entries(data).map(([name, values]) => ({
    name: name as keyof typeof dataLabels,
    count: values.length,
    bytes: values.reduce((sum, row) => sum + bytesOf(row), 0),
  }))
  let cacheBytes: number | undefined
  let cacheFiles: number | undefined
  try {
    const { prefix } = await workerMessage<{ prefix: string }>('N_INFO')
    let bytes = 0
    let files = 0
    for (const key of (await caches.keys()).filter((key) => key.startsWith(prefix))) {
      const cache = await caches.open(key)
      for (const request of await cache.keys()) {
        const response = await cache.match(request)
        if (!response) continue
        bytes += (await response.blob()).size
        files++
      }
    }
    cacheBytes = bytes
    cacheFiles = files
  } catch {
    /* Cache Storage and the worker can be unavailable. */
  }
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  const persisted = await navigator.storage?.persisted?.().catch(() => undefined)
  const dates = [
    ...new Set([
      ...data.entries.map((row) => row.date),
      ...data.summaries.map((row) => row.date),
      ...data.days.map((row) => row.date),
    ]),
  ].sort()
  return {
    rows,
    indexedBytes: rows.reduce((sum, row) => sum + row.bytes, 0),
    cacheBytes,
    cacheFiles,
    estimate,
    persisted,
    days: dates.length,
    oldest: dates[0],
    lastCleanupAt: (await db.settings.get('user'))?.lastCleanupAt,
  }
}
export async function refreshApp() {
  if (!navigator.onLine) throw new Error('Подключитесь к интернету, чтобы обновить файлы.')
  const registration = await navigator.serviceWorker?.getRegistration()
  if (!registration) throw new Error('Сервис приложения ещё подготавливается.')
  await registration.update()
  if (registration.waiting || registration.installing) return 'Новая версия готовится к установке.'
  const count = await workerMessage<number>('N_REFRESH')
  return 'Проверено и обновлено файлов: ' + count
}
