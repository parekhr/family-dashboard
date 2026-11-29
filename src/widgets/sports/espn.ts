// Reading ESPN's public scoreboard and team data.
// These feeds are what espn.com itself uses; they're free and need no key, but they're
// unofficial, so they could change without notice. Everything that knows their shape lives
// in this file, so if ESPN changes something only this file (and the Sports widget) breaks.

export type League = 'nba' | 'nfl'

export const leagues: Record<League, { label: string; path: string }> = {
    nba: { label: 'NBA', path: 'basketball/nba' },
    nfl: { label: 'NFL', path: 'football/nfl' },
}

const BASE = 'https://site.api.espn.com/apis/site/v2/sports'

// ---- What the app uses ----

export type GameTeam = {
    key: string            // 'nba:2': league + ESPN team id, the same key favorites use
    abbr: string
    name: string           // nickname, e.g. "Celtics"
    logo?: string
    score?: number
    periods: number[]      // points per quarter (plus overtimes), only once the game has started
    winner: boolean
    record?: string        // overall record, "12-6" (NFL "8-2-1" with a tie); ESPN updates it once a game is final
}

export type Game = {
    id: string
    start: string                      // ISO date-time
    state: 'pre' | 'in' | 'post'
    detail: string                     // ESPN's short status, e.g. "2:31 - 4th", "Final/OT", "Postponed"
    period: number                     // current quarter while live
    broadcast?: string                 // TV channel(s), when ESPN lists them
    away: GameTeam
    home: GameTeam
}

// An NFL week (or a playoff round); the NFL tab steps through these instead of days
export type NflWeek = { seasonType: number; week: number; label: string; detail?: string; start?: string; end?: string }

export type Scoreboard = {
    games: Game[]
    // NFL only: every week of the season and which one this scoreboard is
    weeks?: NflWeek[]
    weekIndex?: number
    year?: number
}

export type TeamInfo = {
    key: string
    name: string           // nickname
    fullName: string       // "Boston Celtics": sorting A–Z by this puts them in city order
    logo?: string
    division: string
}

// ---- The parts of ESPN's JSON we read ----

type RawTeam = { id: string; abbreviation: string; shortDisplayName: string; displayName?: string; logo?: string; logos?: { href: string; rel?: string[] }[] }
type RawCompetitor = { homeAway: 'home' | 'away'; score?: string; winner?: boolean; linescores?: { value: number }[]; records?: { type: string; summary: string }[]; team: RawTeam }
type RawEvent = {
    id: string
    date: string
    status: { period: number; type: { state: 'pre' | 'in' | 'post'; shortDetail: string } }
    competitions: { competitors: RawCompetitor[]; broadcast?: string }[]
}
type RawCalendar = { label: string; value: string; entries?: { label: string; value: string; detail?: string; startDate?: string; endDate?: string }[] }
type RawScoreboard = {
    events?: RawEvent[]
    leagues?: { calendar?: RawCalendar[] | string[] }[]
    season?: { type: number; year: number }
    week?: { number: number }
}
type RawGroups = { groups?: { children?: { name: string; teams?: RawTeam[] }[] }[] }

function toGameTeam(league: League, raw: RawCompetitor, started: boolean): GameTeam {
    return {
        key: `${league}:${raw.team.id}`,
        abbr: raw.team.abbreviation,
        name: raw.team.shortDisplayName,
        logo: raw.team.logo,
        score: started && raw.score !== undefined ? Number(raw.score) : undefined,
        periods: started ? (raw.linescores ?? []).map(line => line.value) : [],
        winner: raw.winner === true,
        record: raw.records?.find(record => record.type === 'total')?.summary,
    }
}

function toGame(league: League, raw: RawEvent): Game | null {
    const competition = raw.competitions[0]
    const away = competition?.competitors.find(c => c.homeAway === 'away')
    const home = competition?.competitors.find(c => c.homeAway === 'home')
    if (!away || !home) return null
    const state = raw.status.type.state
    const started = state !== 'pre'
    return {
        id: raw.id,
        start: raw.date,
        state,
        detail: raw.status.type.shortDetail,
        period: raw.status.period,
        broadcast: competition.broadcast?.trim() || undefined,
        away: toGameTeam(league, away, started),
        home: toGameTeam(league, home, started),
    }
}

