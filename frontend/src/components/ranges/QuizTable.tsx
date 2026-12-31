import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import type { CSSProperties } from 'react'
import { formatNumber } from '@/utils/ranges'
import { isLimp, seatLabel, tableOrder, type QuizQuestion, type QuizSeat } from '@/utils/training'
import Card from '@/components/replayer/Card'
import './quizTable.css'

/** Deal choreography (ms). Kept in one place so blinds, actions, cards, chips and pot stay in sync.
 *
 *  The animation has two phases:
 *  1. The blinds post: SB 0.5bb and BB 1bb sit on the felt, before anyone acts.
 *  2. After a short beat the actions play out: pills, bets on the felt, cards
 *     re-dealt and chips flying to the pot.
 *
 *  The frames and the felt are mounted once; only the cards re-deal per hand.
 */
const TIMING = {
  /** Frame entrance: the seats settle in, then the blinds post. */
  seatBase: 260,
  /** Phase 1: the blinds post one after the other. */
  blindBase: 350,
  blindStep: 160,
  /** Phase 2 starts after the last blind has landed plus a beat. */
  actionsAt: 1000,
  deckLag: 80,
  pillLag: 180,
  betLag: 260,
  /** Stagger between two seats' pills and bets. */
  seatStep: 110,
  /** Stagger between the chips of one landing stack. */
  chipStep: 80,
  cardBase: 470,
  cardStep: 150,
  flyBase: 860,
  flyStep: 140,
  /** Stagger between the chips of the same flying stack. */
  chipFlyStep: 80,
  flyDuration: 600,
  /** Bets slide into the pot once the last chip has landed. */
  collect: 160,
  potCount: 700,
}

/** Where a seat's bet sits on the felt, below the seat (percentages of the
 *  table container) — the same spot the chips take off from to fly to the pot.
 *  Keyed by position so a seat's blind and its action bet share one spot:
 *  the two piles replace each other instead of stacking on the same felt.
 *  Kept away from the seat frames so the chip pile is never hidden. */
const BET_SPOTS: Record<string, { x: number; y: number }> = {
  BTN: { x: 22, y: 32 },
  SB: { x: 78, y: 32 },
  BB: { x: 78, y: 46 },
}
/** Fallback for any position the layout does not know. */
const BET_SPOT_FALLBACK = { x: 50, y: 40 }
const BET_SPOT_HERO = { x: 50, y: 74 }

function betDigits(bet: number): number {
  return Number.isInteger(bet) ? 0 : 1
}

function useLanguage(): string {
  const { i18n } = useTranslation()
  return i18n.language
}

/** The hero's two cards, dealt from the deck. Reuses the replayer's Card so
 *  the quiz and the replayer share one card design. */
function HeroCards({ cards, delayBase, step }: { cards: [string, string]; delayBase: number; step: number }) {
  const dealFrom = (dx: string): CSSProperties => ({
    '--dx': dx,
    '--dy': '-190px',
    '--spin': dx === '0px' ? '-8deg' : '-16deg',
  } as CSSProperties)
  return (
    <div className="flex justify-center gap-2" style={{ perspective: '520px' }}>
      <Card card={cards[0]} size="lg" className="quiz-card-deal" style={{ animationDelay: `${delayBase}ms`, ...dealFrom('-14px') }} />
      <Card card={cards[1]} size="lg" className="quiz-card-deal" style={{ animationDelay: `${delayBase + step}ms`, ...dealFrom('14px') }} />
    </div>
  )
}

/** A Winamax-style chip: the tilted face over a striped edge slab, so the
 *  chip reads as a 3D object with visible thickness (see quizTable.css). */
function Chip({ size = 'lg' }: { size?: 'sm' | 'lg' }) {
  const dims = size === 'lg' ? 'quiz-chip-lg' : 'quiz-chip-sm'
  return (
    <span className={clsx('quiz-chip-3d', dims)} aria-hidden="true">
      <span className="quiz-chip-edge" />
      <span className="quiz-chip-face" />
    </span>
  )
}

/** Blinds, in big blinds. Mirrors the backend quiz table (crates/core/src/engines/quiz.rs). */
const SMALL_BLIND_BB = 0.5
const BIG_BLIND_BB = 1

/** The blind a seat posts, in big blinds; 0 for every other position. */
function blindOf(position: string): number {
  if (position === 'SB') return SMALL_BLIND_BB
  if (position === 'BB') return BIG_BLIND_BB
  return 0
}

