// What Aja is told about the page when a question is asked: its address, its title and the visible
// text, so «وش هذا الزر؟» and «وش أشوف الحين؟» have an answer. Read once, at the moment of asking —
// never continuously — and only when the platform turns it on (<Aja readScreen />).
//
// Reads what is on the page, for the agent.
//
// PRIVACY (binding): never what the person typed. It never reads an input/textarea/select value or a
// contenteditable region, skips password fields, ARIA fields (textbox, combobox, …) and anything hidden,
// and blanks out any typed value the page echoes elsewhere as plain text. A platform marks a region it
// never wants read with data-assistant-ignore. Aja's own window and character are never read.

export const MAX_SCREEN_CHARS = 4000
export const MAX_TITLE_CHARS = 200
export const MAX_PATH_CHARS = 300
/** One line of screen text at most (a long paragraph must not eat the budget). */
const MAX_LINE_CHARS = 240
/** Elements visited at most: a huge table must not stall the question. */
const MAX_ELEMENTS = 6000
/** Typed values shorter than this are not blanked out of the page text:
 * they would erase ordinary words. They are still never read from a field. */
const MIN_SCRUB_CHARS = 3
const SCRUBBED = '…'

/** Cut to `max` UTF-16 units without splitting a surrogate pair. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  let cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1)
  return cut
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

// ---------------------------------------------------------------------------
// Reading the screen
// ---------------------------------------------------------------------------

const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'svg', 'math', 'canvas', 'iframe', 'frame', 'object', 'embed',
  'video', 'audio', 'img', 'picture', 'map', 'head', 'title', 'meta', 'link', 'br', 'hr', 'wbr', 'datalist',
])
const FIELD_TAGS = new Set(['input', 'textarea', 'select'])
/** ARIA widgets that hold what the person typed or chose: treated as fields. */
const FIELD_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'])
const BUTTON_INPUTS = new Set(['button', 'submit', 'reset', 'image'])
const LABEL_TAGS = new Set(['label', 'legend', 'dt', 'caption', 'figcaption'])
const HEADING = /^h([1-6])$/

type Tier = 1 | 2
interface Line { text: string; tier: Tier; inView: boolean; order: number }
interface Viewport { width: number; height: number }

export interface ScreenOptions {
  maxChars?: number
  /** The window the root is shown in; positions outside it rank lower. */
  viewport?: Viewport
  /** Typed values to blank out where the page echoes them (typedValues). */
  scrub?: string[]
}

function styleOf(el: Element): CSSStyleDeclaration | null {
  const view = el.ownerDocument.defaultView
  try {
    return view ? view.getComputedStyle(el) : null
  } catch {
    return null
  }
}

/** Hidden from the person: not rendered, invisible, transparent, marked
 * hidden for assistive technology, too small to see, or off the side of the
 * window. Checked on every element, so a hidden ancestor hides its subtree. */
function hidden(el: Element, style: CSSStyleDeclaration | null, viewport?: Viewport): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('inert')) return true
  if (el.hasAttribute('data-assistant-ignore')) return true // a system's own opt-out for a region
  if (style) {
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true
    if (style.opacity === '0') return true
    if (style.display === 'contents') return false // no box of its own; its children have one
  }
  const box = el.getBoundingClientRect()
  const overflowHidden = !!style && /hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)
  if (box.width <= 1 && box.height <= 1) return true
  if ((box.width <= 1 || box.height <= 1) && overflowHidden) return true
  if (viewport && (box.right <= 0 || box.left >= viewport.width)) return true
  return false
}

function inView(el: Element, viewport?: Viewport): boolean {
  if (!viewport) return true
  const box = el.getBoundingClientRect()
  return box.bottom > 0 && box.top < viewport.height
}

function role(el: Element): string {
  return (el.getAttribute('role') ?? '').trim().toLowerCase()
}

function isEditable(el: Element): boolean {
  const value = el.getAttribute('contenteditable')
  return (value !== null && value.toLowerCase() !== 'false') || (el as HTMLElement).isContentEditable === true
}

