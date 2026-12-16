import { ChevronDown, Droplet, MapPin, Snowflake, TriangleAlert } from 'lucide-react'
import { useWeatherData } from './useWeatherData'
import { getWeatherIcon } from './weatherIcons'
import { useRef, useState, type PointerEvent } from 'react'
import { useNow } from '../../hooks/useNow'
import { AlertsModal } from './AlertsModal'
import { isAlertActive } from './alertTiming'
import { severityColors } from './alertColors'
import { raisedEdgeClass } from '../../components/styles'
import { getBackgroundKind, WeatherBackground } from './WeatherBackground'
import { useHouseholdData, type Location } from '../../hooks/useHouseholdData'
import { LocationPicker } from './LocationPicker'
import { supabase } from '../../lib/supabaseClient'
import { formatSnow } from './snowAmount'

const timeOfDayTints = {
    Morning: '#FCE4A0',
    Afternoon: '#BEDFF4',
    Evening: '#F4C6B4',
    Night: '#BFC4EA',
}

const iconOutline = 'drop-shadow-[0_0_1px_rgba(0,0,0,0.9)]'

const soonMessages = {
    thunder: 'Chance of storms soon',
    snow: 'Chance of snow soon',
    rain: 'Chance of rain soon',
}

const statusMessages = {
    loading: 'Loading weather…',
    error: "Couldn't load the weather.",
}

function shortCondition(condition: string) {
    return condition.split(' then ')[0].replace('Slight Chance ', '').replace('Chance ', '').replace(' Likely', '')
}

// display only: the 30% / 50% checks still use the exact value
function roundChance(chance: number) {
    return Math.round(chance / 10) * 10
}