function chipCount(betBb: number): number {
  // Number of chips approximating the bet, like a real stack breakdown.
  const cents = Math.max(0, Math.round(betBb * 100))
  const steps = [500, 200, 100, 50, 25, 10, 5]
  let remaining = cents
  let count = 0
  for (const step of steps) {
    count += Math.floor(remaining / step)
    remaining %= step
    if (count >= 6) break
  }
  return Math.max(1, Math.min(6, count))
}

/** Number of chips that fly together for a given bet size. */
function flyCount(betBb: number): number {
  if (betBb >= 10) return 4
  if (betBb >= 3) return 3
  if (betBb >= 1) return 2
  return 1
}

/** A stack of chips, like the piles on the real tables: the top chip is the
 *  full 3D chip, and the ones below are plain full-width striped bands (not
 *  clipped circles, whose rounded sides would read narrower than the face). */
function ChipPile({ count, baseDelay, className }: { count: number; baseDelay: number; className?: string }) {
  // The edge slab of a chip is ~7px tall (see .quiz-chip-edge in quizTable.css);
  // the bands below the top chip are that tall, so they stack without gaps.
  // The top chip's own slab overflow is reserved by .quiz-chip-pile's
  // padding-bottom (quizTable.css), not by this height.
  const band = 7
  const chipHeight = 26
  return (
    <div
      className={clsx('quiz-chip-pile relative', className)}
      style={{ height: chipHeight + Math.max(0, count - 1) * band } as CSSProperties}
      aria-hidden="true"
    >
      {/* Striped bands below the top chip, first in DOM = bottom of the pile. */}
      {Array.from({ length: count - 1 }, (_, i) => (
        <span
          key={`band-${i}`}
          className={clsx('quiz-chip-in quiz-chip-band absolute', i === 0 && 'quiz-chip-band-bottom')}
          style={{
            animationDelay: `${baseDelay + i * TIMING.chipStep}ms`,
            bottom: i * band,
            left: '50%',
            zIndex: i,
            translate: '-50% 0',
          }}
        />
      ))}
      {/* The full chip on top. Its bottom sits one band-step above the last
          band so the chip's own edge slab overlaps the band below it instead
          of floating above it. */}
      <span
        className="quiz-chip-in absolute inline-flex"
        style={{
          animationDelay: `${baseDelay + (count - 1) * TIMING.chipStep}ms`,
          bottom: (count - 2) * band,
          left: '50%',
          zIndex: count,
          translate: '-50% 0',
        }}
      >
        <Chip />
      </span>
    </div>
  )
}

/** The chips resting in the centre once every flying chip has landed. */
function PotChips({ betBb, delay }: { betBb: number; delay: number }) {
  const count = Math.min(6, Math.max(1, chipCount(betBb)))
  return <ChipPile count={count} baseDelay={delay} />
}

/** One chip flying from its seat to the centre pot, staggered by the caller. */
function FlyingChip({ from, delay }: { from: { x: number; y: number }; delay: number }) {
  // Travel in container units: the felt is a query container, so a chip always
  // covers the right distance whatever the window width is.
  return (
    <div
      className="quiz-chip-fly pointer-events-none absolute z-20"
      style={
        {
          left: `${from.x}%`,
          top: `${from.y}%`,
          '--dx': `${50 - from.x}cqw`,
          '--dy': `${50 - from.y}cqh`,
          animationDelay: `${delay}ms`,
        } as CSSProperties
      }
    >
      <Chip />
    </div>
  )
}

/** Animated pot value (rAF count-up); jumps straight to the target for reduced motion. */
function usePotCountUp(target: number, delay: number) {
  const [value, setValue] = useState(0)

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setValue(target)
      return
    }

    let raf = 0
    let started: number | null = null
    const timeout = window.setTimeout(() => {
      const step = (ts: number) => {
        if (started === null) started = ts
        const progress = Math.min(1, (ts - started) / TIMING.potCount)
        const eased = 1 - Math.pow(1 - progress, 3)
        setValue(target * eased)
        if (progress < 1) raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    }, delay)

    return () => {
      window.clearTimeout(timeout)
      cancelAnimationFrame(raf)
    }
  }, [target, delay])

  return value
}