function isField(el: Element): boolean {
  const tag = el.localName
  if (tag === 'input') return !BUTTON_INPUTS.has(((el as HTMLInputElement).type || '').toLowerCase())
  if (FIELD_TAGS.has(tag)) return true
  if (FIELD_ROLES.has(role(el))) return true
  // A custom select: a button that shows the chosen option.
  return el.getAttribute('aria-haspopup') === 'listbox'
}

function labelledBy(el: Element): string {
  const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
  const doc = el.ownerDocument
  return squash(ids.map(id => doc.getElementById(id)?.textContent ?? '').join(' '))
}

/** The name a control is announced by when it shows no text: never its value. */
function accessibleName(el: Element): string {
  return squash(el.getAttribute('aria-label') ?? '') || labelledBy(el) || squash(el.getAttribute('title') ?? '')
}

function secretOrHidden(el: Element): boolean {
  const type = el.localName === 'input' ? ((el as HTMLInputElement).type || '').toLowerCase() : ''
  return type === 'password' || type === 'hidden'
}

/** A field's line: what it is for, never what is in it. */
function fieldLine(el: Element): string | null {
  if (secretOrHidden(el)) return null
  const name = accessibleName(el)
  const placeholder = squash(el.getAttribute('placeholder') ?? '')
  const text = [name, placeholder && placeholder !== name ? `(${placeholder})` : ''].filter(Boolean).join(' ')
  return text ? `[field] ${text}` : null
}

type Unit =
  | { kind: 'heading'; level: number }
  | { kind: 'button' | 'link' | 'tab' | 'option' | 'label' | 'message' | 'row' }

function unitOf(el: Element): Unit | null {
  const tag = el.localName
  const r = role(el)
  const h = HEADING.exec(tag)
  if (h) return { kind: 'heading', level: Number(h[1]) }
  if (r === 'heading') return { kind: 'heading', level: Number(el.getAttribute('aria-level')) || 2 }
  if (r === 'tab') return { kind: 'tab' }
  if (r === 'option' || r.startsWith('menuitem')) return { kind: 'option' }
  if (tag === 'button' || tag === 'summary' || r === 'button' || (tag === 'input' && BUTTON_INPUTS.has(((el as HTMLInputElement).type || '').toLowerCase()))) return { kind: 'button' }
  if ((tag === 'a' && el.hasAttribute('href')) || r === 'link') return { kind: 'link' }
  if (LABEL_TAGS.has(tag) || r === 'columnheader' || r === 'rowheader' || tag === 'th') return { kind: 'label' }
  if (r === 'alert' || r === 'status') return { kind: 'message' }
  if (tag === 'tr' || r === 'row') return { kind: 'row' }
  return null
}

interface Walk {
  lines: Line[]
  pending: string
  pendingEl: Element | null
  visited: number
  viewport?: Viewport
}

function push(walk: Walk, text: string, tier: Tier, el: Element) {
  const clean = squash(text)
  if (!clean) return
  walk.lines.push({
    text: clean.length > MAX_LINE_CHARS ? `${clip(clean, MAX_LINE_CHARS - 1)}…` : clean,
    tier,
    inView: inView(el, walk.viewport),
    order: walk.lines.length,
  })
}

function flush(walk: Walk) {
  if (walk.pending && walk.pendingEl) push(walk, walk.pending, 2, walk.pendingEl)
  walk.pending = ''
  walk.pendingEl = null
}

/** The visible text inside one element, its fields and hidden parts left out. */
function visibleText(el: Element, walk: Walk): string {
  const parts: string[] = []
  const visit = (node: Element) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) { parts.push(child.nodeValue ?? ''); continue }
      if (child.nodeType !== 1) continue
      const element = child as Element
      if (++walk.visited > MAX_ELEMENTS) return
      if (SKIP_TAGS.has(element.localName) || isEditable(element)) continue
      if (hidden(element, styleOf(element), walk.viewport)) continue
      if (isField(element)) {
        // A field inside a label: its hint (the placeholder), never its value.
        const hint = secretOrHidden(element) ? '' : squash(element.getAttribute('placeholder') ?? '')
        if (hint) parts.push(` (${hint}) `)
        continue
      }
      parts.push(' ')
      visit(element)
      parts.push(' ')
    }
  }
  visit(el)
  return squash(parts.join(''))
}

