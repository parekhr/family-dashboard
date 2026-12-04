// Sunrise and sunset for a place and day, worked out from its latitude and longitude
// (weather.gov doesn't send them). This is the standard "almanac" sunrise equation, good
// to within a minute or two, which is plenty for a wall clock.

const toRadians = (degrees: number) => degrees * Math.PI / 180
const toDegrees = (radians: number) => radians * 180 / Math.PI
const wrap = (value: number, max: number) => ((value % max) + max) % max

// The moment the sun rises (or sets) on the given local calendar day, or undefined if it
// doesn't that day (only near the poles)
function sunEvent(day: Date, latitude: number, longitude: number, rising: boolean): Date | undefined {
    const dayOfYear = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(day.getFullYear(), 0, 0)) / 86_400_000)
    const lngHour = longitude / 15
    const t = dayOfYear + ((rising ? 6 : 18) - lngHour) / 24

    // where the sun is along its yearly path
    const meanAnomaly = 0.9856 * t - 3.289
    const trueLongitude = wrap(meanAnomaly + 1.916 * Math.sin(toRadians(meanAnomaly)) + 0.020 * Math.sin(toRadians(2 * meanAnomaly)) + 282.634, 360)
    let rightAscension = wrap(toDegrees(Math.atan(0.91764 * Math.tan(toRadians(trueLongitude)))), 360)
    rightAscension = (rightAscension + Math.floor(trueLongitude / 90) * 90 - Math.floor(rightAscension / 90) * 90) / 15
    const sinDeclination = 0.39782 * Math.sin(toRadians(trueLongitude))
    const cosDeclination = Math.cos(Math.asin(sinDeclination))

    // the hour angle when its top edge crosses the horizon (90.833° allows for the air bending the light)
    const cosHourAngle = (Math.cos(toRadians(90.833)) - sinDeclination * Math.sin(toRadians(latitude))) / (cosDeclination * Math.cos(toRadians(latitude)))
    if (cosHourAngle > 1 || cosHourAngle < -1) return undefined
    const hourAngle = (rising ? 360 - toDegrees(Math.acos(cosHourAngle)) : toDegrees(Math.acos(cosHourAngle))) / 15

    const localMeanTime = hourAngle + rightAscension - 0.06571 * t - 6.622
    const utcHours = wrap(localMeanTime - lngHour, 24)

    // The answer is a time of day in UTC; pin it to the day around this place's own noon
    // (in the western US, sunset is after midnight UTC, so it belongs to the next UTC day)
    const noonUTC = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12) - lngHour * 3_600_000
    let time = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) + utcHours * 3_600_000
    while (time < noonUTC - 12 * 3_600_000) time += 86_400_000
    while (time > noonUTC + 12 * 3_600_000) time -= 86_400_000
    return new Date(time)
}

// The next sunrise or sunset after now: sunrise before dawn, sunset during the day, and
// tomorrow's sunrise once it's dark
export function nextSunEvent(now: Date, latitude: number, longitude: number): { kind: 'Sunrise' | 'Sunset'; time: Date } | undefined {
    const sunrise = sunEvent(now, latitude, longitude, true)
    const sunset = sunEvent(now, latitude, longitude, false)
    if (sunrise && now < sunrise) return { kind: 'Sunrise', time: sunrise }
    if (sunset && now < sunset) return { kind: 'Sunset', time: sunset }
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const nextSunrise = sunEvent(tomorrow, latitude, longitude, true)
    return nextSunrise ? { kind: 'Sunrise', time: nextSunrise } : undefined
}
