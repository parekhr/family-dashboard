import { useEffect, useRef, useState } from 'react'
import { buildPages, registry, type WidgetId } from '../widgets/registry'

type DashboardPagesProps = {
    onWidgets: WidgetId[]   // the widgets that are on, in the household's order
}

const SWIPE_DISTANCE = 80               // px sideways before a drag counts as a swipe
const BACK_TO_FIRST_MS = 60_000         // with no touches for a minute, return to page 1

// The widget area below the header. Widgets that don't fit on one screen go onto more
// pages (see buildPages); swipe sideways or tap the dots to move between them. After a
// minute untouched it slides back to page 1, so the main page is what's on the wall.
export function DashboardPages({ onWidgets }: DashboardPagesProps) {
    const pages = buildPages(onWidgets)
    const [chosenPage, setChosenPage] = useState(0)
    const [touchCount, setTouchCount] = useState(0)   // bumped on every touch, restarting the idle timer
    const dragStart = useRef<{ x: number; y: number } | null>(null)

    // turning widgets off can leave fewer pages than the one that was showing
    const pageShown = Math.min(chosenPage, pages.length - 1)

    useEffect(() => {
        if (pageShown === 0) return
        const timer = setTimeout(() => setChosenPage(0), BACK_TO_FIRST_MS)
        return () => clearTimeout(timer)
    }, [pageShown, touchCount])

    // A drag that starts on something that scrolls sideways itself (the weather's hourly
    // cards, marked data-scrolls-sideways) scrolls that, and doesn't turn the page
    function dragFrom(x: number, y: number, target: EventTarget) {
        setTouchCount(n => n + 1)
        const ownSwipe = target instanceof Element && target.closest('[data-scrolls-sideways]')
        dragStart.current = ownSwipe ? null : { x, y }
    }

    function widgetCell(id: WidgetId) {
        const Component = registry[id].component
        return (
            <div key={id} className="flex-1 flex flex-col min-h-0 min-w-0">
                <Component />
            </div>
        )
    }

    // A mostly sideways drag far enough turns the page; anything else (taps, scrolling a
    // list up and down) is left alone for the widgets
    function dragTo(x: number, y: number) {
        const start = dragStart.current
        dragStart.current = null
        if (!start || pages.length < 2) return
        const dx = x - start.x
        const dy = y - start.y
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return
        setChosenPage(Math.max(0, Math.min(pages.length - 1, pageShown + (dx < 0 ? 1 : -1))))
    }

    // Fingers use touch events: on a touch screen the browser takes over a drag for its own
    // scrolling and cancels the pointer events part-way (which is why swiping first did
    // nothing on the tablet), but touch events still report where the finger lifted.
    // A mouse (testing on a computer) uses pointer events.
    return (
        <div
            className="relative flex-1 min-h-0 overflow-hidden touch-pan-y"
            onTouchStart={e => dragFrom(e.touches[0].clientX, e.touches[0].clientY, e.target)}
            onTouchEnd={e => dragTo(e.changedTouches[0].clientX, e.changedTouches[0].clientY)}
            onPointerDown={e => { if (e.pointerType === 'mouse') dragFrom(e.clientX, e.clientY, e.target) }}
            onPointerUp={e => { if (e.pointerType === 'mouse') dragTo(e.clientX, e.clientY) }}
        >
            {/* every page side by side; sliding the strip shows one at a time */}
            <div
                className="flex h-full transition-transform duration-300 ease-out"
                style={{ transform: `translateX(-${pageShown * 100}%)` }}
            >
                {pages.map((page, index) => (
                    // 16px around the page's edge and the same 16px between widgets
                    <div key={index} className="flex h-full w-full shrink-0 gap-4 p-4" aria-hidden={index !== pageShown}>
                        {page.kind === 'columns' ? (
                            // a tall widget down the left, the rest stacked on the right
                            <>
                                <div className="flex flex-1 min-w-0 flex-col">{widgetCell(page.tall)}</div>
                                {page.stack.length > 0 && (
                                    <div className="flex flex-1 min-w-0 flex-col gap-4">
                                        {page.stack.map(id => {
                                            // a widget that needs a set height gets it; the others share what's left
                                            const height = page.stack.length > 1 ? registry[id].stackHeight : undefined
                                            return (
                                                <div key={id} className={height ? 'flex shrink-0' : 'flex flex-1 min-h-0'} style={height ? { height } : undefined}>
                                                    {widgetCell(id)}
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </>
                        ) : (
                            // Half-width rows stretch to fill the page, with full-width rows at a fixed
                            // height (250px of the page counting their share of the spacing). With no
                            // half-width row on a page, its full-width rows share it.
                            <div className="flex h-full w-full flex-col gap-4">
                                {page.rows.map(row => {
                                    const fixed = registry[row[0]].shape === 'full' && page.rows.some(other => registry[other[0]].shape === 'half')
                                    return (
                                        <div key={row.join('-')} className={fixed ? 'flex h-[218px] gap-4' : 'flex flex-1 min-h-0 gap-4'}>
                                            {row.map(id => widgetCell(id))}
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* page dots, only when there's more than one page: just an indicator of which
                page is showing (swipe to change pages); drawn over the bottom padding so they
                take no room from the widgets */}
            {pages.length > 1 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-1 flex justify-center gap-2" aria-label={`Page ${pageShown + 1} of ${pages.length}`}>
                    {pages.map((_, index) => (
                        <span key={index} className={`h-2 w-2 rounded-full transition-colors ${index === pageShown ? 'bg-primary' : 'bg-muted/40'}`} />
                    ))}
                </div>
            )}
        </div>
    )
}