/** A row of cells: "[columns] a | b" for a header row, "a | b" otherwise. */
function rowLine(el: Element, walk: Walk): { text: string; tier: Tier } | null {
  const cells = Array.from(el.children).filter(c => {
    const tag = c.localName
    const r = role(c)
    return (tag === 'td' || tag === 'th' || r === 'cell' || r === 'gridcell' || r === 'columnheader' || r === 'rowheader')
      && !hidden(c, styleOf(c), walk.viewport)
  })
  if (cells.length === 0) return null
  const header = cells.every(c => c.localName === 'th' || role(c) === 'columnheader')
  const texts = cells.map(c => visibleText(c, walk) || accessibleName(c))
  if (!texts.some(Boolean)) return null
  return header ? { text: `[columns] ${texts.join(' | ')}`, tier: 1 } : { text: texts.join(' | '), tier: 2 }
}

function unitLine(el: Element, unit: Unit, walk: Walk): { text: string; tier: Tier } | null {
  if (unit.kind === 'row') return rowLine(el, walk)
  const text = visibleText(el, walk) || accessibleName(el)
  if (!text) return null
  const current = el.getAttribute('aria-current')
  const marks = [
    current && current !== 'false' ? ' (current)' : '',
    unit.kind === 'tab' && el.getAttribute('aria-selected') === 'true' ? ' (selected)' : '',
  ].join('')
  switch (unit.kind) {
    case 'heading': return { text: `${'#'.repeat(Math.min(unit.level, 3))} ${text}`, tier: 1 }
    case 'button': return { text: `[button] ${text}${marks}`, tier: 1 }
    case 'link': return { text: `[link] ${text}${marks}`, tier: 1 }
    case 'tab': return { text: `[tab] ${text}${marks}`, tier: 1 }
    case 'option': return { text: `[option] ${text}`, tier: 1 }
    case 'label': return { text: `[label] ${text}`, tier: 1 }
    case 'message': return { text: `[message] ${text}`, tier: 1 }
  }
}

/** A link inside running text ("read the <a>guide</a> first") stays text:
 * an inline link with words right before or after it. */
function inlineLink(el: Element, style: CSSStyleDeclaration | null): boolean {
  if (el.localName !== 'a' || !style || style.display !== 'inline') return false
  const words = (node: ChildNode | null) => node?.nodeType === 3 && !!node.nodeValue?.trim()
  return words(el.previousSibling) || words(el.nextSibling)
}

function walkChildren(el: Element, walk: Walk) {
  for (const child of Array.from(el.childNodes)) {
    if (walk.visited > MAX_ELEMENTS) return
    if (child.nodeType === 3) {
      walk.pending += child.nodeValue ?? ''
      if (!walk.pendingEl) walk.pendingEl = el
      continue
    }
    if (child.nodeType !== 1) continue
    walk.visited++
    const element = child as Element
    if (SKIP_TAGS.has(element.localName) || isEditable(element)) continue
    const style = styleOf(element)
    if (hidden(element, style, walk.viewport)) continue
    if (isField(element)) {
      flush(walk)
      const line = fieldLine(element)
      if (line) push(walk, line, 1, element)
      continue
    }
    const unit = inlineLink(element, style) ? null : unitOf(element)
    if (unit) {
      flush(walk)
      const line = unitLine(element, unit, walk)
      if (line) push(walk, line.text, line.tier, element)
      continue
    }
    const r = role(element)
    if (r === 'dialog' || r === 'alertdialog' || (element.localName === 'dialog' && element.hasAttribute('open'))) {
      flush(walk)
      push(walk, `[dialog] ${accessibleName(element)}`, 1, element)
    }
    const inline = !!style && style.display.startsWith('inline') && style.display !== 'inline-flex' && style.display !== 'inline-grid'
    if (inline) {
      walk.pending += ' '
      walkChildren(element, walk)
      walk.pending += ' '
    } else {
      flush(walk)
      walkChildren(element, walk)
      flush(walk)
    }
  }
}

