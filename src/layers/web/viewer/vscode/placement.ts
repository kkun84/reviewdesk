export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

interface Size {
  readonly width: number
  readonly height: number
}

interface Point {
  readonly x: number
  readonly y: number
}

interface Anchor extends Point {
  readonly direction: "horizontal" | "vertical"
}

export const GAP = 8

export const SCROLLBAR_WIDTH = 14

export const WIDGET_RADIUS = 8

const MIN_COMMENTS = 40

const CODE_GAP = 24

const DEFAULT_WIDTH = 320

const MAX_WIDTH = 560

const WIDTH_SHARE = 0.4

const AUTO_HEIGHT_SHARE = 0.6

export const MIN_WIDTH = 240

const MIN_HEIGHT = 64

const LONG_LINES = 2

const CHARS_BESIDE = 20

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

const overlaps = (first: Rect, second: Rect): boolean =>
  first.left < second.left + second.width &&
  second.left < first.left + first.width &&
  first.top < second.top + second.height &&
  second.top < first.top + first.height

export const isDocked = (editorWidth: number, charWidth: number): boolean =>
  editorWidth < CHARS_BESIDE * charWidth + CODE_GAP + DEFAULT_WIDTH + GAP

export const defaultWidth = (contentWidth: number, available: number, last: number | null, natural: number): number => {
  const wanted = Math.min(last ?? clamp(Math.round(contentWidth * WIDTH_SHARE), DEFAULT_WIDTH, MAX_WIDTH), available)

  return clamp(Math.min(wanted, Math.max(natural, DEFAULT_WIDTH)), MIN_WIDTH, available)
}

export const autoHeight = (viewHeight: number): number => Math.max(MIN_HEIGHT, Math.floor(viewHeight * AUTO_HEIGHT_SHARE))

const tallestHeight = (viewHeight: number): number => Math.max(MIN_HEIGHT, Math.floor(viewHeight) - 2 * GAP)

interface Content {
  readonly fixed: number
  readonly comments: number
}

interface HeightRange {
  readonly min: number
  readonly max: number
}

export const heightRange = (content: Content, viewHeight: number): HeightRange => {
  const max = Math.min(content.fixed + content.comments, tallestHeight(viewHeight))

  return { min: Math.min(content.fixed + Math.min(content.comments, MIN_COMMENTS), max), max }
}

interface Placed extends Rect {
  readonly codeTop: number
}

const inverted = (candidate: Placed, other: Placed): boolean => {
  if (candidate.left >= other.left + other.width || other.left >= candidate.left + candidate.width) return false

  if (candidate.codeTop < other.codeTop) return other.top + other.height <= candidate.top

  return other.codeTop < candidate.codeTop && candidate.top + candidate.height <= other.top
}

interface Bounds {
  readonly left: number
  readonly right: number
  readonly height: number
}

interface Row {
  readonly top: number
  readonly bottom: number
  readonly right: number
}

export interface Lines {
  readonly rows: ReadonlyArray<Row>
}

interface Request {
  readonly key: string
  readonly code: Rect
  readonly size: Size
  readonly chosen?: { readonly left: number; readonly offsetTop: number | null } | undefined
}

const linesRight = (lines: Lines, top: number, bottom: number, start: number, limit: number): number | undefined => {
  let right = start
  let tooLong = 0

  for (const row of lines.rows) {
    if (row.bottom > top && row.top < bottom) {
      if (row.right > limit) tooLong += 1
      else right = Math.max(right, row.right)
    }
  }

  return tooLong > LONG_LINES || right > limit ? undefined : right
}

