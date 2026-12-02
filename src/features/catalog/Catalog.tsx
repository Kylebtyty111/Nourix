import { SelectControl } from '../../components/controls'
import { useMemo, useState } from 'react'
import {
  Archive,
  BookOpen,
  ChefHat,
  Copy,
  Leaf,
  LibraryBig,
  Pencil,
  Plus,
  Search,
  Star,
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
  SubmitForm,
  Tabs,
  useNotice,
  useTask,
} from '../../components/ui'
import { NutritionInline } from '../../components/nutrition'
import { db } from '../../database/db'
import { now, schemas, stamp, states, nutrientKeys, nutrientNames } from '../../domain/model'
import type { Product, Row } from '../../domain/model'
import { decimal, format, portion, recipeSnapshot, sum } from '../../domain/nutrition'
import { dependencyDetails, nutritionFields, productUse, searchTerm } from '../../services/catalog'
import Builder from './Builder'

const options = [
  ['products', 'Продукты'],
  ['recipes', 'Рецепты'],
  ['templates', 'Шаблоны'],
] as const
type Tab = (typeof options)[number][0]
type Record = Row<Tab>
type Editor = { tab: Tab; record?: Record; duplicate?: boolean }
export default function Catalog() {
  const [tab, setTab] = useState<Tab>('products')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [filter, setFilter] = useState('active')
  const [sort, setSort] = useState('name')
  const [editor, setEditor] = useState<Editor>()
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [removing, setRemoving] = useState<{ tab: Tab; record: Record }>()
  const { run, busy } = useTask()
  const notify = useNotice()
  const products = useLiveQuery(() => db.products.toArray())
  const recipes = useLiveQuery(() => db.recipes.toArray())
  const templates = useLiveQuery(() => db.templates.toArray())
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray())
  const uses = useLiveQuery(productUse)
  const records = useMemo(() => {
    const source: Record[] =
      tab === 'products' ? (products ?? []) : tab === 'recipes' ? (recipes ?? []) : (templates ?? [])
    return source
      .filter((row) => {
        const archived = 'isArchived' in row && row.isArchived
        if (filter === 'archived' ? !archived : archived || (filter === 'favorites' && !row.isFavorite))
          return false
        if (tab === 'products' && category && 'categoryId' in row && row.categoryId !== category) return false
        return searchTerm(row.name + ('brand' in row ? ' ' + (row.brand ?? '') : '')).includes(
          searchTerm(query),
        )
      })
      .sort((a, b) => {
        const label = a.name.localeCompare(b.name, 'ru')
        if (sort === 'usage') return (uses?.get(b.id)?.count ?? 0) - (uses?.get(a.id)?.count ?? 0) || label
        if ('per100' in a && 'per100' in b && (sort === 'calories' || sort === 'protein'))
          return b.per100[sort] - a.per100[sort] || label
        return label
      })
  }, [tab, products, recipes, templates, uses, category, filter, sort, query])
  const title = tab === 'products' ? 'Новый продукт' : tab === 'recipes' ? 'Новый рецепт' : 'Новый шаблон'
  const remove = async () => {
    if (!removing) return
    await db.transaction('rw', [db.products, db.recipes, db.templates, db.shoppingTemplates], async () => {
      await db[removing.tab].delete(removing.record.id)
      if (removing.tab === 'products')
        await db.shoppingTemplates
          .filter((row) => row.linkedProductId === removing.record.id)
          .modify((row) => {
            delete row.linkedProductId
          })
    })
    notify('Запись удалена')
  }
  const dependencies =
    removing && removing.tab !== 'templates'
      ? dependencyDetails(
          removing.tab === 'products' ? 'product' : 'recipe',
          [removing.record.id],
          recipes ?? [],
          templates ?? [],
        )
      : []
  return (
    <>
      <Heading
        title="Продукты"
        description="База продуктов, собственные рецепты и готовые приёмы пищи"
        actions={
          <Button kind="primary" onClick={() => setEditor({ tab })}>
            <Plus size={17} />
            {title}
          </Button>
        }
      />
      <div className="stack">
        <Tabs
          value={tab}
          options={options}
          label="Каталог"
          onChange={(value) => {
            setTab(value)
            setFilter('active')
            setQuery('')
            setSort('name')
          }}
        />
        <div className="card panel filters">
          <label className="search">
            <Search size={18} />
            <input
              placeholder={tab === 'products' ? 'Название или производитель' : 'Поиск по названию'}
              aria-label="Поиск в каталоге"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {tab === 'products' && (
            <SelectControl
              aria-label="Категория продукта"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">Все категории</option>
              {categories?.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </SelectControl>
          )}
          <SelectControl
            aria-label="Фильтр каталога"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="active">Все активные</option>
            <option value="favorites">Избранное</option>
            {tab !== 'templates' && <option value="archived">Архив</option>}
          </SelectControl>
          <SelectControl
            aria-label="Сортировка"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="name">По названию</option>
            {tab !== 'templates' && <option value="usage">По использованию</option>}
            {tab === 'products' && (
              <>
                <option value="calories">По калорийности</option>
                <option value="protein">По белку</option>
              </>
            )}
          </SelectControl>
          {tab === 'products' && (
            <Button onClick={() => setCreatingCategory(true)}>
              <Tags size={16} />
              Категория
            </Button>
          )}
        </div>
        {!products || !categories || !recipes || !templates ? (
          <Loading />
        ) : !records.length ? (
          <section className="card">
            <Empty
              title={
                query || (tab === 'products' && category) || filter !== 'active'
                  ? 'Записи не найдены'
                  : tab === 'products'
                    ? 'Каталог пуст'
                    : tab === 'recipes'
                      ? 'Рецептов пока нет'
                      : 'Шаблонов пока нет'
              }
              icon={<LibraryBig size={20} />}
            >
              {(query || (tab === 'products' && category) || filter !== 'active') &&
                'Измените поиск или фильтры.'}
            </Empty>
          </section>
        ) : (
          <div className="catalogue-grid">
            {records.map((record) => {
              const Icon = tab === 'products' ? Leaf : tab === 'recipes' ? ChefHat : BookOpen
              const value =
                'per100' in record
                  ? record.per100
                  : 'ingredients' in record
                    ? recipeSnapshot(record).per100
                    : sum(
                        record.items.map((item) => portion(item.nutritionSnapshot, item.quantity, item.unit)),
                      )
              return (
                <article className="row" key={record.id}>
                  <span className="tile">
                    <Icon size={19} />
                  </span>
                  <div className="row-body">
                    <button type="button" onClick={() => setEditor({ tab, record })}>
                      <strong>{record.name}</strong>
                      <br />
                      <small>
                        {'per100' in record
                          ? [record.brand || record.state, record.isReference && 'справочные данные']
                              .filter(Boolean)
                              .join(' · ')
                          : 'ingredients' in record
                            ? format(record.finishedWeightGrams) + ' г готового блюда'
                            : record.items.length + ' поз.'}
                      </small>
                    </button>
                    <NutritionInline value={value} />
                    {tab !== 'templates' && (
                      <small>На 100 {'baseUnit' in record ? record.baseUnit : 'г'}</small>
                    )}
                  </div>
                  <div className="product-actions">
                    <IconButton
                      label={record.isFavorite ? 'Убрать из избранного' : 'В избранное'}
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          db[tab].update(record.id, { isFavorite: !record.isFavorite, updatedAt: now() }),
                        )
                      }
                    >
                      <Star size={17} fill={record.isFavorite ? 'var(--accent)' : 'none'} />
                    </IconButton>
                    <IconButton
                      label={'Редактировать ' + record.name}
                      onClick={() => setEditor({ tab, record })}
                    >
                      <Pencil size={16} />
                    </IconButton>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
      {creatingCategory && (
        <Modal title="Новая категория продуктов" onClose={() => setCreatingCategory(false)}>
          <SubmitForm
            save={async (data) => {
              const name = String(data.get('name') ?? '').trim()
              if ((await db.categories.toArray()).some((row) => searchTerm(row.name) === searchTerm(name)))
                throw new Error('Такая категория уже существует.')
              await db.categories.add(schemas.categories.parse({ ...stamp(), name }))
            }}
            saved={() => {
              notify('Категория добавлена')
              setCreatingCategory(false)
            }}
          >
            {(pending) => (
              <>
                <Field label="Название">
                  <input name="name" required maxLength={180} />
                </Field>
                <Button kind="primary" type="submit" disabled={pending}>
                  Сохранить
                </Button>
              </>
            )}
          </SubmitForm>
        </Modal>
      )}
      {editor && (
        <Modal
          title={editor.duplicate ? 'Создать копию' : editor.record ? editor.record.name : title}
          onClose={() => setEditor(undefined)}
        >
          {editor.tab === 'products' ? (
            <ProductForm
              key={String(editor.duplicate)}
              record={editor.record as Product | undefined}
              duplicate={editor.duplicate}
              categories={categories ?? []}
              done={() => setEditor(undefined)}
            />
          ) : (
            <Builder
              key={String(editor.duplicate)}
              tab={editor.tab}
              record={editor.record as Row<'recipes'> | Row<'templates'> | undefined}
              duplicate={editor.duplicate}
              products={products ?? []}
              recipes={recipes ?? []}
              done={() => setEditor(undefined)}
            />
          )}
          {editor.record && !editor.duplicate && (
            <div className="actions">
              <Button onClick={() => setEditor({ ...editor, duplicate: true })}>
                <Copy size={16} />
                Дублировать
              </Button>
              {'isArchived' in editor.record && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    const { tab, record } = editor
                    if (tab === 'templates' || !record || !('isArchived' in record)) return
                    void run(
                      () => db[tab].update(record.id, { isArchived: !record.isArchived, updatedAt: now() }),
                      () => {
                        notify(record.isArchived ? 'Возвращено из архива' : 'Перенесено в архив')
                        setEditor(undefined)
                      },
                    )
                  }}
                >
                  <Archive size={16} />
                  {editor.record.isArchived ? 'Восстановить' : 'Архивировать'}
                </Button>
              )}
              <Button
                kind="danger"
                onClick={() => {
                  setRemoving({ tab: editor.tab, record: editor.record! })
                  setEditor(undefined)
                }}
              >
                <Trash2 size={16} />
                Удалить
              </Button>
            </div>
          )}
        </Modal>
      )}
      {removing && (
        <Confirm
          title={'Удалить «' + removing.record.name + '»?'}
          description={
            dependencies.length
              ? 'Эта запись используется ниже. Для них сохранятся снимки пищевой ценности. Можно архивировать запись.'
              : 'Удаление затронет выбранную запись. Дневник продолжит использовать сохранённые снимки пищевой ценности.'
          }
          onClose={() => setRemoving(undefined)}
          onConfirm={remove}
        >
          {dependencies.length > 0 && (
            <>
              <ul className="list-disc pl-5">
                {dependencies.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
              <Button
                onClick={() => {
                  if (removing.tab !== 'templates')
                    void run(
                      () =>
                        db[removing.tab === 'recipes' ? 'recipes' : 'products'].update(removing.record.id, {
                          isArchived: true,
                          updatedAt: now(),
                        }),
                      () => {
                        notify('Перенесено в архив')
                        setRemoving(undefined)
                      },
                    )
                }}
              >
                Архивировать
              </Button>
            </>
          )}
        </Confirm>
      )}
    </>
  )
}

function ProductForm({
  record,
  duplicate,
  categories,
  done,
}: {
  record?: Product
  duplicate?: boolean
  categories: Row<'categories'>[]
  done: () => void
}) {
  const notify = useNotice()
  const [unit, setUnit] = useState(record?.baseUnit ?? 'г')
  return (
    <SubmitForm
      save={async (data) => {
        const base = record && !duplicate ? { ...record, updatedAt: now() } : stamp()
        await db.transaction('rw', [db.products, db.categories], async () => {
          let categoryId = String(data.get('category') ?? '')
          if (!categoryId && !categories.length) {
            const category = { id: crypto.randomUUID(), name: 'Прочее', createdAt: now() }
            await db.categories.add(category)
            categoryId = category.id
          }
          const per100 = nutritionFields(data, decimal)
          const row = schemas.products.parse({
            ...base,
            name: data.get('name'),
            brand: String(data.get('brand') ?? '').trim() || undefined,
            categoryId,
            state: data.get('state'),
            baseUnit: unit,
            per100,
            defaultPortion: decimal(data.get('portion'), true),
            pieceWeightGrams: decimal(data.get('piece'), true),
            density: decimal(data.get('density'), true),
            notes: String(data.get('notes') ?? '').trim() || undefined,
            isFavorite: data.has('favorite'),
            isArchived: !duplicate && !!record?.isArchived,
            isReference:
              !!record?.isReference &&
              unit === record.baseUnit &&
              nutrientKeys.every((key) => per100[key] === record.per100[key]),
          })
          await db.products.put(row)
        })
      }}
      saved={() => {
        notify('Продукт сохранён')
        done()
      }}
    >
      {(pending) => (
        <>
          <Field label="Название">
            <input
              name="name"
              defaultValue={record ? record.name + (duplicate ? ' (копия)' : '') : ''}
              required
              maxLength={180}
            />
          </Field>
          <div className="form-grid">
            <Field label="Производитель">
              <input name="brand" defaultValue={record?.brand} maxLength={180} />
            </Field>
            <Field label="Категория">
              <SelectControl name="category" defaultValue={record?.categoryId}>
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
            <Field label="Состояние">
              <SelectControl name="state" defaultValue={record?.state ?? 'Готовый к употреблению'}>
                {states.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </SelectControl>
            </Field>
            <Field label="Пищевая ценность на">
              <SelectControl
                value={unit}
                onChange={(event) => setUnit(event.target.value as Product['baseUnit'])}
              >
                <option value="г">100 г</option>
                <option value="мл">100 мл</option>
              </SelectControl>
            </Field>
          </div>
          {record?.isReference && (
            <p className="notice">Стартовые значения справочные. Можно заменить их данными с упаковки.</p>
          )}
          <div className="form-grid">
            {nutrientKeys.map((key) => (
              <Field label={nutrientNames[key] + (key === 'calories' ? ', ккал' : ', г')} key={key}>
                <DecimalInput name={key} initial={record?.per100[key] ?? 0} />
              </Field>
            ))}
          </div>
          <div className="form-grid">
            <Field label={'Стандартная порция, ' + unit}>
              <DecimalInput name="portion" initial={record?.defaultPortion} required={false} />
            </Field>
            <Field label="Вес одной штуки, г">
              <DecimalInput name="piece" initial={record?.pieceWeightGrams} required={false} />
            </Field>
            <Field label="Плотность, г/мл">
              <DecimalInput name="density" initial={record?.density} required={false} />
            </Field>
          </div>
          <Field label="Заметка">
            <textarea name="notes" defaultValue={record?.notes} maxLength={3000} />
          </Field>
          <label className="check-label">
            <input name="favorite" type="checkbox" defaultChecked={record?.isFavorite} />
            Избранное
          </label>
          <Button type="submit" kind="primary" disabled={pending}>
            Сохранить
          </Button>
        </>
      )}
    </SubmitForm>
  )
}
