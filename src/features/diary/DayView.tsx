import { SelectControl, DateControl } from '../../components/controls'
import { useState } from 'react'
import {
  Archive,
  Check,
  ChevronDown,
  Coffee,
  Copy,
  Moon,
  Pencil,
  Plus,
  Sandwich,
  Soup,
  Sunset,
  Trash2,
  Utensils,
  BookmarkPlus,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Button,
  Confirm,
  DecimalInput,
  Field,
  IconButton,
  Loading,
  Modal,
  SubmitForm,
  useNotice,
  useTask,
} from '../../components/ui'
import { NutritionCards, NutritionInline } from '../../components/nutrition'
import { db } from '../../database/db'
import { addDays, day } from '../../domain/dates'
import { dateSchema, meals, mealTypes, schemas, stamp } from '../../domain/model'
import type { Entry, Meal, Unit } from '../../domain/model'
import { decimal, format, sum, validUnits, zero } from '../../domain/nutrition'
import {
  addItems,
  clearDay,
  copyEntries,
  editEntry,
  getDay,
  setCompleted,
  suggestedMeal,
} from '../../services/diary'
import AddFood from './AddFood'

const icons = { breakfast: Coffee, lunch: Soup, snack: Sandwich, dinner: Sunset, night: Moon }
type Dialog =
  | { kind: 'add'; meal: Meal; templates?: boolean }
  | { kind: 'edit'; entry: Entry }
  | { kind: 'copy'; meal?: Meal; direction: 'in' | 'out' }
  | { kind: 'template'; meal: Meal; entries: Entry[] }
  | { kind: 'clear' }
  | { kind: 'status' }
