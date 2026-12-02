import { SelectControl } from '../../components/controls'
import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, Field, IconButton, SubmitForm, useNotice } from '../../components/ui'
import { NutritionInline } from '../../components/nutrition'
import { db } from '../../database/db'
import { meals, mealTypes, now, schemas, stamp } from '../../domain/model'
import type { FoodItem, Product, Recipe, Row, Unit } from '../../domain/model'
import {
  decimal,
  newItem,
  portion,
  productSnapshot,
  recipeSnapshot,
  sum,
  validUnits,
} from '../../domain/nutrition'
import { sourceOptions } from '../../services/catalog'

export default function Builder({
  tab,
  record,
  duplicate,
  products,
  recipes,
  done,
}: {
  tab: 'recipes' | 'templates'
  record?: Recipe | Row<'templates'>
  duplicate?: boolean
  products: Product[]
  recipes: Recipe[]
  done: () => void
}) {
  const recipe = record && 'ingredients' in record ? record : undefined
  const template = record && 'items' in record ? record : undefined
  const initial = recipe?.ingredients ?? template?.items ?? []
  const [items, setItems] = useState<FoodItem[]>(initial)
  const [quantities, setQuantities] = useState<string[]>(initial.map((item) => String(item.quantity)))
  const [selected, setSelected] = useState('')
  const [finished, setFinished] = useState(recipe ? String(recipe.finishedWeightGrams) : '')
  const [servings, setServings] = useState(recipe?.servingsCount ? String(recipe.servingsCount) : '')
  const sources = useMemo(
    () =>
      sourceOptions(products, tab === 'templates' ? recipes : []).sort((a, b) =>
        a.name.localeCompare(b.name, 'ru'),
      ),
    [products, recipes, tab],
  )
  const notify = useNotice()
  const readItems = () => items.map((item, index) => ({ ...item, quantity: decimal(quantities[index]) }))
  let total: ReturnType<typeof sum> | undefined
  let per100: ReturnType<typeof productSnapshot>['per100'] | undefined
  let perServing: typeof per100
  try {
    const values = readItems()
    total = sum(values.map((row) => portion(row.nutritionSnapshot, row.quantity, row.unit)))
    const weight = tab === 'recipes' ? decimal(finished, true) : undefined
    if (weight && values.length) {
      const parsed = schemas.recipes.parse({
        ...stamp(),
        name: 'Рецепт',
        ingredients: values,
        finishedWeightGrams: weight,
        servingsCount: decimal(servings, true),
        isFavorite: false,
        isArchived: false,
      })
      const snapshot = recipeSnapshot(parsed)
      per100 = snapshot.per100
      if (snapshot.servingGrams) perServing = portion(snapshot, 1, 'порц.')
    }
  } catch {
    /* Incomplete fields. */
  }

  return (
    <SubmitForm
      save={async (data) => {
        const base = record && !duplicate ? { ...record, updatedAt: now() } : stamp()
        const values = readItems().map((item) => (duplicate ? { ...item, id: crypto.randomUUID() } : item))
        values.forEach((item) => portion(item.nutritionSnapshot, item.quantity, item.unit))
        const fields = { ...base, name: data.get('name'), isFavorite: data.has('favorite') }
        if (tab === 'recipes') {
          const row = schemas.recipes.parse({
            ...fields,
            ingredients: values,
            finishedWeightGrams: decimal(finished),
            servingsCount: decimal(servings, true),
            notes: String(data.get('notes') ?? '').trim() || undefined,
            isArchived: !duplicate && !!recipe?.isArchived,
          })
          schemas.products.shape.per100.parse(recipeSnapshot(row).per100)
          await db.recipes.put(row)
        } else
          await db.templates.put(
            schemas.templates.parse({ ...fields, items: values, defaultMealType: data.get('meal') }),
          )
      }}
      saved={() => {
        notify(tab === 'recipes' ? 'Рецепт сохранён' : 'Шаблон сохранён')
        done()
      }}
    >
      {(busy) => (
        <>
          <Field label="Название">
            <input
              name="name"
              required
              maxLength={180}
              defaultValue={record ? record.name + (duplicate ? ' (копия)' : '') : ''}
            />
          </Field>
          <div className="actions">
            <SelectControl
              aria-label="Выбрать ингредиент"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Выбрать ингредиент</option>
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name} · {source.detail}
                </option>
              ))}
            </SelectControl>
            <Button
              disabled={!selected}
              onClick={() => {
                const source = sources.find((row) => row.id === selected)
                if (!source) return
                const quantity = source.defaultPortion ?? 100
                setItems([
                  ...items,
                  newItem(source.sourceType, source.id, source.snapshot, quantity, source.snapshot.baseUnit),
                ])
                setQuantities([...quantities, String(quantity)])
                setSelected('')
              }}
            >
              <Plus size={17} />
              Добавить
            </Button>
          </div>
          {items.map((item, index) => (
            <div className="row" key={item.id}>
              <div className="row-body">
                <strong>{item.nutritionSnapshot.name}</strong>
                <div className="form-grid">
                  <Field label="Количество">
                    <input
                      value={quantities[index]}
                      inputMode="decimal"
                      onChange={(event) =>
                        setQuantities(
                          quantities.map((value, i) => (i === index ? event.target.value : value)),
                        )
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
              </div>
              <IconButton
                label={'Убрать ' + item.nutritionSnapshot.name}
                onClick={() => {
                  setItems(items.filter((_, i) => i !== index))
                  setQuantities(quantities.filter((_, i) => i !== index))
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </div>
          ))}
          {tab === 'recipes' ? (
            <>
              <div className="form-grid">
                <Field label="Вес готового блюда, г">
                  <input
                    value={finished}
                    onChange={(event) => setFinished(event.target.value)}
                    required
                    inputMode="decimal"
                  />
                </Field>
                <Field label="Количество порций">
                  <input
                    value={servings}
                    onChange={(event) => setServings(event.target.value)}
                    inputMode="numeric"
                  />
                </Field>
              </div>
              <Field label="Способ приготовления">
                <textarea name="notes" defaultValue={recipe?.notes} maxLength={3000} />
              </Field>
              <small>
                Расчёт приблизительный. Учитывайте, какая часть масла или маринада осталась в готовом блюде.
              </small>
            </>
          ) : (
            <Field label="Рекомендуемый приём пищи">
              <SelectControl name="meal" defaultValue={template?.defaultMealType}>
                {mealTypes.map((meal) => (
                  <option key={meal} value={meal}>
                    {meals[meal]}
                  </option>
                ))}
              </SelectControl>
            </Field>
          )}
          {!!items.length && total && (
            <div className="notice stack-tight">
              <div>
                <small>Всего</small>
                <NutritionInline value={total} />
              </div>
              {per100 && (
                <div>
                  <small>На 100 г</small>
                  <NutritionInline value={per100} />
                </div>
              )}
              {perServing && (
                <div>
                  <small>На порцию</small>
                  <NutritionInline value={perServing} />
                </div>
              )}
            </div>
          )}
          <label className="check-label">
            <input type="checkbox" name="favorite" defaultChecked={record?.isFavorite} />
            Избранное
          </label>
          <Button kind="primary" type="submit" disabled={busy || items.length === 0}>
            Сохранить
          </Button>
        </>
      )}
    </SubmitForm>
  )
}