/** The pill of a seat's last action, in the replayer's action-bubble colours. */
function ActionPill({ seat, question, delay }: { seat: QuizSeat; question: QuizQuestion; delay: number }) {
  const { t } = useTranslation()
  const language = useLanguage()
  if (!seat.action) return null
  const size = `${formatNumber(seat.betBb, language, betDigits(seat.betBb))} bb`
  let text: string
  let color = 'bg-primary-600 border-primary-500/40 text-white'
  if (seat.action === 'fold') {
    text = t('ranges.training.table.fold')
    color = 'bg-gray-500/95 border-gray-500/40 text-white'
  } else if (seat.action === 'call') {
    text = `${isLimp(question.table.seats, seat) ? t('ranges.training.table.limp') : t('ranges.training.table.call')} ${size}`
  } else if (seat.action === 'raise') {
    text = `${t('ranges.training.table.raise')} ${size}`
    color = 'bg-primary-500 border-primary-400/40 text-onprimary'
  } else {
    text = `${t('ranges.training.table.allin')} ${size}`
    color = 'bg-deviation/95 border-deviation/40 text-dark-500'
  }

  return (
    <span
      className={clsx(
        'quiz-pill-in mt-1.5 inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold shadow-md',
        color,
      )}
      style={{ animationDelay: `${delay}ms` }}
    >
      {text}
    </span>
  )
}

/** The small white dealer disc, next to the button holder's seat. */
function DealerButton({ className }: { className?: string }) {
  return (
    <span
      className={clsx(
        'quiz-btn-in inline-flex h-5 w-5 items-center justify-center rounded-full bg-gray-200 font-mono text-[10px] font-extrabold leading-none text-dark-500 shadow-[0_2px_4px_rgba(0,0,0,0.5)]',
        className,
      )}
      title="Dealer"
    >
      D
    </span>
  )
}

/** A bet on the felt: a stack of chips labelled with its size, like a real
 *  table's bet spot — outside the player's frame, next to their seat. */
function FeltBet({ betBb, delay, align, language }: { betBb: number; delay: number; align: 'center' | 'left' | 'right'; language: string }) {
  return (
    <div
      className={clsx(
        'quiz-chip-in flex flex-col',
        align === 'left' ? 'items-start' : align === 'right' ? 'items-end' : 'items-center',
      )}
      style={{ animationDelay: `${delay}ms` }}
      aria-hidden="true"
    >
      {/* The margin reserves the space of the chip's own edge slab, which
          overflows the pile box; the tilt makes the visual overflow larger
          than the 8px translate, so the margin is generous. */}
      <ChipPile count={chipCount(betBb)} baseDelay={delay} className="mb-4" />
      <span className="font-mono text-[12px] font-bold text-deviation drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
        {formatNumber(betBb, language, betDigits(betBb))} bb
      </span>
    </div>
  )
}

/** Two face-down cards above the seat, dealt right at the start of the hand.
 *  The quiz never reveals the opponent's hand, so the backs are generic.
 *  The fold toss is driven by the seat wrapper's state (see OpponentSeat). */
function SeatCards() {
  return (
    <div className="quiz-seat-cards" aria-hidden="true">
      <Card hidden size="seat" />
      <Card hidden size="seat" />
    </div>
  )
}

/** A seat in the replayer's style: cards on top, then the name and stack as
 *  plain text (no frame), and the action as a floating bubble.
 *
 *  The fold is driven by a state machine on the seat itself: after the action
 *  beat the wrapper enters `quiz-folding` state, and a CSS selector throws the
 *  two card backs towards the pot; once the toss ends, the name fades out.
 *  The seat stays mounted between hands (no remount), so `handId` resets the
 *  fold state — otherwise a second folded hand would keep `folding = true`
 *  and its CSS animation would never replay. */
