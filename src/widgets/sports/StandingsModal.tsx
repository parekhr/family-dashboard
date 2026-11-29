import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { ScrollArea } from '../../components/ScrollArea'
import { ArrowLeft } from 'lucide-react'
import { closeButtonClass, tabClass } from '../../components/styles'
import { TeamScheduleView } from './TeamScheduleView'
import { useCachedFetch } from './useCachedFetch'
import { fetchStandings, leagues, type League, type StandingsRow } from './espn'

type StandingsModalProps = {
    league: League
    onClose: () => void
}

// The NBA's cutoffs: the top 6 in each conference go straight to the playoffs, 7–10 play
// in for the last two spots. A line is drawn under 6th and under 10th.
const NBA_CUTOFFS = [6, 10]

// Column widths: rank, logo, then a fixed team column (wide enough for "Timberwolves"),
// and the numbers sharing what's left equally, each centered in its column
const nbaColumns = 'grid-cols-[20px_26px_120px_repeat(6,minmax(0,1fr))]'
const nflColumns = 'grid-cols-[26px_120px_repeat(6,minmax(0,1fr))]'

// The league showing in the widget, one conference per tab. Loaded when it opens and
// remembered for 10 minutes (useCachedFetch: standings only change when a game ends), not polled.
// No favorite stars or tints here: every team is on the list, so they'd add nothing.
// Tapping a team's name swaps the pop-up to that team's remaining games (TeamScheduleView);
// its back arrow returns to the same conference tab.
export function StandingsModal({ league, onClose }: StandingsModalProps) {
    const load = useCachedFetch(`standings:${league}`, () => fetchStandings(league))
    const [tab, setTab] = useState(0)
    const [team, setTeam] = useState<StandingsRow | null>(null)   // whose schedule is open

    const conferences = load.status === 'ready' ? load.data : []
    const conference = conferences[tab]
    const nba = league === 'nba'
    const columns = nba ? nbaColumns : nflColumns

    function header() {
        const cell = 'text-center'
        return (
            <div className={`grid ${columns} h-7 items-center gap-x-1 text-xs font-semibold text-muted`}>
                {nba && <span />}
                <span />
                <span>Team</span>
                <span className={cell}>W</span>
                <span className={cell}>L</span>
                {!nba && <span className={cell}>T</span>}
                <span className={cell}>PCT</span>
                <span className={cell}>{nba ? 'GB' : 'DIV'}</span>
                {nba && <span className={cell}>L10</span>}
                {/* spelled out: "STRK" is ESPN's label, but it reads oddly */}
                <span className={cell}>Streak</span>
            </div>
        )
    }

    function row(team: StandingsRow, index: number) {
        const cutoff = nba && NBA_CUTOFFS.includes(index + 1)
        const cell = 'text-center tabular-nums'
        const streakColor = team.streak?.startsWith('W') ? 'text-primary' : team.streak?.startsWith('L') ? 'text-red-600' : ''
        return (
            <div
                key={team.key}
                className={`grid ${columns} h-10 items-center gap-x-1 text-sm ${cutoff ? 'border-b-2 border-dashed border-muted/50' : 'border-b border-muted/15'}`}
            >
                {nba && <span className="pl-1 text-xs tabular-nums text-muted">{team.seed ?? index + 1}</span>}
                {team.logo ? <img src={team.logo} alt="" className="h-6 w-6 object-contain" /> : <span />}
                {/* the name opens the team's schedule (the only way to it) */}
                <button
                    className="min-w-0 cursor-pointer truncate text-left font-semibold hover:underline"
                    onClick={() => setTeam(team)}
                >
                    {team.name}
                </button>
                <span className={cell}>{team.wins}</span>
                <span className={cell}>{team.losses}</span>
                {!nba && <span className={cell}>{team.ties}</span>}
                <span className={`${cell} text-muted`}>{team.pct}</span>
                <span className={cell}>{nba ? team.gamesBehind : team.division}</span>
                {nba && <span className={cell}>{team.lastTen}</span>}
                <span className={`${cell} font-semibold ${streakColor}`}>{team.streak}</span>
            </div>
        )
    }

    // A team's schedule takes over the pop-up, the same size, with a back arrow
    if (team) {
        return (
            <Modal onClose={onClose} className="flex w-[520px] flex-col">
                <div className="flex items-center gap-2">
                    <button className={closeButtonClass} aria-label="Back to standings" onClick={() => setTeam(null)}>
                        <ArrowLeft size={20} />
                    </button>
                    {team.logo && <img src={team.logo} alt="" className="ml-1 h-9 w-9 object-contain" />}
                    <h3 className="min-w-0 flex-1 truncate font-sports text-[28px] leading-none tracking-wide">{team.name}</h3>
                    <button className={closeButtonClass} aria-label="Close" onClick={onClose}>✕</button>
                </div>
                {/* as tall as the tabs plus the standings list, so going back and forth doesn't resize it */}
                <ScrollArea className="mt-4 h-[556px] pr-1">
                    <TeamScheduleView league={league} teamKey={team.key} />
                </ScrollArea>
            </Modal>
        )
    }

    return (
        <Modal onClose={onClose} className="flex w-[520px] flex-col">
            <div className="flex items-center gap-2">
                <h3 className="flex-1 font-sports text-[28px] leading-none tracking-wide">{leagues[league].label} standings</h3>
                <button className={closeButtonClass} aria-label="Close" onClick={onClose}>✕</button>
            </div>

            {conferences.length > 1 && (
                <div className="mt-4 flex gap-2">
                    {conferences.map((c, i) => (
                        <button key={c.label} className={tabClass(i === tab)} aria-pressed={i === tab} onClick={() => setTab(i)}>
                            {c.label}
                        </button>
                    ))}
                </div>
            )}

            {/* fixed height, so switching conferences doesn't resize the pop-up */}
            <ScrollArea className="mt-3 h-[500px] pr-1">
                {load.status === 'loading' && load.slow && <p className="py-6 text-center text-sm font-semibold text-muted">Loading standings…</p>}
                {load.status === 'error' && <p className="py-6 text-center text-sm font-semibold text-muted">Standings unavailable right now</p>}
                {conference?.groups.map((group, g) => (
                    <div key={group.name ?? g} className={g > 0 ? 'mt-4' : ''}>
                        {group.name && <div className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{group.name}</div>}
                        {header()}
                        {group.rows.map(row)}
                    </div>
                ))}
                {load.status === 'ready' && nba && (
                    <p className="mt-3 text-xs text-muted">Top 6 make the playoffs; 7th to 10th go to the play-in.</p>
                )}
            </ScrollArea>
        </Modal>
    )
}