function scrubber(values: string[]): (text: string) => string {
  const patterns = Array.from(new Set(values.map(squash).filter(v => v.length >= MIN_SCRUB_CHARS)))
    .sort((a, b) => b.length - a.length)
    .map(v => new RegExp(`(?<![\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'))
  return text => patterns.reduce((out, pattern) => out.replace(pattern, SCRUBBED), text)
}

/**
 * The visible text under `root`, as short lines in reading order:
 * `# heading`, `[button] …`, `[link] …`, `[tab] … (selected)`, `[label] …`,
 * `[field] <its label or placeholder>`, `[columns] a | b`, table rows and
 * plain text. At most `maxChars`: headings, labels and controls come first,
 * then text, each on-screen before scrolled out of view; the kept lines stay
 * in reading order.
 */
export function readScreen(root: Element, options: ScreenOptions = {}): string {
  const maxChars = options.maxChars ?? MAX_SCREEN_CHARS
  const walk: Walk = { lines: [], pending: '', pendingEl: null, visited: 0, viewport: options.viewport }
  walkChildren(root, walk)
  flush(walk)

  const scrub = scrubber(options.scrub ?? [])
  const seen = new Set<string>()
  const lines: Line[] = []
  for (const line of walk.lines) {
    const text = scrub(line.text)
    if (text === SCRUBBED || seen.has(text)) continue // a repeated "[button] Open" says nothing new
    seen.add(text)
    lines.push({ ...line, text })
  }

  const rank = (l: Line) => (l.tier === 1 ? 0 : 2) + (l.inView ? 0 : 1)
  const keep = new Set<Line>()
  let used = 0
  for (const line of [...lines].sort((a, b) => rank(a) - rank(b) || a.order - b.order)) {
    const cost = line.text.length + (keep.size > 0 ? 1 : 0)
    if (used + cost > maxChars) continue
    keep.add(line)
    used += cost
  }
  return clip(lines.filter(l => keep.has(l)).map(l => l.text).join('\n'), maxChars)
}

/** Everything typed into a document's fields — read only to blank it out
 * where the page repeats it, never sent. One entry per line typed. */
export function typedValues(doc: Document): string[] {
  const out: string[] = []
  const add = (value: string | null | undefined) => {
    for (const part of (value ?? '').split(/\n+/)) if (part.trim()) out.push(part)
  }
  for (const el of Array.from(doc.querySelectorAll('input, textarea, select'))) {
    if (el.localName === 'select') {
      const select = el as HTMLSelectElement
      if (!select.value) continue
      for (const option of Array.from(select.selectedOptions ?? [])) add(option.textContent)
      add(select.value)
      continue
    }
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase()
    if (el.localName === 'input' && (type === 'hidden' || type === 'checkbox' || type === 'radio' || BUTTON_INPUTS.has(type) || type === 'file')) continue
    add((el as HTMLInputElement | HTMLTextAreaElement).value)
  }
  for (const el of Array.from(doc.querySelectorAll('[contenteditable]'))) {
    if (isEditable(el)) add((el as HTMLElement).innerText ?? el.textContent)
  }
  return out
}

// ---------------------------------------------------------------------------
// The context of one question
// ---------------------------------------------------------------------------

/** What one question carries (the agent keeps the same bounds). */
export interface PageContext {
  /** The pathname only: a query or hash can carry search words the person typed. */
  path?: string
  title?: string
  /** One short line per heading, control or piece of text on screen (readScreen). */
  screen?: string
}

/** The page as it is now. Never throws: a page that cannot be read gives what it can, or nothing. */
export function readPageContext(win: Window | undefined = globalThis.window): PageContext | undefined {
  if (!win?.document?.body) return undefined
  const context: PageContext = {}
  try {
    const doc = win.document
    const scrub = typedValues(doc)
    const path = win.location.pathname.split(/[?#]/)[0]
    if (path.startsWith('/')) context.path = clip(path, MAX_PATH_CHARS)
    const title = scrubber(scrub)(squash(doc.title ?? ''))
    if (title) context.title = clip(title, MAX_TITLE_CHARS)
    const screen = readScreen(doc.body, { viewport: { width: win.innerWidth, height: win.innerHeight }, scrub })
    if (screen) context.screen = screen
  } catch {
    // The address is enough.
  }
  return context.path || context.screen ? context : undefined
}