const nearestTop = (desired: number, rect: Omit<Placed, "top">, obstacles: ReadonlyArray<Placed>, maxTop: number): number => {
  const candidates = [desired, 0, maxTop, ...obstacles.flatMap((other) => [other.top + other.height + GAP, other.top - GAP - rect.height])]

  const pick = (accept: (top: number) => boolean): number | undefined => {
    let best: number | undefined

    for (const raw of candidates) {
      const top = clamp(raw, 0, maxTop)
      const fits = accept(top) && !obstacles.some((other) => overlaps({ ...rect, top }, other))

      if (fits && (best === undefined || Math.abs(top - desired) < Math.abs(best - desired))) best = top
    }

    return best
  }

  const ordered = obstacles.filter((other) => !inverted({ ...rect, top: clamp(desired, 0, maxTop) }, other))

  return pick((top) => !ordered.some((other) => inverted({ ...rect, top }, other))) ?? pick(() => true) ?? clamp(desired, 0, maxTop)
}

const placeOne = (request: Request, bounds: Bounds, lines: Lines, obstacles: ReadonlyArray<Placed>): Placed => {
  const { code, size } = request
  const maxTop = Math.max(0, bounds.height - GAP - size.height)

  if (request.chosen?.offsetTop !== undefined && request.chosen.offsetTop !== null) {
    return {
      left: clamp(request.chosen.left, bounds.left, Math.max(bounds.left, bounds.right - size.width)),
      top: clamp(code.top + request.chosen.offsetTop, 0, maxTop),
      width: size.width,
      height: size.height,
      codeTop: code.top
    }
  }

  const rightmost = Math.max(bounds.left, bounds.right - GAP - size.width)
  const desired = Math.max(0, (code.top + code.top + code.height - size.height) / 2)
  const codeRight = code.left + code.width

  const kept =
    request.chosen === undefined ? undefined : clamp(request.chosen.left, bounds.left, Math.max(bounds.left, bounds.right - size.width))

  const beside = kept === undefined ? linesRight(lines, desired, desired + size.height, codeRight, rightmost - CODE_GAP) : undefined

  const below = kept === undefined && beside === undefined && codeRight + CODE_GAP > rightmost
  const left = kept ?? (beside === undefined ? rightmost : clamp(beside + CODE_GAP, bounds.left, rightmost))
  const wanted = below ? code.top + code.height + GAP : desired
  const self = { left, width: size.width, height: size.height, codeTop: code.top }
  const codeBox: Placed = { ...code, codeTop: code.top }

  return { ...self, top: nearestTop(wanted, self, [...obstacles, codeBox], maxTop) }
}

const boxOf = (rect: Placed): Rect => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })

export const placeWidgets = (requests: ReadonlyArray<Request>, bounds: Bounds, lines: Lines): ReadonlyMap<string, Rect> => {
  const placed = new Map<string, Rect>()
  const obstacles: Array<Placed> = []
  const ordered = requests.toSorted((first, second) => first.code.top - second.code.top)

  for (const request of ordered.filter((item) => item.chosen?.offsetTop !== undefined && item.chosen.offsetTop !== null)) {
    const rect = placeOne(request, bounds, lines, [])
    placed.set(request.key, boxOf(rect))
    obstacles.push(rect)
  }

  for (const request of ordered.filter((item) => item.chosen?.offsetTop === undefined || item.chosen.offsetTop === null)) {
    const rect = placeOne(request, bounds, lines, obstacles)
    placed.set(request.key, boxOf(rect))
    obstacles.push(rect)
  }

  return placed
}

const round = (value: number): number => Math.round(value * 100) / 100

const roundedPath = (points: ReadonlyArray<Point>, radius: number, closed: boolean): string => {
  const parts = points.map((point, at) => {
    const previous = points[(at + points.length - 1) % points.length] ?? point
    const next = points[(at + 1) % points.length] ?? point
    const command = at === 0 ? "M" : "L"

    const corner =
      !closed && (at === 0 || at === points.length - 1)
        ? 0
        : Math.min(radius, Math.hypot(point.x - previous.x, point.y - previous.y) / 2, Math.hypot(next.x - point.x, next.y - point.y) / 2)

    if (corner <= 0) return `${command} ${round(point.x)} ${round(point.y)}`

    const toward = (target: Point): Point => {
      const distance = Math.hypot(target.x - point.x, target.y - point.y)

      return {
        x: round(point.x + ((target.x - point.x) / distance) * corner),
        y: round(point.y + ((target.y - point.y) / distance) * corner)
      }
    }

    const from = toward(previous)
    const to = toward(next)

    return `${command} ${from.x} ${from.y} Q ${round(point.x)} ${round(point.y)} ${to.x} ${to.y}`
  })

  return [...parts, ...(closed ? ["Z"] : [])].join(" ")
}