// The weather, made to run down the left half of the page (it's a "tall" widget, see
// registry.ts): everything at once, no switching. The location and any alert along the
// top, then now, with quick stats in the corner beside them, then the next 24 hours as cards that scroll sideways, then the week as a
// list that fills the rest of the height.
export function WeatherWidget() {
    const [showAlertsModal, setShowAlertsModal] = useState(false)
    const household = useHouseholdData()
    const [location, setLocation] = useState(household.location)
    const [showLocationPicker, setShowLocationPicker] = useState(false)

    const state = useWeatherData(location)
    const now = useNow()

    // A finger swipe scrolls the hourly cards on its own; a mouse drag doesn't, so this
    // makes dragging with a mouse scroll them too (for using it on a computer)
    const mouseDrag = useRef<{ x: number; scroll: number } | null>(null)
    const mouseDragScroll = {
        onPointerDown(e: PointerEvent<HTMLDivElement>) {
            if (e.pointerType !== 'mouse') return
            mouseDrag.current = { x: e.clientX, scroll: e.currentTarget.scrollLeft }
            e.currentTarget.setPointerCapture(e.pointerId)
        },
        onPointerMove(e: PointerEvent<HTMLDivElement>) {
            if (mouseDrag.current) e.currentTarget.scrollLeft = mouseDrag.current.scroll - (e.clientX - mouseDrag.current.x)
        },
        onPointerUp() { mouseDrag.current = null },
        onPointerCancel() { mouseDrag.current = null },
    }

    // The hourly row fades out at an edge where there are more cards to scroll to, so the
    // cut-off card looks deliberate and hints at a swipe: on the right to start with, on
    // the left once scrolled away from the start, and gone from the right at the end
    const [hourEdges, setHourEdges] = useState({ left: false, right: true })
    function updateHourFade(row: HTMLDivElement) {
        const left = row.scrollLeft > 4
        const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 4
        if (left !== hourEdges.left || right !== hourEdges.right) setHourEdges({ left, right })
    }
    const hourFade = `linear-gradient(to right, ${hourEdges.left ? 'transparent, black 56px' : 'black, black 56px'}, black calc(100% - 72px), ${hourEdges.right ? 'transparent' : 'black'})`

    function handleChooseLocation(place: Location) {
        setLocation(place)
        supabase.from('households')
            .update({
                location_name: place.name,
                latitude: place.latitude,
                longitude: place.longitude,
            })
            .eq('id', household.id)
            .then(({ error }) => { if (error) console.error(error) })
    }

    if (state.status !== 'ready') {
        return (
            <div className="flex flex-1 min-h-0 items-center justify-center rounded-3xl bg-sky text-sm font-semibold text-muted">
                {state.status === 'noLocation' ? (
                    <button
                        className="flex cursor-pointer items-center gap-1.5 rounded-full bg-card px-4 py-2 text-ink shadow-sm hover:brightness-95"
                        onClick={() => setShowLocationPicker(true)}
                    >
                        <MapPin className="h-4 w-4 text-primary" />
                        Set a location to see the weather
                    </button>
                ) : (
                    statusMessages[state.status]
                )}
                {showLocationPicker && (
                    <LocationPicker
                        current={location}
                        onChoose={handleChooseLocation}
                        onClose={() => setShowLocationPicker(false)}
                    />
                )}
            </div>
        )
    }

    const weather = state.data
    const nowIcon = getWeatherIcon(weather.current.condition, weather.current.isDaytime)
    const soonText = `${weather.hours[0].condition} ${weather.hours[1].condition}`.toLowerCase()
    const soonKind = soonText.includes('thunder') ? 'thunder' : soonText.includes('snow') ? 'snow' : 'rain'
    const soonIcon = getWeatherIcon(soonKind, true)
    // "Chance of rain soon" only when it isn't already doing that now (raining with more rain
    // coming says nothing the condition doesn't); a change, like snow coming during rain, still shows
    const nowText = weather.current.condition.toLowerCase()
    const alreadyHappening = soonKind === 'rain' ? /rain|shower|drizzle/.test(nowText) : nowText.includes(soonKind)
    const precipSoon = (weather.hours[0].rainChance >= 30 || weather.hours[1].rainChance >= 30) && !alreadyHappening
    const activeAlerts = weather.alerts.filter(alert => isAlertActive(alert, now))
    const topAlert = activeAlerts[0]
    const { feelsLike, windSpeed } = weather.current
    const stats = [
        { label: 'Feels like', value: `${feelsLike}°` },
        { label: 'Wind', value: windSpeed === 0 ? 'Calm' : `${windSpeed} mph` },
    ]

    // The week's range, so every day's bar is drawn on the same scale (coldest low at the
    // left end, warmest high at the right)
    const weekLow = Math.min(...weather.days.map(day => day.low ?? day.high))
    const weekHigh = Math.max(...weather.days.map(day => day.high))
    const span = Math.max(1, weekHigh - weekLow)

    return (
        <div className="relative flex flex-col flex-1 min-h-0 gap-3 rounded-3xl overflow-hidden px-5 pt-4 pb-3 text-ink bg-sky">
            <WeatherBackground kind={getBackgroundKind(weather.current.condition, weather.hours[0].rainChance)} />

            {showAlertsModal && (
                <AlertsModal
                    onClose={() => setShowAlertsModal(false)}
                    alerts={activeAlerts}
                    now={now}
                />
            )}
            {showLocationPicker && (
                <LocationPicker
                    current={location}
                    onChoose={handleChooseLocation}
                    onClose={() => setShowLocationPicker(false)}
                />
            )}

            {/* The top: a first line across the whole widget with the location (tap to change it)
                on the left and, while there is one, the alert centred; then now (a big icon and
                temperature, with the condition, high / low and any snow or rain coming beside it)
                with the quick stats on its right. */}
            <div className="relative flex shrink-0 flex-col gap-1">
                {/* three columns so the alert sits in the middle of the widget, not just the middle
                    of what's left after the location */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                    <button
                        className="-ml-1.5 flex cursor-pointer items-center gap-1 justify-self-start rounded-full px-1.5 py-0.5 text-sm font-semibold hover:bg-muted/15"
                        onClick={() => setShowLocationPicker(true)}
                    >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="max-w-[160px] truncate">{location?.name}</span>
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
                    </button>
                    {topAlert && (
                        // Only as wide as its name, up to 300px (the most that still leaves it
                        // centred beside the location; a longer one is cut short with "…", and the
                        // full name and its timing are in the details). Raised like the pop-up
                        // buttons, with a warning sign and "Tap for details" ("Tap for all 2 alerts"
                        // when there are more) in a darker shade of the alert colour, so it reads as
                        // something to tap rather than a label.
                        <button
                            className={`flex h-12 min-w-0 max-w-[300px] cursor-pointer flex-col items-center justify-center rounded-2xl px-3.5 hover:brightness-95 ${raisedEdgeClass}`}
                            style={{ backgroundColor: `color-mix(in srgb, ${severityColors[topAlert.severity]} 75%, white)` }}
                            onClick={() => setShowAlertsModal(true)}
                        >
                            <span className="flex max-w-full items-center gap-1.5 text-sm font-bold leading-tight">
                                <TriangleAlert className="h-4 w-4 shrink-0 text-ink/70" />
                                <span className="truncate">{topAlert.title}</span>
                            </span>
                            <span className="text-[11px] font-bold leading-tight" style={{ color: `color-mix(in srgb, ${severityColors[topAlert.severity]} 35%, black)` }}>
                                {activeAlerts.length > 1 ? `Tap for all ${activeAlerts.length} alerts` : 'Tap for details'}
                            </span>
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                        <img src={nowIcon.animated} className={`h-16 w-16 shrink-0 ${nowIcon.outline ? iconOutline : ''}`} alt="" />
                        <span className="text-6xl font-bold leading-none tabular-nums">{weather.current.temperature}°</span>
                        <div className="flex min-w-0 flex-col items-start gap-0.5 leading-tight">
                            {/* trimmed like the hourly cards ("Chance Light Rain" → "Light Rain"), and
                                allowed a second line rather than cut short with "…" */}
                            <span className="line-clamp-2 max-w-full text-lg font-semibold text-primary">{shortCondition(weather.current.condition)}</span>
                            <span className="text-sm font-semibold text-muted">
                                {weather.current.high !== undefined && `H ${weather.current.high}°  `}L {weather.current.low}°
                            </span>
                            {/* how much snow is coming, when there's a real amount; otherwise a
                                heads-up when rain or snow is about to start */}
                            {weather.snowInches ? (
                                <span className="flex max-w-full items-center gap-1 text-sm font-semibold text-sky-600">
                                    <Snowflake className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate"><span className="text-base font-bold">{formatSnow(weather.snowInches)}</span> next 24 hrs</span>
                                </span>
                            ) : precipSoon && (
                                <span className="flex max-w-full items-center gap-1 text-sm font-bold text-sky-600">
                                    <img src={soonIcon.animated} className={`-my-2 -ml-1 h-8 w-8 shrink-0 ${iconOutline}`} alt="" />
                                    <span className="truncate">{soonMessages[soonKind]}</span>
                                </span>
                            )}
                        </div>
                    </div>

                    {/* quick stats: feels like (wind chill / heat index) and wind, on a soft card
                        like the hourly ones so they read as their own block rather than more of now.
                        Only as wide as it needs, leaving the rest to the condition; the wind column
                        has a floor so "Calm" and "30 mph" don't make the row jiggle. */}
                    <div className="grid shrink-0 grid-cols-[auto_minmax(4.5rem,auto)] gap-x-5 rounded-2xl bg-white/55 px-3 py-2.5 shadow-sm">
                        {stats.map(stat => (
                            <div key={stat.label} className="flex min-w-0 flex-col">
                                <span className="text-[11px] font-bold uppercase tracking-wide text-muted">{stat.label}</span>
                                <span className="whitespace-nowrap text-lg font-bold leading-tight tabular-nums">{stat.value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* the next 24 hours: a row of cards that scrolls sideways with a swipe (the swipe
                stays here and doesn't turn the dashboard's page) */}
            <div className="relative flex shrink-0 flex-col gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wide text-muted">Hourly</span>
                <div
                    data-scrolls-sideways
                    className="-mx-5 flex cursor-grab touch-pan-x select-none gap-2 overflow-x-auto px-5 pb-1 active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    style={{ maskImage: hourFade, WebkitMaskImage: hourFade }}
                    onScroll={e => updateHourFade(e.currentTarget)}
                    {...mouseDragScroll}
                >
                    {weather.hours.map(hour => {
                        const icon = getWeatherIcon(hour.condition, hour.isDaytime)
                        const isSnow = hour.condition.toLowerCase().includes('snow')
                        const tint = timeOfDayTints[hour.timeOfDay]
                        return (
                            <div key={hour.label} style={{ backgroundColor: `color-mix(in srgb, ${tint} 30%, white)` }} className="flex w-[86px] shrink-0 flex-col items-center overflow-hidden rounded-2xl pb-2 shadow-sm">
                                <span style={{ backgroundColor: tint }} className="w-full py-1 text-center text-sm font-bold leading-none">
                                    {hour.label}
                                </span>
                                <img src={icon.still} draggable={false} className={`mt-1.5 h-10 w-10 shrink-0 ${icon.outline ? iconOutline : ''}`} alt="" />
                                <span className="w-full truncate px-1 text-center text-xs font-semibold text-muted">{shortCondition(hour.condition)}</span>
                                <span className="text-xl font-bold leading-tight tabular-nums">{hour.temperature}°</span>
                                {/* hidden (but still taking up space) below 10% so the cards stay lined up */}
                                <span className={`flex items-center gap-0.5 text-xs font-semibold leading-none text-sky-600 tabular-nums ${roundChance(hour.rainChance) < 10 ? 'invisible' : ''}`}>
                                    {isSnow ? <Snowflake className="h-3 w-3" /> : <Droplet className="h-3 w-3" fill="currentColor" />}
                                    {roundChance(hour.rainChance)}%
                                </span>
                            </div>
                        )
                    })}
                </div>
            </div>

            {/* the week: one row per day, filling the rest of the height, with the day's low
                and high either side of a bar showing where they sit in the week's range */}
            <div className="relative flex flex-1 min-h-0 flex-col">
                <span className="mb-0.5 text-xs font-bold uppercase tracking-wide text-muted">This week</span>
                {weather.days.map((day, index) => {
                    const icon = getWeatherIcon(day.condition, true)
                    const isSnow = day.condition.toLowerCase().includes('snow')
                    const low = day.low ?? day.high
                    const chance = roundChance(day.rainChance)
                    return (
                        <div key={day.label} className="grid flex-1 min-h-0 grid-cols-[64px_36px_minmax(0,1fr)_40px_120px_40px] items-center gap-2 border-b border-muted/15 last:border-b-0">
                            <span className={`text-base ${index === 0 ? 'font-bold' : 'font-semibold'}`}>{day.label}</span>
                            <img src={icon.still} className={`h-8 w-8 ${icon.outline ? iconOutline : ''}`} alt="" />
                            <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-muted">
                                <span className="truncate">{shortCondition(day.condition)}</span>
                                {chance >= 10 && (
                                    <span className="flex shrink-0 items-center gap-0.5 text-xs text-sky-600 tabular-nums">
                                        {isSnow ? <Snowflake className="h-3 w-3" /> : <Droplet className="h-3 w-3" fill="currentColor" />}
                                        {chance}%
                                    </span>
                                )}
                            </span>
                            <span className="text-right text-base font-semibold text-muted tabular-nums">{day.low !== undefined ? `${day.low}°` : ''}</span>
                            <span className="relative h-1.5 rounded-full bg-muted/20">
                                <span
                                    className="absolute inset-y-0 rounded-full bg-amber-500/80"
                                    style={{ left: `${((low - weekLow) / span) * 100}%`, right: `${((weekHigh - day.high) / span) * 100}%` }}
                                />
                            </span>
                            <span className="text-right text-base font-bold tabular-nums">{day.high}°</span>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