// The NFL's preseason, regular season and playoffs as one list of weeks
function toWeeks(calendar: RawCalendar[]): NflWeek[] {
    return calendar
        .filter(part => ['1', '2', '3'].includes(part.value))
        .flatMap(part => (part.entries ?? []).map(entry => ({
            seasonType: Number(part.value),
            week: Number(entry.value),
            label: part.value === '1' ? `Preseason ${entry.label}` : entry.label,
            detail: entry.detail,
            start: entry.startDate,
            end: entry.endDate,
        })))
}

// `query` is the part after "?", e.g. "dates=20261123" or "seasontype=2&week=12&dates=2026";
// empty means ESPN's current day (NBA) or week (NFL)
export async function fetchScoreboard(league: League, query: string): Promise<Scoreboard> {
    const response = await fetch(`${BASE}/${leagues[league].path}/scoreboard${query ? `?${query}` : ''}`)
    if (!response.ok) throw new Error(`ESPN scoreboard: ${response.status}`)
    const raw: RawScoreboard = await response.json()

    const games = (raw.events ?? []).map(event => toGame(league, event)).filter((game): game is Game => game !== null)
    if (league !== 'nfl') return { games }

    const calendar = raw.leagues?.[0]?.calendar
    const weeks = Array.isArray(calendar) && typeof calendar[0] === 'object' ? toWeeks(calendar as RawCalendar[]) : []
    const weekIndex = weeks.findIndex(week => week.seasonType === raw.season?.type && week.week === raw.week?.number)
    return { games, weeks, weekIndex: weekIndex === -1 ? undefined : weekIndex, year: raw.season?.year }
}

export async function fetchTeams(league: League): Promise<TeamInfo[]> {
    const response = await fetch(`${BASE}/${leagues[league].path}/groups`)
    if (!response.ok) throw new Error(`ESPN teams: ${response.status}`)
    const raw: RawGroups = await response.json()
    return (raw.groups ?? []).flatMap(conference => (conference.children ?? []).flatMap(division =>
        (division.teams ?? []).map(team => ({
            key: `${league}:${team.id}`,
            name: team.shortDisplayName,
            fullName: team.displayName ?? team.shortDisplayName,
            logo: team.logos?.find(logo => logo.rel?.includes('default'))?.href ?? team.logos?.[0]?.href,
            division: division.name,
        }))
    ))
}

// ---- Standings ----
// A separate feed (apis/v2, not apis/site/v2). The NBA comes split East / West; the NFL,
// with level=3, as AFC / NFC, each split into its four divisions. ESPN doesn't sort the
// teams, so they're sorted here by playoff seed (for the NFL that's the conference seed,
// which also puts each division in order: its winner holds a top-4 seed).

export type StandingsRow = {
    key: string            // 'nba:2', the same key favorites use
    name: string
    abbr: string
    logo?: string
    seed?: number
    wins: string
    losses: string
    ties?: string          // NFL
    pct: string            // ".750"
    gamesBehind?: string   // NBA: "1.5", or "-" for the leader
    lastTen?: string       // NBA: "7-3" (the NFL feed has no last-ten)
    division?: string      // NFL: record against its own division, "2-1"
    streak?: string        // "W1", "L3"
}

export type StandingsGroup = { name?: string; rows: StandingsRow[] }        // a division (NFL), or the whole conference (NBA)
export type StandingsConference = { label: string; groups: StandingsGroup[] } // "East" / "AFC"

type RawStat = { type: string; displayValue: string; value?: number }
type RawStandingsNode = {
    name: string
    abbreviation?: string
    children?: RawStandingsNode[]
    standings?: { entries: { team: RawTeam; stats: RawStat[] }[] }
}