function OpponentSeat({
  seat,
  question,
  dealIndex,
  handId,
}: {
  seat: QuizSeat
  question: QuizQuestion
  dealIndex: number
  handId: number
}) {
  const language = useLanguage()
  const folded = seat.action === 'fold'
  const foldDelay = TIMING.actionsAt + TIMING.betLag + dealIndex * TIMING.seatStep
  const [folding, setFolding] = useState(false)
  const [dimmed, setDimmed] = useState(false)

  useEffect(() => {
    // Always restart from a clean state on every hand, even the same fold.
    setFolding(false)
    setDimmed(false)
    if (!folded) return
    const toss = window.setTimeout(() => setFolding(true), foldDelay)
    const dim = window.setTimeout(() => setDimmed(true), foldDelay + 620)
    return () => {
      window.clearTimeout(toss)
      window.clearTimeout(dim)
    }
  }, [folded, foldDelay, handId])

  return (
    <div
      className={clsx('quiz-seat-in flex w-[150px] flex-col items-center', folded && 'quiz-seat-fold')}
      style={
        {
          animationDelay: `${TIMING.seatBase + dealIndex * TIMING.seatStep}ms`,
          ...(folded
            ? {
              '--toss-x': dealIndex === 0 ? '120px' : '-120px',
              '--toss-y': '90px',
              '--toss-spin': dealIndex === 0 ? '38deg' : '-38deg',
            }
            : null),
        } as CSSProperties
      }
      data-folding={folding ? 'true' : undefined}
    >
      <SeatCards />
      <div className={clsx('flex w-full flex-col items-center', dimmed && 'opacity-55 transition-opacity duration-500')}>
        <div className="mt-1 flex items-baseline justify-center gap-1.5 text-[13px]">
          <span className="flex items-center gap-1.5 font-semibold text-gray-100">
            {seatLabel(seat.position, question.opponent, false)}
            {seat.position === 'BTN' && <DealerButton />}
          </span>
          <span className="font-mono text-gray-400">{formatNumber(seat.stackBb, language, 1)} bb</span>
        </div>
        <ActionPill seat={seat} question={question} delay={TIMING.actionsAt + TIMING.pillLag + dealIndex * TIMING.seatStep} />
      </div>
    </div>
  )
}

