/**
 * Small helpers for the places where Kotlin's standard library behaves differently from
 * JavaScript's, so ported code can keep the Android app's behaviour exactly.
 */

/** Kotlin's `lastIndexOf(char, startIndex)`: -1 when [from] is negative (JS would search from 0). */
export function lastIndexOfFrom(text: string, search: string, from: number): number {
  if (from < 0) return -1
  return text.lastIndexOf(search, from)
}

/** Kotlin's `indexOf(char, startIndex)` gives -1 the same way JS does; here for symmetry. */
export function indexOfFrom(text: string, search: string, from: number): number {
  return text.indexOf(search, Math.max(0, from))
}

/** Kotlin's `String.toIntOrNull()`: an optional sign and digits, within Int range. */
export function toIntOrNull(text: string | null | undefined): number | null {
  if (text == null || !/^[+-]?\d+$/.test(text)) return null
  const n = Number(text)
  return n >= -2147483648 && n <= 2147483647 ? n : null
}

/** Kotlin's `Int.mod(n)`: the result has the sign of [n]. */
export function mod(a: number, n: number): number {
  return ((a % n) + n) % n
}

const fullCache = new WeakMap<RegExp, RegExp>()

/** [re] anchored at both ends, like Kotlin's `Regex.matches` and `matchEntire`. */
function anchored(re: RegExp): RegExp {
  let full = fullCache.get(re)
  if (!full) {
    full = new RegExp(`^(?:${re.source})$`, re.flags.replace('g', ''))
    fullCache.set(re, full)
  }
  return full
}

/** Kotlin's `Regex.matches(text)`: the whole of [text] matches. */
export function matches(re: RegExp, text: string): boolean {
  return anchored(re).test(text)
}

/** Kotlin's `Regex.matchEntire(text)`. Groups that took no part come back as `''`, as in Kotlin's groupValues. */
export function matchEntire(re: RegExp, text: string): string[] | null {
  const m = anchored(re).exec(text)
  return m ? Array.from(m, (g) => g ?? '') : null
}

/** A global copy of [re], for findAll and replace-all. */
function globalOf(re: RegExp): RegExp {
  return re.flags.includes('g') ? re : new RegExp(re.source, re.flags + 'g')
}

/** Kotlin's `Regex.findAll`: each match's start, end (exclusive) and text. */
export function findAll(re: RegExp, text: string): { start: number; end: number; value: string }[] {
  const out: { start: number; end: number; value: string }[] = []
  for (const m of text.matchAll(globalOf(re))) out.push({ start: m.index, end: m.index + m[0].length, value: m[0] })
  return out
}

/** Kotlin's `Regex.containsMatchIn`. */
export function containsMatchIn(re: RegExp, text: string): boolean {
  return new RegExp(re.source, re.flags.replace('g', '')).test(text)
}

/** Kotlin's `Regex.replace(text, replacement)`: every match. */
export function replaceAll(re: RegExp, text: string, replacement: string | ((m: string) => string)): string {
  const g = globalOf(re)
  return typeof replacement === 'string' ? text.replace(g, () => replacement) : text.replace(g, (m) => replacement(m))
}

/** Kotlin's `split(regex, limit = 2)`: at most two parts, the second holding the rest. */
export function splitOnce(text: string, re: RegExp): string[] {
  const m = new RegExp(re.source, re.flags.replace('g', '')).exec(text)
  if (!m) return [text]
  return [text.substring(0, m.index), text.substring(m.index + m[0].length)]
}

/** Kotlin's `lines()` and `lineSequence()`: split on \r\n, \n or a lone \r. */
export function lines(text: string): string[] {
  return text.split(/\r\n|\n|\r/)
}

/** Kotlin's `trim(vararg chars)`: [chars] off both ends. */
export function trimChars(text: string, chars: string): string {
  let start = 0
  let end = text.length
  while (start < end && chars.includes(text[start])) start++
  while (end > start && chars.includes(text[end - 1])) end--
  return text.substring(start, end)
}

export function trimStartChars(text: string, chars: string): string {
  let start = 0
  while (start < text.length && chars.includes(text[start])) start++
  return text.substring(start)
}

export function trimEndChars(text: string, chars: string): string {
  let end = text.length
  while (end > 0 && chars.includes(text[end - 1])) end--
  return text.substring(0, end)
}

export function removePrefix(text: string, prefix: string): string {
  return text.startsWith(prefix) ? text.substring(prefix.length) : text
}

export function removeSuffix(text: string, suffix: string): string {
  return suffix.length > 0 && text.endsWith(suffix) ? text.substring(0, text.length - suffix.length) : text
}

/** Kotlin's `Char.isWhitespace()`, near enough. */
export function isWhitespace(c: string): boolean {
  return /\s/.test(c)
}

export function isBlank(text: string): boolean {
  return text.trim().length === 0
}

export function isDigit(c: string | undefined): boolean {
  return c !== undefined && /\p{Nd}/u.test(c)
}

export function isLetter(c: string | undefined): boolean {
  return c !== undefined && /\p{L}/u.test(c)
}

export function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.substring(1)
}

export function decapitalize(text: string): string {
  return text.length === 0 ? text : text[0].toLowerCase() + text.substring(1)
}

/** Kotlin's `String.replaceRange(start, end, replacement)`. */
export function replaceRange(text: string, start: number, end: number, replacement: string): string {
  return text.substring(0, start) + replacement + text.substring(end)
}

/** Each item once, the first of each [key], in order (Kotlin's `distinctBy`). */
export function distinctBy<T, K>(items: Iterable<T>, key: (item: T) => K): T[] {
  const seen = new Set<K>()
  const out: T[] = []
  for (const item of items) {
    const k = key(item)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(item)
  }
  return out
}

export function sum(values: Iterable<number>): number {
  let s = 0
  for (const v of values) s += v
  return s
}

/** Rounds to a 32-bit float, so `Float` arithmetic (and so ranking ties) matches Kotlin's. */
export const f32 = Math.fround

/** Java's `String.hashCode()`. */
export function javaStringHash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0
  return h
}

/**
 * [entries] (in insertion order) in the order a `java.util.HashMap` with String keys iterates
 * them. Where the Android app sorts a HashMap's values, ties keep this order, so matching it
 * keeps rankings identical.
 */
export function javaHashMapOrder<V>(entries: [string, V][]): [string, V][] {
  let capacity = 16
  while (entries.length > capacity * 0.75) capacity *= 2
  const bucket = (key: string) => {
    const h = javaStringHash(key)
    return (h ^ (h >>> 16)) & (capacity - 1)
  }
  return entries
    .map((e, i) => ({ e, i, b: bucket(e[0]) }))
    .sort((a, b) => a.b - b.b || a.i - b.i)
    .map((x) => x.e)
}

/** Kotlin's `"%02d"`. */
export function pad2(n: number): string {
  return n.toString().padStart(2, '0')
}

export function arraysEqual(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}
