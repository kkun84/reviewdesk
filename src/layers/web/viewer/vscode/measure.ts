import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Measure } from "./state.ts"

const RangeSpec = Schema.Struct({
  key: Schema.String,
  startLine: Schema.Int,
  startCharacter: Schema.Int,
  endLine: Schema.Int,
  endCharacter: Schema.Int
})

type RangeSpec = typeof RangeSpec.Type

interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

const OUTLINE_PADDING = 2

const SCROLL_SETTLE = 100

const textNodes = (element: Element): ReadonlyArray<Text> => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const nodes: Array<Text> = []

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) nodes.push(node)
  }

  return nodes
}

const xAt = (element: Element, offset: number, fallback: number): number => {
  let remaining = offset

  for (const node of textNodes(element)) {
    if (remaining <= node.length) {
      const range = document.createRange()
      range.setStart(node, remaining)
      range.setEnd(node, remaining)

      return range.getBoundingClientRect().left
    }

    remaining -= node.length
  }

  return fallback
}

const lineRow = (root: HTMLElement, line: number): HTMLElement | null => root.querySelector<HTMLElement>(`[data-line="${line}"]`)

const rangeRects = (root: HTMLElement, spec: RangeSpec, origin: DOMRect, lineHeight: number): ReadonlyArray<Box> =>
  Array.from({ length: spec.endLine - spec.startLine + 1 }, (_, at) => spec.startLine + at).flatMap((line) => {
    const row = lineRow(root, line)
    const text = row?.querySelector(".view-line-code:last-child .line-text")

    if (row === null || text === undefined || text === null) return []

    const bounds = text.getBoundingClientRect()
    const top = row.getBoundingClientRect().top - origin.top
    const start = line === spec.startLine ? xAt(text, spec.startCharacter, bounds.left) : bounds.left
    const end = line === spec.endLine ? xAt(text, spec.endCharacter, bounds.right) : bounds.right
    const width = Math.max(end - start, 0)

    return [{ left: start - origin.left - OUTLINE_PADDING, top, width: width + 2 * OUTLINE_PADDING, height: lineHeight }]
  })

const charWidthOf = (root: HTMLElement): number => {
  const sample = root.querySelector(".line-text")
  const context = document.createElement("canvas").getContext("2d")

  if (sample === null || context === null) return 7.7

  context.font = getComputedStyle(sample).font

  return context.measureText("x".repeat(100)).width / 100
}

const heightOf = (element: Element | null): number => (element instanceof HTMLElement ? element.offsetHeight : 0)

const naturalWidth = (widget: HTMLElement): number => {
  const kept = widget.style.width

  widget.style.width = "max-content"

  const natural = widget.offsetWidth

  widget.style.width = kept

  return natural
}

const boxOf = (widget: HTMLElement) => {
  const frame = widget.offsetHeight - widget.clientHeight
  const head = heightOf(widget.querySelector(".head"))
  const body = widget.querySelector(".body")
  const comments = widget.querySelector(".comments-container")
  const commentsHeight = comments === null ? 0 : comments.scrollHeight

  const rest =
    body === null ? 0 : [...body.children].filter((child) => child !== comments).reduce((total, child) => total + heightOf(child), 0)

  return {
    width: widget.offsetWidth,
    natural: naturalWidth(widget),
    height: widget.offsetHeight,
    head,
    fixed: frame + head + rest,
    comments: commentsHeight
  }
}

const measure = (root: HTMLElement, ranges: ReadonlyArray<RangeSpec>): Measure => {
  const origin = root.getBoundingClientRect()
  const first = root.querySelector<HTMLElement>("[data-line] .view-line-code:last-child .line-text")
  const row = root.querySelector<HTMLElement>("[data-line]")
  const lineHeight = row?.getBoundingClientRect().height ?? 19
  const contentLeft = first === null ? 0 : first.getBoundingClientRect().left - origin.left

  const rows = [...root.querySelectorAll<HTMLElement>("[data-row]")].map((element) => {
    const box = element.getBoundingClientRect()
    const texts = [...element.querySelectorAll(".view-line-code:last-child .line-text")]
    const right = Math.max(contentLeft, ...texts.map((text) => text.getBoundingClientRect().right - origin.left))

    return { top: Math.round(box.top - origin.top), bottom: Math.round(box.bottom - origin.top), right: Math.round(right) }
  })

  const boxes = Object.fromEntries(
    [...root.querySelectorAll<HTMLElement>("[data-thread]")].map((widget) => [widget.dataset["thread"] ?? "", boxOf(widget)])
  )

  return {
    width: root.clientWidth,
    height: root.parentElement?.clientHeight ?? root.clientHeight,
    contentLeft,
    scrollTop: root.parentElement?.scrollTop ?? 0,
    scrollHeight: root.scrollHeight,
    lineHeight,
    charWidth: charWidthOf(root),
    rows,
    boxes,
    ranges: Object.fromEntries(ranges.map((spec) => [spec.key, rangeRects(root, spec, origin, lineHeight)]))
  }
}

export const MeasureEditor = Mount.makeStream(
  "swarm-review/MeasureEditor",
  { args: { ranges: Schema.Array(RangeSpec), revision: Schema.String } },
  (root: HTMLElement, args, changes) =>
    Stream.callback<Measure>(
      Effect.fnUntraced(function* (queue) {
        let ranges = args.ranges
        let last = ""
        let frame = 0
        let settle = 0

        const run = (): void => {
          frame = 0
          const next = measure(root, ranges)
          const text = JSON.stringify(next)

          if (text !== last) {
            last = text
            Queue.offerUnsafe(queue, next)
          }
        }

        const schedule = (): void => {
          if (frame === 0) frame = requestAnimationFrame(run)
        }

        const scrolled = (): void => {
          clearTimeout(settle)
          settle = window.setTimeout(schedule, SCROLL_SETTLE)
        }

        const scroller = root.parentElement
        const resize = new ResizeObserver(schedule)

        const observe = (): void => {
          resize.disconnect()
          resize.observe(root)

          for (const widget of root.querySelectorAll("[data-thread]")) resize.observe(widget)
        }

        const mutation = new MutationObserver(() => {
          observe()
          schedule()
        })

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            observe()
            mutation.observe(root, { childList: true, subtree: true })
            root.addEventListener("scroll", schedule, { capture: true, passive: true })
            scroller?.addEventListener("scroll", scrolled, { passive: true })
          }),
          () =>
            Effect.sync(() => {
              resize.disconnect()
              mutation.disconnect()
              root.removeEventListener("scroll", schedule, { capture: true })
              scroller?.removeEventListener("scroll", scrolled)
              clearTimeout(settle)
              cancelAnimationFrame(frame)
            })
        )

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            ranges = next.ranges
            schedule()
          })
        ).pipe(Effect.forkScoped)

        schedule()
      })
    )
)