/** The table of a quiz question: the opponents' actions, the pot and the hero's cards. */
export default function QuizTable({ question }: { question: QuizQuestion }) {
  const { t } = useTranslation()
  const language = useLanguage()
  const opponents = tableOrder(question.table.seats, question.format)
  const hero = question.table.seats.find((s) => s.isHero)

  // Where each bet sits on the felt: keyed by position, so a seat's blind and
  // its action bet share one spot and the piles never stack on each other.
  // The bet chip takes off from this spot towards the pot.
  const betSpots = useMemo(() => {
    const spots = new Map<string, { x: number; y: number }>()
    for (const seat of question.table.seats) {
      spots.set(seat.position, seat.isHero ? BET_SPOT_HERO : BET_SPOTS[seat.position] ?? BET_SPOT_FALLBACK)
    }
    return spots
  }, [question.table.seats])

  const flights = question.table.seats
    .filter((s) => s.action && s.betBb - blindOf(s.position) > 0.001)
    .map((seat) => ({ seat, from: betSpots.get(seat.position) ?? BET_SPOT_HERO }))
  // The pot opens once the very last chip of the last group has landed.
  const lastFlyDelay = flights.reduce(
    (latest, { seat }, k) => Math.max(latest, k * TIMING.flyStep + (flyCount(seat.betBb - blindOf(seat.position)) - 1) * TIMING.chipFlyStep),
    0,
  )
  const potReadyAt = TIMING.actionsAt + TIMING.flyBase + lastFlyDelay + TIMING.flyDuration + TIMING.collect
  const potValue = usePotCountUp(question.table.potBb, potReadyAt)

  // Replay the choreography whenever the hand itself changes. Only the flying
  // chips, the pot and the cards are keyed on it: the felt and the frames stay.
  const handKey = [
    question.scenarioId,
    question.spotId,
    question.handClass,
    question.cards.join(''),
    question.table.potBb,
    question.handId ?? '',
    question.table.seats.map((s) => `${s.position}:${s.stackBb}:${s.action ?? '-'}:${s.betBb}`).join('|'),
  ].join('-')
  const handId = useRef(0)
  const lastHandKey = useRef<string | null>(null)
  if (lastHandKey.current !== handKey) {
    lastHandKey.current = handKey
    handId.current += 1
  }

  // The blinds post in seat order before the actions of phase 2.
  const blindIndexByPosition = useMemo(() => {
    const order = question.table.seats.filter((s) => blindOf(s.position) > 0)
    return new Map(order.map((s, i) => [s.position, i]))
  }, [question.table.seats])

  return (
    <div
      className="quiz-table relative h-[430px] w-full overflow-hidden"
      role="img"
      aria-label={t('ranges.training.table.label', { name: question.name })}
    >
      {/* The felt and the frames mount once; only the per-hand layer below replays. */}
      <div className="quiz-felt flex flex-col items-center justify-center absolute inset-0">
        <div className="quiz-felt-line" aria-hidden="true" />
      </div>

      <div className="quiz-spotlight" aria-hidden="true" />

      {/* The deck the cards are dealt from. */}
      <div className="quiz-deck" aria-hidden="true">
        <span className="quiz-deck-card" />
        <span className="quiz-deck-card" />
        <span className="quiz-deck-card" />
      </div>

      {/* Light under the pot as the bets land. */}
      <div key={`glow-${handId.current}`} className="quiz-pot-glow" style={{ animationDelay: `${potReadyAt}ms` }} aria-hidden="true" />

      {/* Pot, fixed at the centre of the felt. Chips above the value. */}
      <div
        key={`pot-${handId.current}`}
        className="quiz-pot-pop absolute z-10 flex flex-col items-center"
        style={{ animationDelay: `${potReadyAt}ms` }}
      >
        <PotChips betBb={question.table.potBb} delay={potReadyAt + TIMING.collect} />
        <span className="mt-1.5 text-xs text-gray-400">{t('ranges.training.table.pot')}</span>
        <span className="font-mono text-[22px] font-bold text-gray-100">
          {formatNumber(potValue, language, betDigits(question.table.potBb))} bb
        </span>
      </div>

      {/* Chips flying from each acting seat to the pot, in small staggered groups. */}
      <div key={`fly-${handId.current}`}>
        {flights.map(({ seat, from }, k) =>
          Array.from({ length: flyCount(seat.betBb - blindOf(seat.position)) }, (_, i) => (
            <FlyingChip
              key={`fly-${seat.position}-${i}`}
              from={from}
              delay={TIMING.actionsAt + TIMING.flyBase + k * TIMING.flyStep + i * TIMING.chipFlyStep}
            />
          )),
        )}
      </div>

      {/* Phase 1: the blinds, on the felt next to each seat, before anyone acts. */}
      {question.table.seats.map((seat) => {
        const blind = blindOf(seat.position)
        if (blind <= 0) return null
        const spot = betSpots.get(seat.position)
        if (!spot) return null
        const align = seat.isHero ? 'center' : spot.x < 50 ? 'left' : 'right'
        return (
          <div
            key={`blind-${handId.current}-${seat.position}`}
            className="pointer-events-none absolute z-10"
            style={{ left: `${spot.x}%`, top: `${spot.y}%`, translate: '-50% 0' }}
          >
            <FeltBet betBb={blind} delay={TIMING.blindBase + (blindIndexByPosition.get(seat.position) ?? 0) * TIMING.blindStep} align={align} language={language} />
          </div>
        )
      })}

      {/* Phase 2: the action bets, on the same spots, once the players have acted. */}
      {question.table.seats.map((seat) => {
        const acted = seat.action !== null && seat.betBb - blindOf(seat.position) > 0.001
        if (!acted) return null
        const spot = betSpots.get(seat.position)
        if (!spot) return null
        const dealIndex = seat.isHero ? opponents.length : opponents.findIndex((o) => o.position === seat.position)
        const align = seat.isHero ? 'center' : spot.x < 50 ? 'left' : 'right'
        return (
          <div
            key={`bet-${handId.current}-${seat.position}`}
            className="pointer-events-none absolute z-10"
            style={{ left: `${spot.x}%`, top: `${spot.y}%`, translate: '-50% 0' }}
          >
            <FeltBet betBb={seat.betBb} delay={TIMING.actionsAt + TIMING.betLag + dealIndex * TIMING.seatStep} align={align} language={language} />
          </div>
        )
      })}

      {opponents[0] && (
        <div className="absolute left-[2%] top-[3%]">
          <OpponentSeat seat={opponents[0]} question={question} dealIndex={0} handId={handId.current} />
        </div>
      )}
      {opponents[1] && (
        <div className="absolute right-[2%] top-[3%]">
          <OpponentSeat seat={opponents[1]} question={question} dealIndex={1} handId={handId.current} />
        </div>
      )}
      {hero && (
        <div className="quiz-seat-hero absolute bottom-[1%] left-1/2 flex w-[240px] -translate-x-1/2 flex-col items-center">
          {/* Only the cards re-deal on a new hand. */}
          <div key={`cards-${handId.current}`}>
            <HeroCards cards={question.cards} delayBase={TIMING.actionsAt + TIMING.cardBase} step={TIMING.cardStep} />
          </div>
          <div className={clsx('mt-1.5 flex items-baseline justify-center gap-1.5 text-[13px]')}>
            <span className={clsx('flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold', !hero.action ? 'quiz-seat-pulse bg-primary-500/15 text-gray-100' : 'text-gray-100')}>
              {t('ranges.training.table.you')} · {hero.position}
              {hero.position === 'BTN' && <DealerButton />}
            </span>
            <span className="font-mono text-gray-400">{formatNumber(hero.stackBb, language, 1)} bb</span>
          </div>
        </div>
      )}
    </div>
  )
}