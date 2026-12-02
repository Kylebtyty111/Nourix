/// <reference lib="webworker" />
import { setCacheNameDetails } from 'workbox-core'
import { createHandlerBoundToURL, precacheAndRoute, getCacheKeyForURL } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] }
const manifest = self.__WB_MANIFEST
const scope = new URL(self.registration.scope)
const prefix = 'nourix-' + encodeURIComponent(scope.pathname) + '-'
let version = 2166136261
for (const character of JSON.stringify(manifest))
  version = Math.imul(version ^ character.charCodeAt(0), 16777619)
const revision = (version >>> 0).toString(36)
const activeCache = prefix + 'precache-' + revision
setCacheNameDetails({ prefix: prefix.slice(0, -1), precache: 'precache', suffix: revision })
precacheAndRoute(manifest, { cleanURLs: false, directoryIndex: 'index.html' })
registerRoute(
  new NavigationRoute(createHandlerBoundToURL(new URL('index.html', scope).href), {
    allowlist: [new RegExp('^' + scope.pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))],
  }),
)

async function clientsInScope() {
  return (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((client) =>
    client.url.startsWith(scope.href),
  )
}
async function staleCaches() {
  if (self.registration.installing || self.registration.waiting) return []
  return (await caches.keys()).filter((key) => key.startsWith(prefix) && key !== activeCache)
}
async function tidy() {
  const keys = await staleCaches()
  let count = 0
  for (const key of keys) if (await caches.delete(key)) count++
  return count
}
async function refresh() {
  const stagingName = prefix + 'refresh-' + revision
  const staging = await caches.open(stagingName)
  const cache = await caches.open(activeCache)
  try {
    for (const entry of manifest) {
      const url = new URL(entry.url, scope).href
      const key = getCacheKeyForURL(url) ?? url
      const response = await fetch(url, { cache: 'reload' })
      const previous = await cache.match(key)
      if (!response.ok || !previous)
        throw new Error('Проверка офлайн-файлов не прошла. Повторите обновление после подключения.')
      const digest = async (item: Response) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await item.arrayBuffer()))).join(',')
      if ((await digest(response.clone())) !== (await digest(previous)))
        throw new Error('Файлы на сервере изменились. Проверьте наличие новой версии.')
      await staging.put(key, response)
    }
    for (const request of await staging.keys()) {
      const response = await staging.match(request)
      if (response) await cache.put(request, response)
    }
    return manifest.length
  } finally {
    await caches.delete(stagingName)
  }
}
let refreshJob: Promise<number> | undefined
async function measureStale() {
  let entries = 0
  let bytes = 0
  for (const key of await staleCaches()) {
    const cache = await caches.open(key)
    const requests = await cache.keys()
    entries += requests.length
    for (const request of requests) {
      const response = await cache.match(request)
      if (response) bytes += (await response.blob()).size
    }
  }
  return { entries, bytes }
}
self.addEventListener('message', (event) => {
  const port = event.ports[0]
  if (!port) return
  const actions: Record<string, () => Promise<unknown>> = {
    N_INFO: async () => ({ prefix, activeCache }),
    N_STALE: measureStale,
    N_TIDY: async () => {
      if (refreshJob) await refreshJob
      return tidy()
    },
    N_REFRESH: () =>
      (refreshJob ??= refresh().finally(() => {
        refreshJob = undefined
      })),
    N_ACTIVATE: async () => {
      if ((await clientsInScope()).length > 1)
        throw new Error('Для обновления закройте остальные вкладки Nourix.')
      await self.skipWaiting()
      return true
    },
  }
  const action = actions[event.data?.type]
  if (action)
    event.waitUntil(
      action()
        .then((value) => port.postMessage({ value }))
        .catch((error: unknown) =>
          port.postMessage({
            error: error instanceof Error ? error.message : 'Операция с кэшем не выполнена.',
          }),
        ),
    )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      await tidy()
    })(),
  )
})
