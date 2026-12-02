import { SelectControl, DateControl } from '../../components/controls'
import { useState } from 'react'
import { ChevronRight, Database, Palette, Target, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Button,
  DecimalInput,
  Field,
  Heading,
  Loading,
  SubmitForm,
  useNotice,
  useTask,
} from '../../components/ui'
import { NutritionInline } from '../../components/nutrition'
import { db } from '../../database/db'
import { dateLabel, day } from '../../domain/dates'
import { defaultGoal, nutrientKeys, nutrientNames, purposeOptions, schemas, themes } from '../../domain/model'
import type { Theme } from '../../domain/model'
import { decimal, format, goalOn } from '../../domain/nutrition'
import { nutritionFields } from '../../services/catalog'
import { saveGoal } from '../../services/diary'

const labels: Record<Theme, string> = {
  'dark-mint': 'Dark Mint',
  'dark-blue': 'Dark Blue',
  'dark-violet': 'Dark Violet',
  'light-mint': 'Light Mint',
  'soft-blue': 'Soft Blue',
  'light-violet': 'Light Violet',
}
export default function Settings() {
  const settings = useLiveQuery(() => db.settings.get('user'))
  const goals = useLiveQuery(() => db.goals.orderBy('effectiveDate').toArray())
  const [effective, setEffective] = useState(day)
  const { run, busy } = useTask()
  const notify = useNotice()
  if (!settings || !goals) return <Loading />
  const target = goalOn(effective || day(), goals)
  const saveProfile = async (form: FormData) => {
    const row = schemas.settings.parse({
      ...settings,
      heightCm: decimal(form.get('height')),
      age: decimal(form.get('age'), true),
      initialWeightKg: decimal(form.get('initial')),
      targetWeightKg: decimal(form.get('target'), true),
      nutritionGoalType: form.get('purpose'),
    })
    const { heightCm, age, initialWeightKg, targetWeightKg, nutritionGoalType } = row
    await db.settings.update('user', { heightCm, age, initialWeightKg, targetWeightKg, nutritionGoalType })
  }
  return (
    <>
      <Heading title="Настройки" description="Профиль, цели питания и оформление" />
      <div className="stack">
        <Link to="/settings/storage" className="card panel row">
          <span className="tile">
            <Database size={20} />
          </span>
          <span className="row-body">
            <strong>Хранилище и данные</strong>
            <small>Резервные копии, экспорт и управление историей</small>
          </span>
          <ChevronRight size={19} />
        </Link>
        <section className="card panel stack">
          <div className="actions">
            <span className="tile">
              <Palette size={20} />
            </span>
            <div>
              <h2>Внешний вид</h2>
              <small>Цветовая палитра и системный режим</small>
            </div>
          </div>
          <label className="check-label">
            <input
              type="checkbox"
              checked={settings.themeMode === 'system'}
              disabled={busy}
              onChange={(event) => {
                const themeMode = event.target.checked ? 'system' : 'manual'
                void run(() => db.settings.update('user', { themeMode }))
              }}
            />
            Следовать системному оформлению
          </label>
          <div className="theme-grid">
            {themes.map((theme) => (
              <button
                key={theme}
                className={'theme-preview theme-' + theme}
                type="button"
                aria-pressed={theme === settings.theme}
                disabled={busy}
                onClick={() => void run(() => db.settings.update('user', { theme }))}
              >
                <span>
                  <i />
                  <i />
                  <i />
                </span>
                <strong>{labels[theme]}</strong>
                <small>{theme === settings.theme ? 'Выбрано' : 'Применить'}</small>
              </button>
            ))}
          </div>
        </section>
        <section className="card panel stack">
          <div className="actions">
            <span className="tile">
              <UserRound size={20} />
            </span>
            <h2>Профиль</h2>
          </div>
          <SubmitForm
            key={JSON.stringify([
              settings.heightCm,
              settings.age,
              settings.initialWeightKg,
              settings.targetWeightKg,
              settings.nutritionGoalType,
            ])}
            save={saveProfile}
            saved={() => notify('Профиль сохранён')}
          >
            {(pending) => (
              <>
                <div className="form-grid">
                  <Field label="Рост, см">
                    <DecimalInput name="height" initial={settings.heightCm} />
                  </Field>
                  <Field label="Возраст">
                    <DecimalInput name="age" initial={settings.age} required={false} />
                  </Field>
                  <Field label="Начальный вес, кг">
                    <DecimalInput name="initial" initial={settings.initialWeightKg} />
                  </Field>
                  <Field label="Желаемый вес, кг">
                    <DecimalInput name="target" initial={settings.targetWeightKg} required={false} />
                  </Field>
                  <Field label="Цель питания">
                    <SelectControl name="purpose" defaultValue={settings.nutritionGoalType}>
                      {purposeOptions.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </SelectControl>
                  </Field>
                </div>
                <div className="actions">
                  <Button type="submit" kind="primary" disabled={pending}>
                    Сохранить профиль
                  </Button>
                </div>
              </>
            )}
          </SubmitForm>
        </section>
        <section className="card panel stack">
          <div className="actions">
            <span className="tile">
              <Target size={20} />
            </span>
            <div>
              <h2>Суточные цели</h2>
              <small>Личные ориентиры для дневника</small>
            </div>
          </div>
          <div className="form-grid">
            <Field label="Вступают в силу">
              <DateControl
                value={effective}
                min={day()}
                onChange={(event) => setEffective(event.target.value)}
              />
            </Field>
          </div>
          <GoalForm
            key={JSON.stringify([effective, ...nutrientKeys.map((key) => target[key])])}
            date={effective}
            target={target}
          />
          <h3>История целей</h3>
          {goals.length ? (
            <div className="list-box">
              {[...goals].reverse().map((goal) => (
                <div className="row" key={goal.id}>
                  <span className="row-body">
                    <strong>
                      {goal.effectiveDate === '0001-01-01'
                        ? 'Начальные ориентиры'
                        : dateLabel(goal.effectiveDate)}
                    </strong>
                    <NutritionInline value={goal} />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted text-sm">Используются начальные ориентиры Nourix.</p>
          )}
        </section>
      </div>
    </>
  )
}
function GoalForm({ date, target }: { date: string; target: typeof defaultGoal }) {
  const notify = useNotice()
  const [values, setValues] = useState(
    () =>
      Object.fromEntries(nutrientKeys.map((key) => [key, String(target[key])])) as Record<
        keyof typeof target,
        string
      >,
  )
  let energy: number | undefined
  let difference: number | undefined
  try {
    energy = decimal(values.protein) * 4 + decimal(values.fat) * 9 + decimal(values.carbs) * 4
    difference = Math.abs(energy - decimal(values.calories))
  } catch {
    /* Incomplete values. */
  }
  return (
    <SubmitForm
      save={async (data) => {
        if (!date || date < day()) throw new Error('Укажите сегодняшнюю или более позднюю дату.')
        await saveGoal(date, nutritionFields(data, decimal))
      }}
      saved={() => notify('Цели сохранены')}
    >
      {(pending) => (
        <>
          <div className="form-grid">
            {nutrientKeys.map((key) => (
              <Field label={nutrientNames[key] + (key === 'calories' ? ', ккал' : ', г')} key={key}>
                <input
                  name={key}
                  value={values[key]}
                  onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                  inputMode="decimal"
                  required
                />
              </Field>
            ))}
          </div>
          {energy !== undefined && (
            <p className={(difference ?? 0) >= Math.max(100, energy * 0.1) ? 'notice warning' : 'notice'}>
              По БЖУ получается {format(energy, 0)} ккал.
              {(difference ?? 0) >= Math.max(100, energy * 0.1) &&
                ' Это заметно отличается от указанной калорийности.'}
            </p>
          )}
          <div className="actions">
            <Button type="submit" kind="primary" disabled={pending || !date}>
              Сохранить цели
            </Button>
          </div>
        </>
      )}
    </SubmitForm>
  )
}
