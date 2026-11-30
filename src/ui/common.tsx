import { useEffect, useRef, useState, type ReactNode } from 'react'
import { goBack } from '../router'
import { Icon, type IconName } from './icons'

export function IconButton({
  icon, label, onClick, disabled, active, className, size,
}: { icon: IconName; label: string; onClick?: () => void; disabled?: boolean; active?: boolean; className?: string; size?: number }) {
  return (
    <button
      type="button"
      className={`icon-button${active ? ' active' : ''}${className ? ` ${className}` : ''}`}
      title={label}
      aria-label={label}
      disabled={disabled}
      // Buttons never keep focus, so a pedal's key press always reaches the viewer.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      tabIndex={-1}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}

/** A screen's header: back arrow, large title, icon actions. */
export function Header({ title, back = true, backTo, children }: { title: ReactNode; back?: boolean; backTo?: string; children?: ReactNode }) {
  return (
    <header className="screen-header">
      {back && <IconButton icon="back" label="Back" onClick={() => goBack(backTo)} />}
      <h1>{title}</h1>
      <div className="header-actions">{children}</div>
    </header>
  )
}

/** A − value + control, as in the viewers' bottom panel. */
export function Stepper({
  caption, value, onMinus, onPlus, onReset, onValueTap, onCaptionTap, minusDisabled, plusDisabled,
}: {
  caption: ReactNode
  value: ReactNode
  onMinus: () => void
  onPlus: () => void
  onReset?: (() => void) | null
  onValueTap?: () => void
  onCaptionTap?: () => void
  minusDisabled?: boolean
  plusDisabled?: boolean
}) {
  return (
    <div className="stepper">
      <button type="button" tabIndex={-1} className="stepper-caption" onMouseDown={(e) => e.preventDefault()} onClick={onCaptionTap} disabled={!onCaptionTap}>
        {caption}
        {onReset && (
          <span
            className="stepper-reset"
            role="button"
            title="Reset"
            onClick={(e) => {
              e.stopPropagation()
              onReset()
            }}
          >
            <Icon name="reset" size={14} />
          </span>
        )}
      </button>
      <div className="stepper-row">
        <IconButton icon="remove" label="Less" onClick={onMinus} disabled={minusDisabled} />
        <button type="button" tabIndex={-1} className="stepper-value" onMouseDown={(e) => e.preventDefault()} onClick={onValueTap} disabled={!onValueTap}>
          {value}
        </button>
        <IconButton icon="add" label="More" onClick={onPlus} disabled={plusDisabled} />
      </div>
    </div>
  )
}

export function Switch({ checked, onChange, label, summary }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; summary?: ReactNode }) {
  return (
    <label className="switch-row">
      <span className="switch-text">
        <span>{label}</span>
        {summary && <small>{summary}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

// ---- Dialogs, menus and messages, shown by one host from anywhere ----

export interface DialogButton {
  label: string
  value: string
  primary?: boolean
  danger?: boolean
}

interface DialogRequest {
  id: number
  title?: ReactNode
  body?: ReactNode | ((close: (value: string | null) => void) => ReactNode)
  buttons: DialogButton[]
  input?: { value: string; label?: string; placeholder?: string; multiline?: boolean; suffix?: string; type?: string }
  wide?: boolean
  resolve: (r: { button: string | null; text: string }) => void
}

interface MenuRequest {
  id: number
  items: { label: string; value: string; danger?: boolean; checked?: boolean }[]
  x: number
  y: number
  resolve: (v: string | null) => void
}

interface ToastRequest {
  id: number
  text: string
  action?: { label: string; run: () => void }
  ms: number
}

let nextId = 1
const host = {
  dialogs: [] as DialogRequest[],
  menu: null as MenuRequest | null,
  toast: null as ToastRequest | null,
  update: () => {},
}

export function dialog(o: Omit<DialogRequest, 'id' | 'resolve'>): Promise<{ button: string | null; text: string }> {
  return new Promise((resolve) => {
    host.dialogs = [...host.dialogs, { ...o, id: nextId++, resolve }]
    host.update()
  })
}

export async function confirm(title: ReactNode, body: ReactNode, ok = 'OK', danger = false): Promise<boolean> {
  const r = await dialog({ title, body, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: !danger, danger }] })
  return r.button === 'ok'
}

export async function alert(title: ReactNode, body?: ReactNode): Promise<void> {
  await dialog({ title, body, buttons: [{ label: 'OK', value: 'ok', primary: true }] })
}

export async function promptText(
  title: ReactNode,
  value = '',
  o: { label?: string; placeholder?: string; ok?: string; multiline?: boolean; body?: ReactNode; suffix?: string; type?: string } = {},
): Promise<string | null> {
  const r = await dialog({
    title,
    body: o.body,
    input: { value, label: o.label, placeholder: o.placeholder, multiline: o.multiline, suffix: o.suffix, type: o.type },
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: o.ok ?? 'OK', value: 'ok', primary: true }],
  })
  return r.button === 'ok' ? r.text : null
}

