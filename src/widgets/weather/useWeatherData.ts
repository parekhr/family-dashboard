import hourlyMock from './mock/forecastHourly.json'
import forecastMock from './mock/forecast.json'
import alertsMock from './mock/alertsSevere.json'
import { useEffect, useState } from 'react'
import { type Location } from '../../hooks/useHouseholdData'
import { getTodayISO, toISO } from '../../lib/dates'
import { precipNext24Hours, type GridData, type PrecipAmount } from './precipAmount'

type ForecastResponse = typeof forecastMock
type HourlyResponse = typeof hourlyMock
type AlertsResponse = typeof alertsMock

export type WeatherState =
    | { status: 'loading' }
    | { status: 'noLocation' }
    | { status: 'error' }
    | { status: 'ready'; data: WeatherData }

export type TimeOfDay = 'Morning' | 'Afternoon' | 'Evening' | 'Night'

export type CurrentWeather = {
    temperature: number
    condition: string
    high?: number
    low: number
    isDaytime: boolean
    feelsLike: number
    windSpeed: number        // mph
    humidity?: number        // %
}

export type DayForecast = {
    label: string
    high: number
    low?: number
    condition: string
    rainChance: number
}

export type HourForecast = {
    label: string
    temperature: number
    condition: string
    rainChance: number
    timeOfDay: TimeOfDay
    isDaytime: boolean
}

export type WeatherAlert = {
    title: string
    severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown'
    description: string
    start: string
    end?: string
    expires: string
    instruction?: string
}

export type WeatherData = {
    current: CurrentWeather
    days: DayForecast[]
    hours: HourForecast[]
    alerts: WeatherAlert[]
    precip?: PrecipAmount   // snow or rain expected in the next 24 hours, if there's a real amount
}

const severityRank = {
    Extreme: 4,
    Severe: 3,
    Moderate: 2,
    Minor: 1,
    Unknown: 0,
}

function getTimeOfDay(hour: number): TimeOfDay {
    if (hour >= 5 && hour < 12) return 'Morning'
    if (hour >= 12 && hour < 17) return 'Afternoon'
    if (hour >= 17 && hour < 21) return 'Evening'
    return 'Night'
}

async function fetchJson(url: string) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`NWS request failed (${response.status})`)
    return response.json()
}

async function fetchWeather(latitude: number, longitude: number) {
    const point = `${latitude},${longitude}`
    const points = await fetchJson(`https://api.weather.gov/points/${point}`)

    // the gridpoint data is only for the snow / rain amounts, so if it fails the rest of
    // the weather still shows, just without an amount
    const [forecast, forecastHourly, alerts, grid] = await Promise.all([
        fetchJson(points.properties.forecast),
        fetchJson(points.properties.forecastHourly),
        fetchJson(`https://api.weather.gov/alerts/active?point=${point}`),
        fetchJson(points.properties.forecastGridData).catch(() => undefined) as Promise<GridData | undefined>,
    ])

    return { forecast, forecastHourly, alerts, grid }
}

// Around 6 PM NWS drops today's daytime period ("This Afternoon") from its forecast, so
// today's high disappears for the evening. Whenever the forecast does include it, it's saved
// on this tablet with the date and place; later the same day it's read back from here.
// Browser storage can be unavailable (private mode), so failures just mean no high.
const HIGH_KEY = 'familyDashboard.todaysHigh'

function rememberTodaysHigh(place: string, high: number | undefined): number | undefined {
    const today = getTodayISO()
    try {
        if (high !== undefined) {
            localStorage.setItem(HIGH_KEY, JSON.stringify({ date: today, place, high }))
            return high
        }
        const saved = JSON.parse(localStorage.getItem(HIGH_KEY) ?? 'null')
        return saved?.date === today && saved.place === place && typeof saved.high === 'number' ? saved.high : undefined
    } catch {
        return high
    }
}