function toStandingsRows(league: League, node: RawStandingsNode): StandingsRow[] {
    const rows = (node.standings?.entries ?? []).map(entry => {
        const stat = (type: string) => entry.stats.find(s => s.type === type)?.displayValue
        const seed = entry.stats.find(s => s.type === 'playoffseed')?.value
        return {
            key: `${league}:${entry.team.id}`,
            name: entry.team.shortDisplayName,
            abbr: entry.team.abbreviation,
            logo: entry.team.logos?.[0]?.href,
            seed,
            wins: stat('wins') ?? '0',
            losses: stat('losses') ?? '0',
            ties: league === 'nfl' ? stat('ties') : undefined,
            pct: stat('winpercent') ?? '',
            gamesBehind: league === 'nba' ? stat('gamesbehind') : undefined,
            lastTen: stat('lasttengames'),
            division: league === 'nfl' ? stat('divisionrecord') : undefined,
            streak: stat('streak'),
        }
    })
    return rows.sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99))
}

export async function fetchStandings(league: League): Promise<StandingsConference[]> {
    const level = league === 'nfl' ? '?level=3' : ''
    const response = await fetch(`https://site.api.espn.com/apis/v2/sports/${leagues[league].path}/standings${level}`)
    if (!response.ok) throw new Error(`ESPN standings: ${response.status}`)
    const raw: { children?: RawStandingsNode[] } = await response.json()
    return (raw.children ?? []).map(conference => ({
        // "East" / "West" for the NBA, "AFC" / "NFC" for the NFL
        label: conference.abbreviation ?? conference.name,
        groups: conference.children?.length
            ? conference.children.map(division => ({ name: division.name, rows: toStandingsRows(league, division) }))
            : [{ rows: toStandingsRows(league, conference) }],
    }))
}

// ---- One team's schedule ----
// apis/site/v2/.../teams/{id}/schedule: the team's whole regular season. Only games not
// played yet are kept (a live game stays until it's final). TV is national channels only
// (market "National"); local ones like a team's regional network are left out.

export type ScheduledGame = {
    id: string
    start: string           // ISO date-time
    timeSet: boolean        // false = ESPN has the date but not the time yet ("TBD")
    home: boolean           // true = this team is at home ("vs"), false = away ("@")
    opponent: { name: string; abbr: string; logo?: string }
    tv?: string             // national channels, "ESPN" or "ESPN, ABC"
    week?: number           // NFL
}

export type TeamSchedule = { games: ScheduledGame[]; byeWeek?: number }

type RawScheduleEvent = {
    id: string
    date: string
    week?: { number: number }
    competitions: {
        timeValid?: boolean
        status: { type: { state: 'pre' | 'in' | 'post' } }
        broadcasts?: { market?: { type?: string }; media?: { shortName?: string } }[]
        competitors: { homeAway: 'home' | 'away'; team: RawTeam }[]
    }[]
}

export async function fetchTeamSchedule(league: League, teamKey: string): Promise<TeamSchedule> {
    const teamId = teamKey.split(':')[1]
    const response = await fetch(`${BASE}/${leagues[league].path}/teams/${teamId}/schedule`)
    if (!response.ok) throw new Error(`ESPN schedule: ${response.status}`)
    const raw: { events?: RawScheduleEvent[]; byeWeek?: number } = await response.json()

    const games = (raw.events ?? []).flatMap((event): ScheduledGame[] => {
        const competition = event.competitions[0]
        if (!competition || competition.status.type.state === 'post') return []
        const us = competition.competitors.find(c => c.team.id === teamId)
        const them = competition.competitors.find(c => c.team.id !== teamId)
        if (!us || !them) return []
        const national = (competition.broadcasts ?? [])
            .filter(b => b.market?.type === 'National' && b.media?.shortName)
            .map(b => b.media!.shortName!)
        return [{
            id: event.id,
            start: event.date,
            timeSet: competition.timeValid !== false,
            home: us.homeAway === 'home',
            opponent: {
                name: them.team.shortDisplayName,
                abbr: them.team.abbreviation,
                logo: them.team.logos?.[0]?.href ?? them.team.logo,
            },
            tv: national.length ? [...new Set(national)].join(', ') : undefined,
            week: event.week?.number,
        }]
    })
    games.sort((a, b) => a.start.localeCompare(b.start))
    return { games, byeWeek: raw.byeWeek }
}
