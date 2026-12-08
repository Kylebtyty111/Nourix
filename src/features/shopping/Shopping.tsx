import { SelectControl } from '../../components/controls'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardList,
  ListPlus,
  Pencil,
  Plus,
  ShoppingBasket,
  Tags,
  Trash2,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Button,
  Confirm,
  DecimalInput,
  Empty,
  Field,
  Heading,
  IconButton,
  Loading,
  Modal,
  Progress,
  SubmitForm,
  errorText,
  trackOperation,
  useNotice,
  useTask,
} from '../../components/ui'
import { db } from '../../database/db'
import { schemas } from '../../domain/model'
import type { Row } from '../../domain/model'
import { decimal, format } from '../../domain/nutrition'
import { searchTerm } from '../../services/catalog'
import {
  addShoppingTemplate,
  defaultShoppingSettings,
  initializeShopping,
  finishShopping,
  shoppingProgress,
  shoppingUnits,
} from '../../services/shopping'

type Current = Row<'shoppingCurrent'>
type Template = Row<'shoppingTemplates'>
type Category = Row<'shoppingCategories'>
type Item = Current | Template
const isCurrent = (item?: Item): item is Current => !!item && 'isChecked' in item
export default function Shopping() {
  const [template, setTemplate] = useState(false)
  const [editor, setEditor] = useState<{ item?: Item }>()
  const [confirm, setConfirm] = useState<'finish' | { remove: Item }>()
  const [categoryEditor, setCategoryEditor] = useState(false)
  const [optimistic, setOptimistic] = useState(
    new Map<string, { checked: boolean; token: number; committed: boolean }>(),
  )
  const sequence = useRef(0)
  const categories = useLiveQuery(() => db.shoppingCategories.orderBy('sortOrder').toArray())
  const templates = useLiveQuery(() => db.shoppingTemplates.orderBy('sortOrder').toArray())
  const current = useLiveQuery(() => db.shoppingCurrent.orderBy('sortOrder').toArray())
  const settings = useLiveQuery(
    async () => (await db.shoppingSettings.get('shopping')) ?? defaultShoppingSettings,
  )
  const { run, busy } = useTask()
  const notify = useNotice()
  useEffect(() => {
    if (!current || !optimistic.size) return
    const persisted = new Map(current.map((row) => [row.id, row.isChecked]))
    const settled = [...optimistic].filter(
      ([id, change]) => change.committed && (!persisted.has(id) || persisted.get(id) === change.checked),
    )
    if (!settled.length) return
    setOptimistic((value) => {
      const next = new Map(value)
      for (const [id, change] of settled) if (next.get(id)?.token === change.token) next.delete(id)
      return next
    })
  }, [current, optimistic])
  function toggle(row: Current, checked: boolean) {
    const token = ++sequence.current
    setOptimistic((value) => new Map(value).set(row.id, { checked, token, committed: false }))
    const finish = (committed: boolean) =>
      setOptimistic((value) => {
        if (value.get(row.id)?.token !== token) return value
        const next = new Map(value)
        if (committed) next.set(row.id, { checked, token, committed })
        else next.delete(row.id)
        return next
      })
    void trackOperation(() => db.shoppingCurrent.update(row.id, { isChecked: checked }))
      .then((count) => finish(!!count))
      .catch((error) => {
        finish(false)
        notify(errorText(error))
      })
  }
  if (!categories || !templates || !current || !settings) return <Loading />
  const display = current.map((row) => ({
    ...row,
    isChecked: optimistic.get(row.id)?.checked ?? row.isChecked,
  }))
  const savingChecks = [...optimistic.values()].some((change) => !change.committed)
  const progress = shoppingProgress(display)
  const finish = () =>
    void run(async () => {
      const complete = await finishShopping(db, true)
      if (!complete) setConfirm('finish')
      else notify('Закуп завершён. Текущий список очищен')
    })
  const rows: Item[] = template ? templates : display
  function addFromTemplate() {
    void run(addShoppingTemplate, (count) => {
      notify(count ? 'Добавлено из шаблона: ' + count : 'Все продукты из шаблона уже в списке')
      setTemplate(false)
    })
  }
  const movesAllowed = template
  return (
    <>
      <Heading
        title="Покупки"
        description={
          template ? 'Сохрани продукты для будущих закупок' : 'Шаблон и разовые продукты для этой покупки'
        }
        actions={
          settings.templateInitialized && (
            <Button kind="primary" onClick={() => setEditor({})}>
              <Plus size={18} />
              {template ? 'Добавить в шаблон' : 'Добавить продукт'}
            </Button>
          )
        }
      />
      {!settings.templateInitialized ? (
        <section className="card panel">
          <Empty title="Подготовьте список на неделю" icon={<ShoppingBasket size={21} />}>
            <p>Можно взять пример из 18 продуктов или начать с пустого списка.</p>
            <div className="actions">
              <Button
                kind="primary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => initializeShopping(true),
                    () => setTemplate(true),
                  )
                }
              >
                Использовать пример
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  void run(
                    () => initializeShopping(false),
                    () => setTemplate(true),
                  )
                }
              >
                Создать пустой шаблон
              </Button>
            </div>
          </Empty>
        </section>
      ) : (
        <div className="stack">
          <section className="card panel stack-tight">
            {template ? (
              <div className="section-title">
                <div className="actions">
                  <span className="tile">
                    <ClipboardList size={21} />
                  </span>
                  <div>
                    <h2>Шаблон покупок</h2>
                    <small>Позиций в шаблоне: {templates.length}</small>
                  </div>
                </div>
                <div className="actions">
                  <Button disabled={busy || !templates.length} onClick={addFromTemplate}>
                    <ListPlus size={16} />
                    Добавить из шаблона
                  </Button>
                  <Button onClick={() => setTemplate(false)}>К текущему списку</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="section-title">
                  <div className="actions">
                    <span className="tile">
                      <ShoppingBasket size={21} />
                    </span>
                    <div>
                      <h2>
                        Куплено {progress.checked} из {progress.count}
                      </h2>
                      <small>Текущий список</small>
                    </div>
                  </div>
                  <strong className="text-xl">{progress.percent}%</strong>
                </div>
                <Progress value={progress.percent} label="Прогресс закупа" />
                <div className="actions">
                  <Button onClick={finish} disabled={busy || savingChecks || !progress.count} kind="primary">
                    <Check size={17} />
                    Завершить закуп
                  </Button>
                </div>
              </>
            )}
          </section>
          <div className="actions">
            {!template && (
              <>
                <Button onClick={() => setTemplate(true)}>
                  <ClipboardList size={16} />
                  {templates.length ? 'Редактировать шаблон' : 'Создать шаблон'}
                </Button>
                <Button disabled={busy || !templates.length} onClick={addFromTemplate}>
                  <ListPlus size={16} />
                  Добавить из шаблона
                </Button>
              </>
            )}
            <Button onClick={() => setCategoryEditor(true)}>
              <Tags size={16} />
              Категории
            </Button>
            {!template && (
              <SelectControl
                aria-label="Показывать купленные товары"
                value={settings.checkedItemsDisplayMode}
                disabled={busy}
                onChange={(event) => {
                  const value = schemas.shoppingSettings.shape.checkedItemsDisplayMode.parse(
                    event.target.value,
                  )
                  void run(() => db.shoppingSettings.update('shopping', { checkedItemsDisplayMode: value }))
                }}
              >
                <option value="in-place">Купленные на месте</option>
                <option value="bottom">Купленные внизу</option>
                <option value="hide">Скрыть купленные</option>
              </SelectControl>
            )}
          </div>
          {(!rows.length ||
            (!movesAllowed &&
              settings.checkedItemsDisplayMode === 'hide' &&
              display.every((row) => row.isChecked))) && (
            <section className="card">
              <Empty
                title={
                  rows.length ? 'Все позиции отмечены' : template ? 'Шаблон пока пуст' : 'Список пока пуст'
                }
                icon={<ListPlus size={20} />}
              >
                {rows.length
                  ? 'Можно завершить закуп или показать все позиции.'
                  : template
                    ? 'Добавь продукты, которые покупаешь регулярно.'
                    : 'Добавь продукты из шаблона или внеси разовые покупки.'}
              </Empty>
            </section>
          )}
          {categories.map((category) => {
            const group = rows.filter((row) => row.categoryId === category.id)
            const visible =
              !template && settings.checkedItemsDisplayMode === 'hide'
                ? group.filter((row) => !isCurrent(row) || !row.isChecked)
                : group
            if (!visible.length) return null
            const sorted =
              !template && settings.checkedItemsDisplayMode === 'bottom'
                ? [...visible].sort(
                    (a, b) => Number(isCurrent(a) && a.isChecked) - Number(isCurrent(b) && b.isChecked),
                  )
                : visible
            return (
              <section className="card panel stack-tight" key={category.id}>
                <h2>{category.name}</h2>
                <div>
                  {sorted.map((row, index) => {
                    const itemText = (
                      <span className="row-body">
                        <strong>{row.name}</strong>
                        <small>
                          {format(row.quantity, 3)} {row.unit}
                          {row.notes && ' · ' + row.notes}
                        </small>
                      </span>
                    )
                    return (
                      <div key={row.id} className={template ? 'row shopping-template-row' : 'row'}>
                        {isCurrent(row) ? (
                          <label className={'shop-check ' + (row.isChecked ? 'checked' : '')}>
                            <input
                              type="checkbox"
                              checked={row.isChecked}
                              onChange={(event) => toggle(row, event.target.checked)}
                            />
                            {itemText}
                          </label>
                        ) : (
                          itemText
                        )}
                        <div className="shopping-item-actions">
                          {movesAllowed && (
                            <>
                              <IconButton
                                label={'Выше · ' + row.name}
                                disabled={busy || index === 0}
                                onClick={() => void run(() => moveItem(row, sorted[index - 1]))}
                              >
                                <ArrowUp size={15} />
                              </IconButton>
                              <IconButton
                                label={'Ниже · ' + row.name}
                                disabled={busy || index === sorted.length - 1}
                                onClick={() => void run(() => moveItem(row, sorted[index + 1]))}
                              >
                                <ArrowDown size={15} />
                              </IconButton>
                            </>
                          )}
                          <IconButton
                            label={'Изменить · ' + row.name}
                            onClick={() => setEditor({ item: row })}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label={(template ? 'Удалить из шаблона · ' : 'Удалить из списка · ') + row.name}
                            onClick={() => setConfirm({ remove: row })}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}
      {editor && (
        <ItemEditor
          item={editor.item}
          template={template}
          categories={categories}
          onClose={() => setEditor(undefined)}
          remove={(item) => {
            setEditor(undefined)
            setConfirm({ remove: item })
          }}
        />
      )}
      {categoryEditor && <Categories categories={categories} onClose={() => setCategoryEditor(false)} />}
      {confirm && (
        <Confirm
          title={
            confirm === 'finish'
              ? 'Завершить закуп?'
              : isCurrent(confirm.remove)
                ? 'Убрать из текущего списка?'
                : 'Удалить из шаблона?'
          }
          description={
            confirm === 'finish'
              ? 'Остались неотмеченные продукты. При завершении текущий список очистится, а шаблон сохранится.'
              : confirm.remove.name
          }
          action={confirm === 'finish' ? 'Завершить закуп' : 'Удалить'}
          onClose={() => setConfirm(undefined)}
          onConfirm={async () => {
            if (typeof confirm === 'string') {
              await finishShopping()
              notify('Закуп завершён. Текущий список очищен')
            } else if (isCurrent(confirm.remove)) {
              const removed = confirm.remove
              await db.shoppingCurrent.delete(removed.id)
              notify('Позиция убрана из текущего списка')
            } else {
              const id = confirm.remove.id
              await db.transaction('rw', [db.shoppingTemplates, db.shoppingCurrent], async () => {
                await db.shoppingTemplates.delete(id)
                await db.shoppingCurrent
                  .where('templateItemId')
                  .equals(id)
                  .modify((row) => {
                    delete row.templateItemId
                  })
              })
              notify('Позиция удалена из шаблона')
            }
          }}
        />
      )}
    </>
  )
}
async function moveItem(row: Item, neighbor?: Item) {
  if (!neighbor) return
  const table = isCurrent(row) ? db.shoppingCurrent : db.shoppingTemplates
  await db.transaction('rw', table, async () => {
    const ordering = await table.orderBy('sortOrder').toArray()
    const start = ordering.findIndex((item) => item.id === row.id)
    const next = ordering.findIndex((item) => item.id === neighbor.id)
    if (start < 0 || next < 0) return
    ;[ordering[start], ordering[next]] = [ordering[next], ordering[start]]
    await Promise.all(ordering.map((item, sortOrder) => table.update(item.id, { sortOrder })))
  })
}

function ItemEditor({
  item,
  template,
  categories,
  onClose,
  remove,
}: {
  item?: Item
  template: boolean
  categories: Category[]
  onClose: () => void
  remove: (item: Item) => void
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [product, setProduct] = useState(
    template && item && 'linkedProductId' in item ? (item.linkedProductId ?? '') : '',
  )
  const knownUnit = !!item && shoppingUnits.includes(item.unit)
  const [unit, setUnit] = useState(knownUnit ? item.unit : item ? 'custom' : 'шт.')
  const products = useLiveQuery(() =>
    db.products
      .orderBy('name')
      .filter((row) => !row.isArchived)
      .toArray(),
  )
  const notify = useNotice()
  return (
    <Modal
      title={
        item
          ? template
            ? 'Изменить продукт в шаблоне'
            : 'Изменить продукт в списке'
          : template
            ? 'Добавить в шаблон'
            : 'Добавить продукт'
      }
      onClose={onClose}
    >
      <SubmitForm
        save={async (data) => {
          await db.transaction(
            'rw',
            [db.shoppingCategories, db.shoppingCurrent, db.shoppingTemplates],
            async () => {
              let categoryId = String(data.get('category') ?? '')
              if (!categoryId) {
                const fallback = (await db.shoppingCategories.orderBy('sortOrder').first()) ?? {
                  id: crypto.randomUUID(),
                  name: 'Прочее',
                  sortOrder: 0,
                }
                await db.shoppingCategories.put(fallback)
                categoryId = fallback.id
              }
              const last = await (template ? db.shoppingTemplates : db.shoppingCurrent)
                .orderBy('sortOrder')
                .last()
              const fields = {
                id: item?.id ?? crypto.randomUUID(),
                name,
                quantity: decimal(data.get('quantity')),
                unit: unit === 'custom' ? data.get('custom') : unit,
                categoryId,
                notes: String(data.get('notes') ?? '').trim() || undefined,
                sortOrder: item?.sortOrder ?? (last?.sortOrder ?? -1) + 1,
              }
              if (template)
                await db.shoppingTemplates.put(
                  schemas.shoppingTemplates.parse({ ...fields, linkedProductId: product || undefined }),
                )
              else {
                const current = schemas.shoppingCurrent.parse({
                  ...fields,
                  templateItemId: isCurrent(item) ? item.templateItemId : undefined,
                  isChecked: isCurrent(item) && item.isChecked,
                })
                await db.shoppingCurrent.put(current)
              }
            },
          )
        }}
        saved={() => {
          notify('Позиция сохранена')
          onClose()
        }}
      >
        {(busy) => (
          <>
            <Field label="Название">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={180}
              />
            </Field>
            {!!products?.length && (
              <Field label="Взять название из базы">
                <SelectControl
                  value={product}
                  onChange={(event) => {
                    const id = event.target.value
                    setProduct(id)
                    const found = products.find((row) => row.id === id)
                    if (found) setName(found.name)
                  }}
                >
                  <option value="">Самостоятельная позиция</option>
                  {products.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </SelectControl>
              </Field>
            )}
            <div className="form-grid">
              <Field label="Количество">
                <DecimalInput name="quantity" initial={item?.quantity ?? 1} />
              </Field>
              <Field label="Единица">
                <SelectControl value={unit} onChange={(event) => setUnit(event.target.value)}>
                  {shoppingUnits.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                  <option value="custom">Своя единица</option>
                </SelectControl>
              </Field>
              {unit === 'custom' && (
                <Field label="Своя единица">
                  <input
                    name="custom"
                    required
                    maxLength={40}
                    defaultValue={knownUnit ? undefined : item?.unit}
                  />
                </Field>
              )}
              <Field label="Категория">
                <SelectControl
                  name="category"
                  defaultValue={item?.categoryId ?? categories.find((row) => row.name === 'Прочее')?.id}
                >
                  {categories.length ? (
                    categories.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))
                  ) : (
                    <option value="">Прочее</option>
                  )}
                </SelectControl>
              </Field>
            </div>
            <Field label="Заметка">
              <textarea name="notes" defaultValue={item?.notes} maxLength={3000} />
            </Field>
            <div className="actions">
              <Button kind="primary" type="submit" disabled={busy}>
                Сохранить
              </Button>
              {item && (
                <Button kind="danger" disabled={busy} onClick={() => remove(item)}>
                  <Trash2 size={16} />
                  Удалить
                </Button>
              )}
            </div>
          </>
        )}
      </SubmitForm>
    </Modal>
  )
}
function Categories({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const { run, busy } = useTask()
  const notify = useNotice()
  const [editing, setEditing] = useState<Category>()
  return (
    <Modal title="Категории покупок" onClose={onClose}>
      <div className="list-box">
        {categories.map((row, index) => (
          <div className="row" key={row.id}>
            <span className="row-body">{row.name}</span>
            <IconButton
              label={'Выше · ' + row.name}
              disabled={busy || !index}
              onClick={() => void run(() => move(row, categories[index - 1]))}
            >
              <ArrowUp size={15} />
            </IconButton>
            <IconButton
              label={'Ниже · ' + row.name}
              disabled={busy || index >= categories.length - 1}
              onClick={() => void run(() => move(row, categories[index + 1]))}
            >
              <ArrowDown size={15} />
            </IconButton>
            <IconButton label={'Переименовать ' + row.name} onClick={() => setEditing(row)}>
              <Pencil size={16} />
            </IconButton>
          </div>
        ))}
      </div>
      <SubmitForm
        key={editing?.id ?? 'new'}
        save={async (data) => {
          const name = String(data.get('name') ?? '').trim()
          if (categories.some((row) => row.id !== editing?.id && searchTerm(row.name) === searchTerm(name)))
            throw new Error('Такая категория уже существует.')
          await db.shoppingCategories.put(
            schemas.shoppingCategories.parse({
              id: editing?.id ?? crypto.randomUUID(),
              name,
              sortOrder: editing?.sortOrder ?? (categories.at(-1)?.sortOrder ?? -1) + 1,
            }),
          )
        }}
        saved={() => {
          notify('Категория сохранена')
          if (editing) setEditing(undefined)
          else onClose()
        }}
      >
        {(pending) => (
          <>
            <Field label={editing ? 'Название категории' : 'Новая категория'}>
              <input required name="name" maxLength={180} defaultValue={editing?.name} />
            </Field>
            <div className="actions">
              <Button kind="primary" type="submit" disabled={pending}>
                Сохранить
              </Button>
              {editing && <Button onClick={() => setEditing(undefined)}>Отмена</Button>}
            </div>
          </>
        )}
      </SubmitForm>
    </Modal>
  )
  async function move(row: Category, neighbor: Category) {
    await db.transaction('rw', db.shoppingCategories, async () => {
      await db.shoppingCategories.update(row.id, { sortOrder: neighbor.sortOrder })
      await db.shoppingCategories.update(neighbor.id, { sortOrder: row.sortOrder })
    })
  }
}