export default function DayView({
  date,
  extras,
  history = false,
}: {
  date: string
  extras?: React.ReactNode
  history?: boolean
}) {
  const info = useLiveQuery(() => getDay(date), [date])
  const [dialog, setDialog] = useState<Dialog>()
  const notify = useNotice()
  const close = () => setDialog(undefined)
  if (!info) return <Loading />
  const completed = info.record?.isCompleted ?? info.archive?.isCompleted ?? false
  return (
    <>
      <NutritionCards totals={info.totals?.totals ?? zero()} targets={info.targets} />
      {info.archive && (
        <p className="notice mt-3">
          <Archive size={17} className="inline mr-2" />
          Подробная история этого дня была архивирована. Итоговые показатели питания сохранены.
          {info.entries.length > 0 && ' Новые записи показаны ниже и включены в общий итог.'}
        </p>
      )}
      <section className="stack diary-section">
        <div className="section-title">
          <div>
            <h2>Приёмы пищи</h2>
            <p className="muted text-sm">
              {info.entries.length
                ? 'Записей за день: ' + info.entries.length
                : info.archive
                  ? 'Архивный день'
                  : 'Рацион на выбранный день'}
            </p>
          </div>
          <Button kind="primary" onClick={() => setDialog({ kind: 'add', meal: suggestedMeal() })}>
            <Plus size={18} />
            Добавить продукт
          </Button>
        </div>
        <div className={extras ? 'dashboard-bottom' : ''}>
          <div className="stack-tight">
            {(!info.archive || info.entries.length > 0) &&
              mealTypes.map((meal) => {
                const entries = info.entries.filter((entry) => entry.mealType === meal)
                const total = sum(entries)
                const Icon = icons[meal]
                return (
                  <details className="card meal-card" key={meal}>
                    <summary className="meal-line">
                      <span className="tile">
                        <Icon size={19} />
                      </span>
                      <span className="meal-info">
                        <strong>{meals[meal]}</strong>
                        {entries.length ? (
                          <NutritionInline value={total} calories={false} />
                        ) : (
                          <small>Нет записей</small>
                        )}
                      </span>
                      <span className="meal-total">
                        <strong>{format(total.calories, 0)}</strong> <small>ккал</small>
                      </span>
                      <ChevronDown size={17} className="meal-chevron" />
                    </summary>
                    <div className="meal-body">
                      {entries.map((entry) => (
                        <div className="row" key={entry.id}>
                          <div className="row-body">
                            <strong>{entry.nutritionSnapshot.name}</strong>
                            <small>
                              {format(entry.quantity)} {entry.unit} · {format(entry.calories, 0)} ккал
                            </small>
                          </div>
                          <IconButton
                            label={'Изменить ' + entry.nutritionSnapshot.name}
                            onClick={() => setDialog({ kind: 'edit', entry })}
                          >
                            <Pencil size={16} />
                          </IconButton>
                        </div>
                      ))}
                      <div className="actions">
                        <Button onClick={() => setDialog({ kind: 'add', meal })}>
                          <Plus size={15} />
                          Продукт
                        </Button>
                        <Button onClick={() => setDialog({ kind: 'add', meal, templates: true })}>
                          <Utensils size={15} />
                          Шаблон
                        </Button>
                        {entries.length > 0 && (
                          <>
                            <IconButton
                              label="Копировать приём пищи"
                              onClick={() => setDialog({ kind: 'copy', direction: 'out', meal })}
                            >
                              <Copy size={16} />
                            </IconButton>
                            <IconButton
                              label="Сохранить приём пищи как шаблон"
                              onClick={() => setDialog({ kind: 'template', meal, entries })}
                            >
                              <BookmarkPlus size={17} />
                            </IconButton>
                          </>
                        )}
                      </div>
                    </div>
                  </details>
                )
              })}
            <div className="actions">
              <Button onClick={() => setDialog({ kind: 'copy', direction: 'in' })}>
                <Copy size={16} />
                Копировать рацион сюда
              </Button>
              {info.entries.length > 0 && !info.archive && history && (
                <Button onClick={() => setDialog({ kind: 'copy', direction: 'out' })}>
                  Копировать в другой день
                </Button>
              )}
              <Button
                kind={completed ? 'primary' : 'secondary'}
                onClick={() => setDialog({ kind: 'status' })}
              >
                <Check size={17} />
                {completed ? 'День заполнен' : 'Завершить день'}
              </Button>
              {history && (info.entries.length > 0 || info.archive || info.record) && (
                <Button kind="danger" onClick={() => setDialog({ kind: 'clear' })}>
                  <Trash2 size={16} />
                  Очистить день
                </Button>
              )}
            </div>
          </div>
          {extras && <div className="stack-tight">{extras}</div>}
        </div>
      </section>
      {dialog?.kind === 'add' && (
        <AddFood
          date={date}
          initialMeal={dialog.meal}
          initialTab={dialog.templates ? 'templates' : 'all'}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit' && <EntryEditor entry={dialog.entry} onClose={close} />}
      {dialog?.kind === 'copy' && (
        <CopyDialog date={date} meal={dialog.meal} direction={dialog.direction} onClose={close} />
      )}
      {dialog?.kind === 'clear' && (
        <Confirm
          title="Очистить выбранный день?"
          description="Все подробные записи, архивные итоги и статус этого дня будут удалены."
          onClose={close}
          onConfirm={async () => {
            await clearDay(date)
            notify('День очищен')
          }}
        />
      )}
      {dialog?.kind === 'template' && (
        <Modal title="Новый шаблон приёма пищи" onClose={close}>
          <SubmitForm
            save={async (data) => {
              const items = dialog.entries.map((entry) => ({ ...entry, id: crypto.randomUUID() }))
              await db.templates.add(
                schemas.templates.parse({
                  ...stamp(),
                  name: data.get('name'),
                  defaultMealType: dialog.meal,
                  items,
                  isFavorite: false,
                }),
              )
            }}
            saved={() => {
              notify('Шаблон сохранён')
              close()
            }}
          >
            {(busy) => (
              <>
                <Field label="Название">
                  <input name="name" required maxLength={180} />
                </Field>
                <Button kind="primary" type="submit" disabled={busy}>
                  Сохранить
                </Button>
              </>
            )}
          </SubmitForm>
        </Modal>
      )}
      {dialog?.kind === 'status' && (
        <Modal title="Состояние дня" onClose={close}>
          <SubmitForm
            save={async (data) =>
              setCompleted(date, data.has('complete'), String(data.get('notes') ?? '').trim() || undefined)
            }
            saved={() => {
              notify('День обновлён')
              close()
            }}
          >
            {(busy) => (
              <>
                <label className="check-label">
                  <input
                    type="checkbox"
                    name="complete"
                    defaultChecked={completed || (!info.record && !info.archive)}
                  />
                  Дневник полностью заполнен
                </label>
                <Field label="Заметка">
                  <textarea name="notes" defaultValue={info.record?.notes} maxLength={3000} />
                </Field>
                <Button type="submit" kind="primary" disabled={busy}>
                  Сохранить
                </Button>
              </>
            )}
          </SubmitForm>
        </Modal>
      )}
    </>
  )
}

function EntryEditor({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const [removing, setRemoving] = useState(false)
  const { run, busy: copying } = useTask()
  const notify = useNotice()
  if (removing)
    return (
      <Confirm
        title="Удалить запись?"
        description={entry.nutritionSnapshot.name}
        onClose={onClose}
        onConfirm={async () => {
          await db.entries.delete(entry.id)
          notify('Запись удалена', () => db.entries.add(entry))
        }}
      />
    )
  return (
    <Modal title={entry.nutritionSnapshot.name} onClose={onClose}>
      <SubmitForm
        save={(data) =>
          editEntry(entry, decimal(data.get('quantity')), data.get('unit') as Unit, data.get('meal') as Meal)
        }
        saved={() => {
          notify('Запись обновлена')
          onClose()
        }}
      >
        {(busy) => (
          <>
            <div className="form-grid">
              <Field label="Количество">
                <DecimalInput name="quantity" initial={entry.quantity} />
              </Field>
              <Field label="Единица">
                <SelectControl name="unit" defaultValue={entry.unit}>
                  {validUnits(entry.nutritionSnapshot).map((unit) => (
                    <option key={unit}>{unit}</option>
                  ))}
                </SelectControl>
              </Field>
              <Field label="Приём пищи">
                <SelectControl name="meal" defaultValue={entry.mealType}>
                  {mealTypes.map((meal) => (
                    <option value={meal} key={meal}>
                      {meals[meal]}
                    </option>
                  ))}
                </SelectControl>
              </Field>
            </div>
            <div className="actions">
              <Button kind="primary" type="submit" disabled={busy}>
                Сохранить
              </Button>
              <Button
                onClick={() =>
                  void run(
                    () => addItems([entry], entry.date, entry.mealType),
                    () => {
                      notify('Запись скопирована')
                      onClose()
                    },
                  )
                }
                disabled={busy || copying}
              >
                <Copy size={16} />
                Дублировать
              </Button>
              <Button kind="danger" onClick={() => setRemoving(true)} disabled={busy}>
                <Trash2 size={16} />
                Удалить
              </Button>
            </div>
          </>
        )}
      </SubmitForm>
    </Modal>
  )
}
function CopyDialog({
  date,
  meal,
  direction,
  onClose,
}: {
  date: string
  meal?: Meal
  direction: 'in' | 'out'
  onClose: () => void
}) {
  const [other, setOther] = useState(direction === 'in' ? addDays(date, -1) : day())
  const [scope, setScope] = useState<Meal | ''>(meal ?? '')
  const [targetMeal, setTargetMeal] = useState<Meal>(meal ?? 'breakfast')
  const [replace, setReplace] = useState(false)
  const [warning, setWarning] = useState(false)
  const notify = useNotice()
  const source = direction === 'in' ? other : date
  const target = direction === 'in' ? date : other
  const valid = dateSchema.safeParse(other).success
  const hasDestination = useLiveQuery(async () => {
    if (!valid) return false
    if (scope) return !!(await db.entries.where('[date+mealType]').equals([target, targetMeal]).count())
    return !!(
      (await db.entries.where('date').equals(target).count()) ||
      (await db.summaries.get(target)) ||
      (await db.days.get(target))
    )
  }, [target, scope, targetMeal, valid])
  const replaceSelected = replace && !!hasDestination
  async function execute() {
    const count = await copyEntries(
      source,
      target,
      scope ? { from: scope, to: targetMeal } : undefined,
      replaceSelected,
    )
    notify('Скопировано записей: ' + count)
  }
  if (warning)
    return (
      <Confirm
        title="Заменить записи?"
        description={
          scope
            ? 'Подробные записи целевого приёма пищи будут удалены.'
            : 'Подробные записи, архив и статус целевого дня будут заменены.'
        }
        action="Заменить"
        onClose={onClose}
        onConfirm={execute}
      />
    )
  return (
    <Modal title="Копировать рацион" onClose={onClose}>
      <SubmitForm
        save={async () => {
          if (replaceSelected) setWarning(true)
          else await execute()
        }}
        saved={() => {
          if (!replaceSelected) onClose()
        }}
      >
        {(busy) => (
          <>
            <div className="form-grid">
              <Field label={direction === 'in' ? 'Исходная дата' : 'Целевая дата'}>
                <DateControl value={other} onChange={(event) => setOther(event.target.value)} required />
              </Field>
              <Field label="Скопировать">
                <SelectControl
                  value={scope}
                  onChange={(event) => {
                    const value = event.target.value as Meal | ''
                    setScope(value)
                    if (value) setTargetMeal(value)
                  }}
                >
                  {!meal && <option value="">Весь день</option>}
                  {mealTypes.map((key) => (
                    <option value={key} key={key}>
                      {meals[key]}
                    </option>
                  ))}
                </SelectControl>
              </Field>
              {scope && (
                <Field label="В приём пищи">
                  <SelectControl
                    value={targetMeal}
                    onChange={(event) => setTargetMeal(event.target.value as Meal)}
                  >
                    {mealTypes.map((key) => (
                      <option value={key} key={key}>
                        {meals[key]}
                      </option>
                    ))}
                  </SelectControl>
                </Field>
              )}
            </div>
            {hasDestination && (
              <Field label="В целевом дне уже есть записи">
                <SelectControl
                  value={replace ? 'replace' : 'append'}
                  onChange={(event) => setReplace(event.target.value === 'replace')}
                >
                  <option value="append">Добавить к существующим</option>
                  <option value="replace">Заменить выбранные записи</option>
                </SelectControl>
              </Field>
            )}
            <Button kind="primary" type="submit" disabled={busy || !valid || hasDestination === undefined}>
              Копировать
            </Button>
          </>
        )}
      </SubmitForm>
    </Modal>
  )
}
