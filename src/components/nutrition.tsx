import { Beef, Droplet, Flame, Wheat } from 'lucide-react'
import { nutrientKeys, nutrientNames } from '../domain/model'
import type { Nutrition } from '../domain/model'
import { format } from '../domain/nutrition'
import { Progress } from './ui'

export const macroIcons = { calories: Flame, protein: Beef, fat: Droplet, carbs: Wheat }
export function NutritionInline({ value, calories = true }: { value: Nutrition; calories?: boolean }) {
  return (
    <span className="inline-meta">
      {nutrientKeys
        .filter((key) => calories || key !== 'calories')
        .map((key) => (
          <span className={'tone-' + key} key={key} title={nutrientNames[key]}>
            <b>
              {key === 'calories' ? format(value[key], 0) : nutrientNames[key][0] + ' ' + format(value[key])}
            </b>
            {key === 'calories' ? 'ккал' : 'г'}
          </span>
        ))}
    </span>
  )
}
export function NutritionCards({ totals, targets }: { totals: Nutrition; targets: Nutrition }) {
  const fraction = targets.calories ? totals.calories / targets.calories : totals.calories ? 1 : 0
  const left = targets.calories - totals.calories
  return (
    <div className="daily-grid">
      <section className="card energy" aria-label="Калории за день">
        <div className="energy-top">
          <span className="tile">
            <Flame size={20} />
          </span>
          <div>
            <h2>Калории за день</h2>
            <small>Дневная цель</small>
          </div>
        </div>
        <div className="energy-body">
          <div
            className="energy-ring"
            role="progressbar"
            aria-label="Прогресс по калориям"
            aria-valuenow={Math.round(Math.min(100, fraction * 100))}
            aria-valuetext={Math.round(fraction * 100) + '%'}
          >
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r="74" fill="none" stroke="var(--ring-track)" strokeWidth="12" />
              <circle
                cx="90"
                cy="90"
                r="60"
                fill="none"
                stroke="var(--line)"
                strokeWidth="1"
                strokeDasharray="2 5"
              />
              {fraction > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r="74"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  pathLength="100"
                  strokeDasharray={Math.min(100, fraction * 100) + ' 100'}
                  transform="rotate(-90 90 90)"
                />
              )}
            </svg>
            <div className="ring-value">
              <strong data-testid="calories-total">{format(totals.calories, 0)}</strong>
              <small>ккал употреблено</small>
            </div>
          </div>
          <div className="energy-stat">
            <div>
              <small>Цель</small>
              <strong>
                {format(targets.calories, 0)} <small>ккал</small>
              </strong>
            </div>
            <div>
              <small>{left < 0 ? 'Выше цели' : 'Осталось'}</small>
              <strong>
                {format(Math.abs(left), 0)} <small>ккал</small>
              </strong>
            </div>
          </div>
        </div>
      </section>
      <section className="card macro-panel" aria-label="Макронутриенты">
        <h2>Макронутриенты</h2>
        {nutrientKeys.slice(1).map((key) => {
          const Icon = macroIcons[key]
          const remaining = targets[key] - totals[key]
          return (
            <div className={'macro tone-' + key} key={key}>
              <div className="macro-label">
                <Icon size={16} />
                {nutrientNames[key]}
              </div>
              <div className="macro-line">
                <strong>
                  {format(totals[key])} / {format(targets[key])} г
                </strong>
                <small>
                  {remaining < 0 ? 'Сверх ' : 'Осталось '}
                  {format(Math.abs(remaining))} г
                </small>
              </div>
              <Progress
                tone={key}
                value={targets[key] ? (totals[key] / targets[key]) * 100 : totals[key] ? 100 : 0}
                label={nutrientNames[key]}
              />
            </div>
          )
        })}
      </section>
    </div>
  )
}