const samePoint = (first: Point, second: Point): boolean => first.x === second.x && first.y === second.y

const redundant = (points: ReadonlyArray<Point>, at: number): boolean => {
  const previous = points[(at + points.length - 1) % points.length]
  const point = points[at]
  const next = points[(at + 1) % points.length]

  if (previous === undefined || point === undefined || next === undefined) return false

  const straight = (previous.x === point.x && point.x === next.x) || (previous.y === point.y && point.y === next.y)

  return samePoint(point, next) || straight
}

const simplified = (start: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  let points = start
  let changed = true

  while (changed && points.length > 2) {
    changed = false

    for (let at = 0; at < points.length && points.length > 2; at += 1) {
      if (redundant(points, at)) {
        points = points.toSpliced(at, 1)
        changed = true
        at -= 1
      }
    }
  }

  return points
}

export const outlinePath = (rects: ReadonlyArray<Rect>, radius: number): string => {
  if (rects.length === 0) return ""

  const points: ReadonlyArray<Point> = [
    ...rects.flatMap((rect) => [
      { x: rect.left + rect.width, y: rect.top },
      { x: rect.left + rect.width, y: rect.top + rect.height }
    ]),
    ...rects.toReversed().flatMap((rect) => [
      { x: rect.left, y: rect.top + rect.height },
      { x: rect.left, y: rect.top }
    ])
  ].map((point) => ({ x: round(point.x), y: round(point.y) }))

  return roundedPath(simplified(points), radius, true)
}

const ELBOW = 2 * GAP

export const anchorOf = (lines: ReadonlyArray<Rect>, box: Rect, headerMiddle: number, cornerRadius: number): Anchor => {
  const first = lines[0]
  const last = lines.at(-1)

  if (first !== undefined && last !== undefined) {
    const left = Math.min(...lines.map((line) => line.left))
    const right = Math.max(...lines.map((line) => line.left + line.width))
    const top = first.top
    const bottom = last.top + last.height
    const overlapsAcross = !(box.left >= right || box.left + box.width <= left)

    if (overlapsAcross && (box.top >= bottom || box.top + box.height <= top)) {
      return { x: box.left + cornerRadius, y: box.top >= bottom ? box.top : box.top + box.height, direction: "vertical" }
    }

    if (box.left + box.width <= left) return { x: box.left + box.width, y: box.top + headerMiddle, direction: "horizontal" }
  }

  return { x: box.left, y: box.top + headerMiddle, direction: "horizontal" }
}

export const connectorPath = (rects: ReadonlyArray<Rect>, target: Anchor, radius: number): string => {
  let from: Point | undefined
  let best = Number.POSITIVE_INFINITY

  for (const rect of rects) {
    const nearest = { x: clamp(target.x, rect.left, rect.left + rect.width), y: clamp(target.y, rect.top, rect.top + rect.height) }
    const distance = Math.hypot(target.x - nearest.x, target.y - nearest.y)

    if (distance < best) {
      from = nearest
      best = distance
    }
  }

  if (from === undefined || best === 0) return ""

  if (from.x === target.x || from.y === target.y) return roundedPath([from, { x: target.x, y: target.y }], radius, false)

  const end = { x: target.x, y: target.y }

  if (target.direction === "vertical") {
    const middle = Math.round(from.y + (end.y - from.y) / 2)

    return roundedPath([from, { x: from.x, y: middle }, { x: end.x, y: middle }, end], radius, false)
  }

  const elbow = Math.round(end.x - Math.sign(end.x - from.x) * Math.min(ELBOW, Math.abs(end.x - from.x) / 2))

  return roundedPath([from, { x: elbow, y: from.y }, { x: elbow, y: end.y }, end], radius, false)
}
