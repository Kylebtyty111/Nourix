import { SelectControl } from '../../components/controls'
import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, Empty, Field, Loading, Modal, SubmitForm, Tabs, useNotice } from '../../components/ui'
import { NutritionInline } from '../../components/nutrition'
import { db } from '../../database/db'
import { meals, mealTypes, now } from '../../domain/model'
import type { FoodItem, Meal, Nutrition, Row, Unit } from '../../domain/model'
import { decimal, newItem, portion, sum, validUnits } from '../../domain/nutrition'
import { productUse, searchTerm, sourceOptions } from '../../services/catalog'
import { addItems } from '../../services/diary'

type Source = ReturnType<typeof sourceOptions>[number]
const tabs = [
  ['all', 'Все'],
  ['recent', 'Недавние'],
  ['favorites', 'Избранное'],
  ['recipes', 'Рецепты'],
  ['templates', 'Шаблоны'],
] as const
type Tab = (typeof tabs)[number][0]
export default function AddFood({
  date,
  initialMeal,
  initialTab = 'all',
  onClose,
}: {
  date: string
  initialMeal: Meal
  initialTab?: Tab
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [query, setQuery] = useState('')
  const [meal, setMeal] = useState(initialMeal)
  const [mealSelected, setMealSelected] = useState(initialTab === 'templates')
  const [items, setItems] = useState<FoodItem[]>([])
  const [selection, setSelection] = useState('')
  const [values, setValues] = useState<string[]>([])
  const notify = useNotice()
  const products = useLiveQuery(() => db.products.orderBy('name').toArray())
  const recipes = useLiveQuery(() => db.recipes.orderBy('name').toArray())
  const templates = useLiveQuery(() => db.templates.orderBy('name').toArray())
  const recents = useLiveQuery(productUse)
  const sources = useMemo(() => sourceOptions(products ?? [], recipes ?? []), [products, recipes])
  function chooseSource(source: Source) {
    const recent = recents?.get(source.id)
    const unit =
      recent && validUnits(source.snapshot).includes(recent.unit) ? recent.unit : source.snapshot.baseUnit
    const quantity = unit === recent?.unit ? recent.quantity : (source.defaultPortion ?? 100)
    const item = newItem(source.sourceType, source.id, source.snapshot, quantity, unit)
    setSelection(source.id)
    setItems([item])
    setValues([String(quantity)])
  }
  function chooseTemplate(template: Row<'templates'>) {
    setSelection(template.id)
    setItems(template.items)
    setValues(template.items.map((item) => String(item.quantity)))
    if (!mealSelected) setMeal(template.defaultMealType)
  }
  const visible = sources
    .filter((source) => {
      if (
        tab === 'recipes'
          ? source.sourceType !== 'recipe'
          : tab === 'all'
            ? source.sourceType !== 'product'
            : false
      )
        return false
      if (tab === 'recent' && !recents?.has(source.id)) return false
      if (tab === 'favorites' && !source.favorite) return false
      return searchTerm(source.name + ' ' + source.detail).includes(searchTerm(query))
    })
    .sort((a, b) =>
      tab === 'recent'
        ? (recents?.get(b.id)?.updatedAt ?? '').localeCompare(recents?.get(a.id)?.updatedAt ?? '')
        : a.name.localeCompare(b.name, 'ru'),
    )
  const matchingTemplates = (templates ?? []).filter(
    (template) =>
      (tab !== 'favorites' || template.isFavorite) && searchTerm(template.name).includes(searchTerm(query)),
  )
  let preview: Nutrition | undefined
  try {
    preview = items.length
      ? sum(items.map((item, index) => portion(item.nutritionSnapshot, decimal(values[index]), item.unit)))
      : undefined
  } catch {
    /* Incomplete quantity. */
  }
  return (
    <Modal title="Добавить продукт" onClose={onClose}>
      {!products || !recipes || !templates ? (
        <Loading />
      ) : (
        <SubmitForm
          save={async () => {
            await db.transaction('rw', [db.entries, db.templates], async () => {
              await addItems(
                items.map((item, index) => ({ ...item, quantity: decimal(values[index]) })),
                date,
                meal,
              )
              await db.templates.update(selection, { lastUsedAt: now() })
            })
          }}
          saved={() => {
            notify('Запись добавлена')
            onClose()
          }}
        >
          {(busy) => (
            <>
              <Tabs
                value={tab}
                options={tabs}
                onChange={(value) => {
                  setTab(value)
                  setQuery('')
                }}
                label="Источники продуктов"
              />
              <label className="search">
                <Search size={18} />
                <input
                  placeholder={tab === 'templates' ? 'Поиск шаблонов' : 'Название или производитель'}
                  aria-label="Поиск"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div className="selection-list">
                {tab !== 'templates' &&
                  visible.map((source) => (
                    <button
                      key={source.id}
                      type="button"
                      aria-pressed={selection === source.id}
                      onClick={() => chooseSource(source)}
                    >
                      <span>
                        <strong>{source.name}</strong>
                        <br />
                        <small>{source.detail}</small>
                      </span>
                      {selection === source.id ? (
                        <Check size={17} />
                      ) : (
                        <small>
                          {source.snapshot.per100.calories} ккал / 100 {source.snapshot.baseUnit}
                        </small>
                      )}
                    </button>
                  ))}
                {(tab === 'templates' || tab === 'favorites') &&
                  matchingTemplates.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      aria-pressed={selection === template.id}
                      onClick={() => chooseTemplate(template)}
                    >
                      <span>
                        <strong>{template.name}</strong>
                        <br />
                        <small>{meals[template.defaultMealType]}</small>
                      </span>
                      {selection === template.id && <Check size={17} />}
                    </button>
                  ))}
                {(tab === 'templates'
                  ? !matchingTemplates.length
                  : !visible.length && (tab !== 'favorites' || !matchingTemplates.length)) && (
                  <Empty title="Здесь пока пусто">
                    <Link to="/products" className="text-link" onClick={onClose}>
                      Открыть каталог
                    </Link>
                  </Empty>
                )}
              </div>
              {items.length > 0 && (
                <div className="stack-tight">
                  {items.map((item, index) => (
                    <div key={item.id} className="form-grid">
                      <Field label={item.nutritionSnapshot.name}>
                        <input
                          aria-label={'Количество · ' + item.nutritionSnapshot.name}
                          value={values[index]}
                          inputMode="decimal"
                          onChange={(event) =>
                            setValues(values.map((value, i) => (i === index ? event.target.value : value)))
                          }
                        />
                      </Field>
                      <Field label="Единица">
                        <SelectControl
                          value={item.unit}
                          onChange={(event) =>
                            setItems(
                              items.map((value, i) =>
                                i === index ? { ...value, unit: event.target.value as Unit } : value,
                              ),
                            )
                          }
                        >
                          {validUnits(item.nutritionSnapshot).map((unit) => (
                            <option key={unit}>{unit}</option>
                          ))}
                        </SelectControl>
                      </Field>
                    </div>
                  ))}
                  {preview && (
                    <div className="notice">
                      <NutritionInline value={preview} />
                    </div>
                  )}
                </div>
              )}
              <Field label="Приём пищи">
                <SelectControl
                  value={meal}
                  onChange={(event) => {
                    setMeal(event.target.value as Meal)
                    setMealSelected(true)
                  }}
                >
                  {mealTypes.map((key) => (
                    <option value={key} key={key}>
                      {meals[key]}
                    </option>
                  ))}
                </SelectControl>
              </Field>
              <div className="actions dialog-actions">
                <Button onClick={onClose}>Отмена</Button>
                <Button type="submit" kind="primary" disabled={busy || !preview}>
                  Добавить
                </Button>
              </div>
            </>
          )}
        </SubmitForm>
      )}
    </Modal>
  )
}
