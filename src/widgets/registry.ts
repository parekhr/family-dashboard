import type React from 'react'
import { CalendarWidget } from './calendar/CalendarWidget'
import { WeatherWidget } from './weather/WeatherWidget'
import { SportsWidget } from './sports/SportsWidget'

// full: a 250px band across the page. half: half the width, sharing a row.
// tall: half the width and the whole page height, with the next half widgets stacked
// beside it (see buildPages)
export type Shape = 'full' | 'half' | 'tall'
export type WidgetId = 'weather' | 'calendar' | 'sports'

// stackHeight: when stacked beside a tall widget, this much of the page's height (the
// rest goes to the widget stacked with it). Without one, stacked widgets share evenly.
export type WidgetDef = { label: string; shape: Shape; component: React.ComponentType; stackHeight?: number }

export const registry: Record<WidgetId, WidgetDef> = {
  weather: { label: 'Weather', shape: 'tall', component: WeatherWidget },
  calendar: { label: 'Calendar', shape: 'half', component: CalendarWidget, stackHeight: 388 },   // a 6-week month needs about 388
  sports: { label: 'Sports', shape: 'half', component: SportsWidget },
}

// A household's widget settings: every widget in the order they arranged them, and which
// ones are off. Keeping off widgets in the order is what stops rows jumping in Settings.
export type WidgetChoices = { order: WidgetId[]; hidden: WidgetId[] }

// Turns the saved lists into something safe to use:
// - ids the app doesn't know (a typo, a widget since removed) are dropped
// - widgets built after the household saved its order are added at the end, off,
//   so a new widget is an opt-in rather than appearing on everyone's screen
export function resolveWidgets(savedOrder: string[], savedHidden: string[]): WidgetChoices {
  const allIds = Object.keys(registry) as WidgetId[]
  const known = savedOrder.filter((id): id is WidgetId => id in registry)
  const added = allIds.filter(id => !known.includes(id))
  const hidden = [...savedHidden.filter((id): id is WidgetId => id in registry), ...added]
  return { order: [...known, ...added], hidden }
}

export function buildRows(
  widgets: WidgetId[],
  registry: Record<WidgetId, WidgetDef>,
): WidgetId[][] {
  const rows: WidgetId[][] = []

  for (const id of widgets) {
    if (registry[id].shape === 'full') {
      rows.push([id])          // full: always a new row of its own
    } else {
      const openRow = rows.find(row => row.length === 1 && registry[row[0]].shape === 'half')

      if (openRow) {
        openRow.push(id)     // join the open row
      } else {
        rows.push([id])      // no open row: start a new one
      }
    }
  }

  return rows
}

// ---- Pages ----
// The screen is 800px; the header takes 80, leaving this much for widget rows per page
export const PAGE_HEIGHT = 720

// The least height a row can have and still look right. A full-width row is a 250px
// band; a half-width row needs about 400 for a month of calendar or a few game cards.
const ROW_MIN_HEIGHT: Record<Exclude<Shape, 'tall'>, number> = { full: 250, half: 400 }

// How many half widgets stack beside a tall one (each gets half the page height)
const STACK_SIZE = 2

// A page is either rows (stretched to fill the screen), or columns: a tall widget down
// the left and up to two half widgets stacked on the right
export type Page =
  | { kind: 'rows'; rows: WidgetId[][] }
  | { kind: 'columns'; tall: WidgetId; stack: WidgetId[] }

// Splits rows into pages, in order: a row that wouldn't fit on the current page starts
// the next one, instead of everything being squeezed
function pagesOfRows(rows: WidgetId[][]): Page[] {
  const pages: Page[] = []
  let page: WidgetId[][] = []
  let used = 0
  for (const row of rows) {
    const height = ROW_MIN_HEIGHT[registry[row[0]].shape as Exclude<Shape, 'tall'>]
    if (page.length > 0 && used + height > PAGE_HEIGHT) {
      pages.push({ kind: 'rows', rows: page })
      page = []
      used = 0
    }
    page.push(row)
    used += height
  }
  if (page.length > 0) pages.push({ kind: 'rows', rows: page })
  return pages
}

// Lays the widgets that are on out into pages, in the household's order. A tall widget
// starts a page of its own and takes the next (up to two) half widgets beside it; the
// widgets before and after it are laid out in rows as usual.
export function buildPages(onWidgets: WidgetId[]): Page[] {
  const pages: Page[] = []
  let pending: WidgetId[] = []   // widgets waiting to be laid out in rows
  const flush = () => {
    pages.push(...pagesOfRows(buildRows(pending, registry)))
    pending = []
  }
  for (let i = 0; i < onWidgets.length; i++) {
    const id = onWidgets[i]
    if (registry[id].shape !== 'tall') {
      pending.push(id)
      continue
    }
    flush()
    const stack: WidgetId[] = []
    while (stack.length < STACK_SIZE && i + 1 < onWidgets.length && registry[onWidgets[i + 1]].shape === 'half') {
      stack.push(onWidgets[++i])
    }
    pages.push({ kind: 'columns', tall: id, stack })
  }
  flush()
  return pages
}

// Every widget on a page, for finding which page a widget is on
export function widgetsOn(page: Page): WidgetId[] {
  return page.kind === 'rows' ? page.rows.flat() : [page.tall, ...page.stack]
}

// Which page (1, 2, ...) each widget that's on lands on, for the note in Settings
export function pageOf(onWidgets: WidgetId[]): Partial<Record<WidgetId, number>> {
  const result: Partial<Record<WidgetId, number>> = {}
  buildPages(onWidgets).forEach((page, index) => {
    for (const id of widgetsOn(page)) result[id] = index + 1
  })
  return result
}
