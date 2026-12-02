import { defaultGoal, defaultSettings, now, stamp } from '../domain/model'
import type { Product, Row } from '../domain/model'
import type { NourixDatabase } from './db'

const catalogue = [
  'Мясо и птица',
  'Рыба и морепродукты',
  'Яйца',
  'Молочные продукты',
  'Крупы и макароны',
  'Овощи',
  'Фрукты и ягоды',
  'Орехи и семена',
  'Масла и жиры',
  'Напитки',
  'Соусы и приправы',
  'Хлебобулочные изделия',
  'Сладости',
  'Прочее',
]
const foods: [
  string,
  number,
  Product['state'],
  number,
  number,
  number,
  number,
  Product['baseUnit']?,
  number?,
  number?,
][] = [
  ['Яйцо куриное', 2, 'Сырой', 143, 12.6, 9.5, 0.7, 'г', 50, 50],
  ['Куриное филе сырое', 0, 'Сырой', 113, 23.6, 1.9, 0.4, 'г', 150],
  ['Куриное филе приготовленное', 0, 'Приготовленный', 165, 31, 3.6, 0, 'г', 150],
  ['Рис длиннозёрный пропаренный сухой', 4, 'Сухой', 350, 7, 1, 78, 'г', 70],
  ['Макароны сухие', 4, 'Сухой', 350, 12, 1.5, 72, 'г', 100],
  ['Гречневая крупа сухая', 4, 'Сухой', 343, 13.3, 3.4, 71.5, 'г', 70],
  ['Овсяные хлопья', 4, 'Сухой', 370, 13, 7, 63, 'г', 50],
  ['Сыр', 3, 'Готовый к употреблению', 350, 25, 27, 1, 'г', 30],
  ['Творог 5%', 3, 'Готовый к употреблению', 121, 17, 5, 1.8, 'г', 150],
  ['Мягкий творог', 3, 'Готовый к употреблению', 80, 10, 3, 3, 'г', 150],
  ['Молоко 1,5%', 3, 'Готовый к употреблению', 44, 3, 1.5, 4.7, 'мл', 100],
  ['Помидор', 5, 'Сырой', 18, 0.9, 0.2, 3.9, 'г', 100],
  ['Огурец', 5, 'Сырой', 15, 0.7, 0.1, 3.6, 'г', 100],
  ['Болгарский перец', 5, 'Сырой', 27, 1, 0.3, 6, 'г', 100],
  ['Замороженная овощная смесь', 5, 'Сырой', 55, 3, 0.5, 10, 'г', 150],
  ['Банан', 6, 'Сырой', 89, 1.1, 0.3, 22.8, 'г', 100, 120],
  ['Яблоко', 6, 'Сырой', 52, 0.3, 0.2, 13.8, 'г', 100, 150],
  ['Тунец в собственном соку', 1, 'Готовый к употреблению', 116, 25.5, 0.8, 0, 'г', 100],
  ['Скумбрия в томатном соусе', 1, 'Готовый к употреблению', 185, 15, 12, 4],
  ['Сардины консервированные', 1, 'Готовый к употреблению', 185, 23, 10, 0],
  ['Горбуша консервированная', 1, 'Готовый к употреблению', 138, 21, 6, 0],
  ['Минтай', 1, 'Сырой', 72, 16, 0.9, 0],
  ['Соевый соус', 10, 'Готовый к употреблению', 53, 8, 0.6, 5, 'мл', 15],
  ['Растительное масло', 8, 'Готовый к употреблению', 899, 0, 99.9, 0, 'г', 10],
  ['Сахар', 12, 'Сухой', 400, 0, 0, 100, 'г', 5],
  ['Кофе', 9, 'Приготовленный', 2, 0.1, 0, 0, 'мл', 150],
]
export const shoppingNames = [
  'Мясо и рыба',
  'Яйца и молочные продукты',
  'Крупы и макароны',
  'Овощи',
  'Фрукты',
  'Замороженные продукты',
  'Консервы',
  'Масла, соусы и специи',
  'Напитки',
  'Прочее',
]
const shopping: [string, number, string, number][] = [
  ['Куриное филе', 2.5, 'кг', 0],
  ['Тунец в собственном соку', 1, 'банка', 6],
  ['Скумбрия в томатном соусе', 1, 'банка', 6],
  ['Яйца С0', 21, 'шт.', 1],
  ['Молоко 1,5%', 1.5, 'л', 1],
  ['Сыр', 210, 'г', 1],
  ['Мягкий творог', 1.05, 'кг', 1],
  ['Рис длиннозёрный пропаренный', 700, 'г', 2],
  ['Макароны', 700, 'г', 2],
  ['Овсяные хлопья', 350, 'г', 2],
  ['Помидоры', 2, 'кг', 3],
  ['Огурцы', 2, 'кг', 3],
  ['Болгарский перец', 500, 'г', 3],
  ['Бананы', 7, 'шт.', 4],
  ['Яблоки', 7, 'шт.', 4],
  ['Растительное масло', 1, 'бутылка', 7],
  ['Соевый соус', 1, 'бутылка', 7],
  ['Замороженная овощная смесь', 1, 'упаковка', 5],
]
export async function seedDatabase(db: NourixDatabase) {
  const categories = catalogue.map((name) => ({ id: crypto.randomUUID(), name, createdAt: now() }))
  await db.categories.bulkAdd(categories)
  await db.products.bulkAdd(
    foods.map(
      ([
        name,
        category,
        state,
        calories,
        protein,
        fat,
        carbs,
        baseUnit = 'г',
        defaultPortion,
        pieceWeightGrams,
      ]) => ({
        ...stamp(),
        name,
        categoryId: categories[category].id,
        state,
        baseUnit,
        defaultPortion,
        pieceWeightGrams,
        per100: { calories, protein, fat, carbs },
        isReference: true,
        isArchived: false,
        isFavorite: false,
      }),
    ),
  )
  await db.goals.add({
    ...defaultGoal,
    id: crypto.randomUUID(),
    effectiveDate: '0001-01-01',
    createdAt: now(),
  })
  await db.settings.add(defaultSettings())
  await db.shoppingCategories.bulkAdd(
    shoppingNames.map((name, sortOrder) => ({ id: crypto.randomUUID(), name, sortOrder })),
  )
  await db.shoppingSettings.add({
    id: 'shopping',
    checkedItemsDisplayMode: 'in-place',
    templateInitialized: false,
  })
}
export function starterShopping(categories: Row<'shoppingCategories'>[]): Row<'shoppingTemplates'>[] {
  return shopping.map(([name, quantity, unit, category], sortOrder) => ({
    id: crypto.randomUUID(),
    name,
    quantity,
    unit,
    sortOrder,
    categoryId: categories[category].id,
  }))
}