/** A pop-up menu at an element; resolves with the picked item's value. */
export function menu(anchor: Element | { x: number; y: number }, items: MenuRequest['items']): Promise<string | null> {
  const pos = anchor instanceof Element ? (() => {
    const r = anchor.getBoundingClientRect()
    return { x: r.right, y: r.bottom }
  })() : anchor
  return new Promise((resolve) => {
    host.menu?.resolve(null)
    host.menu = { id: nextId++, items, x: pos.x, y: pos.y, resolve }
    host.update()
  })
}

/** A short message at the bottom, with an optional action like Undo. */
export function toast(text: string, action?: ToastRequest['action'], ms = 3000): void {
  host.toast = { id: nextId++, text, action, ms: action ? Math.max(ms, 6000) : ms }
  host.update()
}

export function isDialogOpen(): boolean {
  return host.dialogs.length > 0 || host.menu != null
}

function DialogView({ d }: { d: DialogRequest }) {
  const [text, setText] = useState(d.input?.value ?? '')
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const close = (button: string | null) => {
    host.dialogs = host.dialogs.filter((x) => x.id !== d.id)
    host.update()
    d.resolve({ button, text })
  }
  useEffect(() => {
    const el = inputRef.current
    if (el) {
      el.focus()
      if (!d.input?.multiline) el.select()
    }
  }, [d.input?.multiline])
  const primary = d.buttons.find((b) => b.primary)
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close(null)}>
      <div
        className={`dialog${d.wide ? ' wide' : ''}`}
        role="dialog"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close(null)
          else if (e.key === 'Enter' && primary && !d.input?.multiline && !(e.target instanceof HTMLTextAreaElement)) {
            e.preventDefault()
            close(primary.value)
          }
          e.stopPropagation()
        }}
      >
        {d.title && <h2>{d.title}</h2>}
        {d.body && <div className="dialog-body">{typeof d.body === 'function' ? d.body(close) : d.body}</div>}
        {d.input && (
          <label className="field">
            {d.input.label && <span>{d.input.label}</span>}
            <span className="field-row">
              {d.input.multiline ? (
                <textarea ref={inputRef} value={text} rows={5} placeholder={d.input.placeholder} onChange={(e) => setText(e.target.value)} />
              ) : (
                <input ref={inputRef} type={d.input.type ?? 'text'} value={text} placeholder={d.input.placeholder} onChange={(e) => setText(e.target.value)} />
              )}
              {d.input.suffix && <span className="field-suffix">{d.input.suffix}</span>}
            </span>
          </label>
        )}
        {d.buttons.length > 0 && (
          <div className="dialog-buttons">
            {d.buttons.map((b) => (
              <button
                key={b.value}
                type="button"
                className={`text-button${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`}
                onClick={() => close(b.value)}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function DialogHost() {
  const [, setTick] = useState(0)
  useEffect(() => {
    host.update = () => setTick((t) => t + 1)
  }, [])
  const toastData = host.toast
  useEffect(() => {
    if (!toastData) return
    const t = setTimeout(() => {
      if (host.toast?.id === toastData.id) {
        host.toast = null
        host.update()
      }
    }, toastData.ms)
    return () => clearTimeout(t)
  }, [toastData])
  const m = host.menu
  const closeMenu = (v: string | null) => {
    host.menu = null
    host.update()
    m?.resolve(v)
  }
  return (
    <>
      {host.dialogs.map((d) => (
        <DialogView key={d.id} d={d} />
      ))}
      {m && (
        <div className="menu-scrim" onMouseDown={() => closeMenu(null)}>
          <div
            className="menu"
            style={{ right: Math.max(8, window.innerWidth - m.x), top: Math.min(m.y, window.innerHeight - 48 * m.items.length - 16) }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {m.items.map((it) => (
              <button key={it.value} type="button" className={it.danger ? 'danger' : ''} onClick={() => closeMenu(it.value)}>
                {it.checked != null && <span className="menu-check">{it.checked ? '✓' : ''}</span>}
                {it.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {toastData && (
        <div className="toast" key={toastData.id}>
          <span>{toastData.text}</span>
          {toastData.action && (
            <button
              type="button"
              onClick={() => {
                toastData.action!.run()
                host.toast = null
                host.update()
              }}
            >
              {toastData.action.label}
            </button>
          )}
        </div>
      )}
    </>
  )
}

/** Downloads [data] as a file named [name]. */
export function download(name: string, data: Blob | string, type = 'text/plain'): void {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Shares [file] with the system share sheet where there is one, else downloads it. */
export async function shareOrDownload(name: string, data: Blob | string, type: string): Promise<void> {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const file = new File([blob], name, { type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  download(name, blob, type)
}

/** An iPhone or iPad (iPadOS reports itself as a Mac, but with touch). */
export const isIOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

/** Running from the Home Screen / as an installed app, not in a browser tab. */
export const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

/** Lets the user pick files; resolves with none if they cancel. */
export function pickFiles(accept: string, multiple = true, directory = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    // iOS greys out files whose extension it doesn't know (.cho, .chopro, .crd), so it gets no
    // filter there; files that aren't songs are listed as left out before importing.
    input.accept = isIOS ? '' : accept
    input.multiple = multiple
    if (directory) input.webkitdirectory = true
    input.onchange = () => resolve([...(input.files ?? [])])
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