// What it feels like outside, using the National Weather Service's own formulas: wind chill
// when it's 50° or colder with some wind, the heat index when it's 80° or warmer, and
// otherwise just the temperature
function getFeelsLike(temperature: number, windSpeed: number, humidity: number | undefined): number {
    if (temperature <= 50 && windSpeed > 3) {
        const wind = windSpeed ** 0.16
        return Math.round(35.74 + 0.6215 * temperature - 35.75 * wind + 0.4275 * temperature * wind)
    }
    if (temperature >= 80 && humidity !== undefined) {
        const t = temperature
        const rh = humidity
        return Math.round(-42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t
            - 0.05481717 * rh * rh + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh)
    }
    return temperature
}

function buildWeatherData(forecast: ForecastResponse, forecastHourly: HourlyResponse, alerts: AlertsResponse, grid: GridData | undefined, place: string): WeatherData {
    const isToday = (time: string) => toISO(new Date(time)) === getTodayISO()
    // NWS updates the hourly forecast about once an hour and caches it, so the first
    // periods can already be over (the 10 AM period at 11:08); skip those
    const allHours = forecastHourly.properties.periods
    const upcomingHours = allHours.filter(period => new Date(period.endTime) > new Date())
    const hourly = upcomingHours.length > 0 ? upcomingHours : allHours
    const now = hourly[0]
    const periods = forecast.properties.periods
    // the hourly forecast gives wind as "16 mph" (sometimes "10 to 15 mph"; the first number is used)
    const windSpeed = Number(now.windSpeed.match(/\d+/)?.[0] ?? 0)
    const humidity = now.relativeHumidity?.value ?? undefined

    return {
        current: {
            temperature: now.temperature,
            condition: now.shortForecast,
            high: rememberTodaysHigh(place, periods.find(period => period.isDaytime && isToday(period.startTime))?.temperature),
            low: periods.find(period => !period.isDaytime)?.temperature ?? now.temperature,
            isDaytime: now.isDaytime,
            feelsLike: getFeelsLike(now.temperature, windSpeed, humidity),
            windSpeed,
            humidity,
        },
        days: periods.filter(period => period.isDaytime).map((period) => {
            const date = new Date(period.startTime)
            const label = isToday(period.startTime) ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' })
            const night = periods.find(p => p.number === period.number + 1)
            return {
                label,
                high: period.temperature,
                low: night?.temperature,
                condition: period.shortForecast,
                rainChance: period.probabilityOfPrecipitation.value ?? 0,
            }
        }),
        hours: hourly.slice(0, 24).map(period => {
            const hour = Number(period.startTime.slice(11, 13))
            const hour12 = hour % 12 || 12
            const ampm = hour >= 12 ? 'PM' : 'AM'
            return {
                label: `${hour12} ${ampm}`,
                temperature: period.temperature,
                condition: period.shortForecast,
                rainChance: period.probabilityOfPrecipitation.value ?? 0,
                timeOfDay: getTimeOfDay(hour),
                isDaytime: period.isDaytime,
            }
        }),
        alerts: alerts.features.map(feature => {
            return {
                title: feature.properties.event,
                severity: feature.properties.severity as WeatherAlert['severity'],
                description: feature.properties.description,
                start: feature.properties.onset,
                end: feature.properties.ends ?? undefined,
                expires: feature.properties.expires,
                instruction: feature.properties.instruction ?? undefined,
            }
        }).sort((a, b) => severityRank[b.severity] - severityRank[a.severity]),
        precip: precipNext24Hours(grid, new Date()),
    }
}

export function useWeatherData(location: Location | undefined): WeatherState {
    const [state, setState] = useState<WeatherState>({ status: 'loading' })

    useEffect(() => {
        if (!location) return
        const { latitude, longitude } = location

        function load() {
            fetchWeather(latitude, longitude)
                .then(raw => setState({ status: 'ready', data: buildWeatherData(raw.forecast, raw.forecastHourly, raw.alerts, raw.grid, `${latitude},${longitude}`) }))
                .catch(() => setState(previous => previous.status === 'ready' ? previous : { status: 'error' }))
        }

        function loadIfVisible() {
            if (document.visibilityState === 'visible') load()
        }

        load()
        const timer = setInterval(load, 10 * 60_000)
        document.addEventListener('visibilitychange', loadIfVisible)

        return () => {
            clearInterval(timer)
            document.removeEventListener('visibilitychange', loadIfVisible)
        }
    }, [location])

    if (!location) return { status: 'noLocation' }
    return state
}

