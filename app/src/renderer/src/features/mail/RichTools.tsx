import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import {
  clearFormat,
  insertLink,
  removeLink,
  setAlignment,
  setBackgroundColor,
  setFontName,
  setFontSize,
  setIndentation,
  setTextColor,
  toggleBold,
  toggleBullet,
  toggleItalic,
  toggleNumbering,
  toggleStrikethrough,
  toggleUnderline,
} from 'roosterjs-content-model-api'
import type { ContentModelFormatState, IEditor } from 'roosterjs-content-model-types'
import { Popover } from '@/components/Popover'
import { MAIL_FONT } from '@/lib/mailRich'

/** Fonts that most computers have, with what comes in their place elsewhere. */
const FONTS = [
  MAIL_FONT,
  'Arial, Helvetica, sans-serif',
  'Calibri, Arial, sans-serif',
  'Courier New, monospace',
  'Georgia, serif',
  'Tahoma, Geneva, sans-serif',
  'Times New Roman, serif',
  'Trebuchet MS, sans-serif',
  'Verdana, Geneva, sans-serif',
]
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36]
const COLORS = [
  ...['#000000', '#444444', '#666666', '#999999', '#cccccc', '#ffffff'],
  ...['#c00000', '#e97132', '#b58900', '#2e7d32', '#1264a3', '#7030a0'],
  ...['#ff0000', '#ff9900', '#ffd966', '#92d050', '#00b0f0', '#d946ef'],
]
const MARKS = ['#ffff00', '#b6f7b0', '#a5f3fc', '#fbcfe8', '#fed7aa', '#e5e7eb']

const fontName = (font = ''): string => font.split(',')[0]?.replace(/["']/g, '').trim() ?? ''

function Colors({
  icon: Icon,
  label,
  none,
  colors,
  disabled,
  onPick,
}: {
  icon: LucideIcon
  label: string
  none: string
  colors: readonly string[]
  disabled: boolean
  onPick: (color: string | null) => void
}) {
  return (
    <Popover
      label={label}
      align="start"
      className="rich-colors"
      trigger={(p) => (
        <button
          type="button"
          className="icon-btn small"
          aria-label={label}
          title={label}
          disabled={disabled}
          {...p}
        >
          <Icon size={16} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="rich-swatches">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                className="dlg-swatch"
                aria-label={c}
                title={c}
                style={{ background: c }}
                onClick={() => {
                  close()
                  onPick(c)
                }}
              />
            ))}
          </div>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close()
              onPick(null)
            }}
          >
            {none}
          </button>
        </>
      )}
    </Popover>
  )
}

/** The bar with formatting above the text of a mail. */
export function RichTools({
  editor,
  format: f,
  onStart,
  onPicture,
  onUndo,
  onRedo,
}: {
  editor: IEditor | null
  format: ContentModelFormatState
  /** Puts the caret in the text, when it was not there yet. */
  onStart: () => void
  onPicture: () => void
  onUndo: () => void
  onRedo: () => void
}) {
  const [link, setLink] = useState<string | null>(null)
  const off = !editor
  const act = (what: (e: IEditor) => void) => () => {
    if (!editor) return
    if (editor.getDOMSelection()) editor.focus()
    else onStart()
    what(editor)
  }
  const tool = (Icon: LucideIcon, label: string, run: () => void, on?: boolean) => (
    <button
      type="button"
      className="icon-btn small"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={off}
      // The selection in the text stays.
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon size={16} />
    </button>
  )
  const font = fontName(f.fontName)
  const size = Math.round(parseFloat(f.fontSize ?? '') * (f.fontSize?.endsWith('px') ? 0.75 : 1))
  return (
    <div className="rich-tools" role="toolbar" aria-label="Formatting">
      <select
        className="rich-font"
        aria-label="Font"
        title="Font"
        disabled={off}
        value={font}
        onChange={(e) => {
          const next = FONTS.find((x) => fontName(x) === e.target.value)
          act((ed) => next && setFontName(ed, next))()
        }}
      >
        {!FONTS.some((x) => fontName(x) === font) && <option value={font}>{font}</option>}
        {FONTS.map((x) => (
          <option key={x} value={fontName(x)}>
            {fontName(x)}
          </option>
        ))}
      </select>
      <select
        className="rich-size"
        aria-label="Text size"
        title="Text size"
        disabled={off}
        value={Number.isFinite(size) ? size : ''}
        onChange={(e) => act((ed) => setFontSize(ed, `${e.target.value}pt`))()}
      >
        {!SIZES.includes(size) && (
          <option value={Number.isFinite(size) ? size : ''}>
            {Number.isFinite(size) ? size : ''}
          </option>
        )}
        {SIZES.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      <span className="rich-sep" />
      {tool(Bold, 'Bold', act(toggleBold), !!f.isBold)}
      {tool(Italic, 'Italic', act(toggleItalic), !!f.isItalic)}
      {tool(Underline, 'Underline', act(toggleUnderline), !!f.isUnderline)}
      {tool(Strikethrough, 'Strikethrough', act(toggleStrikethrough), !!f.isStrikeThrough)}
      <Colors
        icon={Baseline}
        label="Text color"
        none="Automatic"
        colors={COLORS}
        disabled={off}
        onPick={(c) => act((e) => setTextColor(e, c))()}
      />
      <Colors
        icon={Highlighter}
        label="Highlight"
        none="No highlight"
        colors={MARKS}
        disabled={off}
        onPick={(c) => act((e) => setBackgroundColor(e, c))()}
      />
      <span className="rich-sep" />
      {tool(
        List,
        'Bullets',
        act((e) => toggleBullet(e)),
        !!f.isBullet,
      )}
      {tool(
        ListOrdered,
        'Numbering',
        act((e) => toggleNumbering(e)),
        !!f.isNumbering,
      )}
      {tool(
        IndentDecrease,
        'Decrease indent',
        act((e) => setIndentation(e, 'outdent')),
      )}
      {tool(
        IndentIncrease,
        'Increase indent',
        act((e) => setIndentation(e, 'indent')),
      )}
      {tool(
        AlignLeft,
        'Align left',
        act((e) => setAlignment(e, 'left')),
      )}
      {tool(
        AlignCenter,
        'Center',
        act((e) => setAlignment(e, 'center')),
        f.textAlign === 'center',
      )}
      {tool(
        AlignRight,
        'Align right',
        act((e) => setAlignment(e, 'right')),
        f.textAlign === 'right',
      )}
      <span className="rich-sep" />
      {tool(
        Link,
        f.canUnlink ? 'Remove link' : 'Add link',
        f.canUnlink ? act(removeLink) : () => setLink(''),
        !!f.canUnlink,
      )}
      {tool(ImagePlus, 'Picture in the text', onPicture)}
      {tool(RemoveFormatting, 'Clear formatting', act(clearFormat))}
      <span className="rich-sep" />
      {tool(Undo2, 'Undo', onUndo)}
      {tool(Redo2, 'Redo', onRedo)}
      {link !== null && (
        <form
          className="rich-link"
          onSubmit={(e) => {
            e.preventDefault()
            const to = link.trim()
            setLink(null)
            if (to) act((ed) => insertLink(ed, /^[a-z]+:/i.test(to) ? to : `https://${to}`))()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            setLink(null)
            editor?.focus()
          }}
        >
          <input
            autoFocus
            className="input"
            aria-label="Address of the link"
            placeholder="https://"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="btn primary" disabled={!link.trim()}>
            Add link
          </button>
          <button type="button" className="btn" onClick={() => setLink(null)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  )
}
