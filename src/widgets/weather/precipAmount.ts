// How much snow or rain NWS expects in the next 24 hours, from its "gridpoint" data (the
// raw numbers its forecast is built from). Each value covers a stretch of time written
// like "2026-12-04T18:00:00+00:00/PT6H" (6 hours from 18:00 UTC), in millimetres.

type GridLayer = { uom?: string; values: { validTime: string; value: number | null }[] }
export type GridData = { properties: { snowfallAmount?: GridLayer; quantitativePrecipitation?: GridLayer } }

export type PrecipAmount = { kind: 'snow' | 'rain'; inches: number }

const SNOW_AT_LEAST = 0.5   // inches of snow before it's worth showing
const RAIN_AT_LEAST = 0.1   // inches of rain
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

// Snow if there's a real amount of it coming, otherwise rain if there is; nothing for a
// trace. Rain is only shown when there's no snow at all, since the rain total also counts
// snow (melted) and would overstate a day of light snow.
export function precipNext24Hours(grid: GridData | undefined, now: Date): PrecipAmount | undefined {
    if (!grid) return undefined
    const from = now.getTime()
    const to = from + 24 * HOUR
    const snow = totalInches(grid.properties.snowfallAmount, from, to)
    if (snow >= SNOW_AT_LEAST) return { kind: 'snow', inches: snow }
    if (snow >= 0.1) return undefined
    const rain = totalInches(grid.properties.quantitativePrecipitation, from, to)
    if (rain >= RAIN_AT_LEAST) return { kind: 'rain', inches: rain }
    return undefined
}

// Spelled out so it reads at a glance: snow in whole inches ("1 inch", "14 inches"), or
// feet to the half foot from 2 feet up ("2½ feet"); rain to a tenth ("0.4 inches")
export function formatAmount({ kind, inches }: PrecipAmount): string {
    if (kind === 'snow' && inches >= 24) {
        const halves = Math.round(inches / 6)
        return `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''} feet`
    }
    const amount = kind === 'snow' ? Math.round(inches) : Number(inches.toFixed(1))
    return `${amount} ${amount === 1 ? 'inch' : 'inches'}`
}
