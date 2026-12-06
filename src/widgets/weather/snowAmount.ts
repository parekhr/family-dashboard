// How much snow NWS expects in the next 24 hours, from its "gridpoint" data (the raw
// numbers its forecast is built from). Each value covers a stretch of time written like
// "2026-12-04T18:00:00+00:00/PT6H" (6 hours from 18:00 UTC), in millimetres.

type GridLayer = { uom?: string; values: { validTime: string; value: number | null }[] }
export type GridData = { properties: { snowfallAmount?: GridLayer } }

const SNOW_AT_LEAST = 0.5   // inches of snow before it's worth showing
const HOUR = 3_600_000

// "PT6H" → 6 hours, "P1DT12H" → 36 hours, in milliseconds
function durationMs(duration: string): number {
    const match = duration.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/)
    if (!match) return 0
    const [, days, hours, minutes] = match.map(part => Number(part ?? 0))
    return ((days * 24 + hours) * 60 + minutes) * 60_000
}

// The total over [from, to], counting a stretch that only partly overlaps it in
// proportion (half of a 6-hour total if 3 of its hours are in the window)
function totalInches(layer: GridLayer | undefined, from: number, to: number): number {
    if (!layer) return 0
    const toInches = (layer.uom ?? 'wmoUnit:mm').endsWith(':m') ? 1000 / 25.4 : 1 / 25.4
    let total = 0
    for (const { validTime, value } of layer.values) {
        if (!value) continue
        const [startText, duration] = validTime.split('/')
        const start = new Date(startText).getTime()
        const end = start + durationMs(duration)
        const overlap = Math.min(end, to) - Math.max(start, from)
        if (overlap > 0 && end > start) total += value * (overlap / (end - start))
    }
    return total * toInches
}

// Inches of snow coming in the next 24 hours, or undefined for none or just a dusting
export function snowNext24Hours(grid: GridData | undefined, now: Date): number | undefined {
    if (!grid) return undefined
    const from = now.getTime()
    const snow = totalInches(grid.properties.snowfallAmount, from, from + 24 * HOUR)
    return snow >= SNOW_AT_LEAST ? snow : undefined
}

// Spelled out so it reads at a glance: whole inches ("1 inch", "14 inches"), or feet to
// the half foot from 2 feet up ("2½ feet")
export function formatSnow(inches: number): string {
    if (inches >= 24) {
        const halves = Math.round(inches / 6)
        return `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''} feet`
    }
    const amount = Math.round(inches)
    return `${amount} ${amount === 1 ? 'inch' : 'inches'}`
}
