import { getTodayISO, toISO } from '../../lib/dates'
import { fetchTeamSchedule, type League, type ScheduledGame } from './espn'
import { useCachedFetch } from './useCachedFetch'

type TeamScheduleViewProps = {
    league: League
    teamKey: string
}

// date, vs / @, opponent logo, opponent, national TV, start time (always in the same spot
// at the right edge, whether or not there's a channel beside it)
const columns = 'grid-cols-[92px_22px_26px_minmax(0,1fr)_auto_64px]'

// "Tonight" (NBA) / "Today" (NFL) for a game today, otherwise "Tue, Dec 1"
function dayText(game: ScheduledGame, league: League): string {
    const date = new Date(game.start)
    if (toISO(date) === getTodayISO()) return league === 'nba' ? 'Tonight' : 'Today'
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function timeText(game: ScheduledGame): string {
    return game.timeSet ? new Date(game.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'TBD'
}

// The rest of one team's season, opened by tapping a team name in the standings: only games
// not played yet. Loaded when it opens, and remembered for 10 minutes (useCachedFetch). The header (back, logo, name) is the Standings
// pop-up's; this is the list under it.
export function TeamScheduleView({ league, teamKey }: TeamScheduleViewProps) {
    const load = useCachedFetch(`schedule:${teamKey}`, () => fetchTeamSchedule(league, teamKey))

    // a quick load shows nothing until the games arrive; only a slow one says so
    if (load.status === 'loading') return load.slow ? <p className="py-6 text-center text-sm font-semibold text-muted">Loading schedule…</p> : null
    if (load.status === 'error') return <p className="py-6 text-center text-sm font-semibold text-muted">Schedule unavailable right now</p>

    const { games, byeWeek } = load.data
    if (games.length === 0) return <p className="py-6 text-center text-sm font-semibold text-muted">No games left this season</p>

    // An NFL bye still ahead gets its own row where it falls, so the weeks don't jump
    // without a reason. (One already past, or this week's, isn't shown.)
    const firstWeek = games[0].week
    const byeAhead = league === 'nfl' && byeWeek !== undefined && firstWeek !== undefined && byeWeek >= firstWeek
    const byeBefore = byeAhead ? games.findIndex(game => (game.week ?? 0) > byeWeek) : -1

    const rowClass = `grid ${columns} min-h-12 items-center gap-x-2 border-b border-muted/15 py-1 text-base`

    return (
        <div className="flex flex-col">
            {games.map((game, index) => {
                const today = dayText(game, league) === 'Tonight' || dayText(game, league) === 'Today'
                return (
                    <div key={game.id}>
                        {index === byeBefore && (
                            <div className={rowClass}>
                                <span className="flex flex-col leading-tight">
                                    <span className="text-xs text-muted">Week {byeWeek}</span>
                                </span>
                                <span className="col-span-5 font-semibold text-muted">Bye</span>
                            </div>
                        )}
                        <div className={rowClass}>
                            <span className="flex flex-col leading-tight">
                                <span className={`text-sm ${today ? 'font-semibold text-ink' : 'text-muted'}`}>{dayText(game, league)}</span>
                                {league === 'nfl' && game.week !== undefined && <span className="text-xs text-muted">Week {game.week}</span>}
                            </span>
                            <span className="text-center text-sm text-muted">{game.home ? 'vs' : '@'}</span>
                            {game.opponent.logo ? <img src={game.opponent.logo} alt="" className="h-6 w-6 object-contain" /> : <span />}
                            <span className="truncate font-semibold">{game.opponent.name}</span>
                            <span className="truncate text-right text-xs font-semibold text-muted">{game.tv}</span>
                            <span className="text-right text-sm font-semibold tabular-nums">{timeText(game)}</span>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
