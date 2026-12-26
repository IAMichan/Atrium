import { haptic } from '@/lib/haptics'
import {
  Blend,
  ChevronUp,
  Copy,
  Crop,
  Download,
  File as FileIcon,
  Grid3x3,
  Pencil,
  Redo2,
  RotateCw,
  Smile,
  Square,
  Sticker,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { EmojiGrid } from '@/components/EmojiGrid'
import { usePhone } from '@/hooks/useNarrow'
import { downloadBlob } from '@/lib/files'
import { formatFileSize } from '@/lib/time'
import { useStore } from '@/store'
import { Floating } from '../thread-parts/Floating'
import { copyPicture } from '../thread-parts/save'
import {
  bake,
  canEdit,
  commit,
  emojiSize,
  hasHd,
  redo,
  sizeAfter,
  undo,
  type Box,
  type Edit,
  type History,
  type Step,
} from './edits'
import { Filters } from './Filters'
import { HdMark } from './HdMark'
import { PhotoEditor, usePhoto, type Tool } from './PhotoEditor'
import type { PendingFile } from './pendingFile'

const COLORS = [
  { label: 'Red', value: '#e5382b' },
  { label: 'Orange', value: '#f59e0b' },
  { label: 'Yellow', value: '#fde047' },
  { label: 'Green', value: '#22c55e' },
  { label: 'Blue', value: '#3b82f6' },
  { label: 'White', value: '#ffffff' },
  { label: 'Black', value: '#000000' },
]
const STEPS: { step: Step; label: string }[] = [
  { step: 0, label: 'Small' },
  { step: 1, label: 'Normal' },
  { step: 2, label: 'Large' },
]

// The same colour and size for the next photo.
let lastColor = '#e5382b'
let lastStep: Step = 1

/** How far a finger goes up or down before it is a swipe. */
const SWIPE_PX = 40

interface Props {
  item: PendingFile
  onEdits: (item: PendingFile, edits: History) => void
  onHd: () => void
  onClose: () => void
  onSend: () => void
}

/** What you are about to send, large, where the messages were. A photo can be changed first. */
export function Stage({ item, onEdits, onHd, onClose, onSend }: Props) {
  const { file, edits } = item
  const phone = usePhone()
  const photo = usePhoto(canEdit(file) ? file : null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [color, setColor] = useState(lastColor)
  const [step, setStep] = useState<Step>(lastStep)
  const [crop, setCrop] = useState<Box | null>(null)
  const [emoji, setEmoji] = useState(false)
  const [filters, setFilters] = useState(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const [broken, setBroken] = useState(false)
  const root = useRef<HTMLElement>(null)
  const emojiButton = useRef<HTMLButtonElement>(null)
  const { showToast } = useStore.getState()

  const change = (now: Edit[]): void => onEdits(item, commit(edits, now))
  const go = (to: History): void => {
    // On a phone undo is one of the buttons of drawing, so you go on with that.
    if (!phone || tool === 'crop') setTool(null)
    if (to !== edits) onEdits(item, to)
  }
  const pick = (next: Tool): void => {
    setFilters(false)
    setTool(tool === next ? null : next)
    if (next === 'crop' && photo) setCrop({ x: 0, y: 0, ...sizeAfter(photo, edits.now) })
  }
  const rotate = (): void => {
    const now: Edit[] = [...edits.now, { type: 'rotate' }]
    change(now)
    // On a phone it is one of the buttons of cropping, which goes on with the turned photo.
    if (phone && photo) setCrop({ x: 0, y: 0, ...sizeAfter(photo, now) })
    else setTool(null)
  }
  const toggleFilters = (): void => {
    setTool(null)
    setFilters((open) => !open)
  }
  const endSwipe = (event: ReactPointerEvent): void => {
    const from = swipe.current
    swipe.current = null
    if (!from || !photo || tool) return
    const up = from.y - event.clientY
    if (Math.abs(up) < SWIPE_PX || Math.abs(up) < Math.abs(event.clientX - from.x)) return
    haptic()
    setFilters(up > 0)
  }
  const finishCrop = (): void => {
    setTool(null)
    if (!photo || !crop) return
    const full = sizeAfter(photo, edits.now)
    if (crop.width !== full.width || crop.height !== full.height)
      change([...edits.now, { type: 'crop', box: crop }])
  }
  const addEmoji = (text: string): void => {
    setEmoji(false)
    setTool(null)
    if (!photo) return
    const size = sizeAfter(photo, edits.now)
    change([
      ...edits.now,
      {
        type: 'label',
        x: size.width / 2,
        y: size.height / 2,
        text,
        color: '#000000',
        size: emojiSize(size, step),
      },
    ])
  }

  const copy = async (): Promise<void> => {
    let url = ''
    try {
      url = URL.createObjectURL((await bake(file, edits.now)).file)
      await copyPicture({ url })
    } catch {
      showToast('Could not copy', { tone: 'error' })
    } finally {
      if (url) URL.revokeObjectURL(url)
    }
  }
  const save = async (): Promise<void> => {
    try {
      const done = await bake(file, edits.now)
      downloadBlob(done.file, done.file.name)
    } catch {
      showToast('Could not save the file', { tone: 'error' })
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    // Keys in the emoji panel come through here too; it floats outside this element.
    if (!root.current?.contains(event.target as Node)) return
    if (event.target instanceof HTMLInputElement) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (key === 'escape' && tool) setTool(null)
    else if (key === 'escape' && filters) setFilters(false)
    else if (mod && key === 'z') go(event.shiftKey ? redo(edits) : undo(edits))
    else if (mod && key === 'y') go(redo(edits))
    else if (key === 'enter' && event.target === root.current) {
      if (tool === 'crop') finishCrop()
      else onSend()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const button = (
    label: string,
    icon: ReactNode,
    run: () => void,
    options: { pressed?: boolean; disabled?: boolean } = {},
  ): ReactNode => (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      title={label}
      aria-pressed={options.pressed}
      disabled={options.disabled}
      onClick={run}
    >
      {icon}
    </button>
  )

  const isVideo = file.type.startsWith('video/')
  const isImage = file.type.startsWith('image/')
  const shown = item.preview && !broken
  const card = (
    <div className="stage-file">
      <FileIcon size={40} aria-hidden="true" />
      <b>{file.name}</b>
      <span>{formatFileSize(file.size)}</span>
    </div>
  )

  const past = edits.past.length > 0
  const close = button('Do not send', <X size={phone ? 22 : 18} />, onClose)
  const undoButton = button('Undo', <Undo2 size={18} />, () => go(undo(edits)), {
    disabled: !past,
  })
  const redoButton = button('Redo', <Redo2 size={18} />, () => go(redo(edits)), {
    disabled: edits.future.length === 0,
  })
  const hdButton =
    photo &&
    button('Send in HD', <HdMark />, onHd, {
      pressed: item.hd,
      // A small photo goes out as it is.
      disabled: !hasHd(sizeAfter(photo, edits.now)),
    })
  const saveButton = button('Save', <Download size={phone ? 20 : 18} />, () => void save())
  const emojiToggle = (
    <button
      ref={emojiButton}
      type="button"
      className="icon-btn"
      aria-label="Emoji"
      title="Emoji"
      aria-expanded={emoji}
      onClick={() => setEmoji((open) => !open)}
    >
      {phone ? <Sticker size={20} /> : <Smile size={18} />}
    </button>
  )
  const marks = (
    <>
      {button('Draw', <Pencil size={18} />, () => pick('draw'), { pressed: tool === 'draw' })}
      {button('Rectangle', <Square size={18} />, () => pick('box'), { pressed: tool === 'box' })}
      {button('Make unreadable', <Grid3x3 size={18} />, () => pick('blur'), {
        pressed: tool === 'blur',
      })}
    </>
  )
  /** The tools as on a phone: a few, and what belongs to one of them only after a tap on it. */
  const phoneBar = tool ? (
    <div className="stage-bar" role="toolbar" aria-label="Edit the photo">
      {tool === 'crop' ? (
        button('Rotate', <RotateCw size={18} />, rotate)
      ) : (
        <>
          <button type="button" className="btn" onClick={() => setTool(null)}>
            Done
          </button>
          {tool !== 'text' && <div className="stage-tools">{marks}</div>}
        </>
      )}
      <div className="stage-tools">
        {undoButton}
        {redoButton}
      </div>
    </div>
  ) : (
    <div className="stage-bar">
      {close}
      <div className="stage-tools" role="toolbar" aria-label="Edit the photo">
        {saveButton}
        {photo && (
          <>
            {hdButton}
            {button('Crop', <Crop size={20} />, () => pick('crop'))}
            {emojiToggle}
            {button('Text', <span className="text-mark">Aa</span>, () => pick('text'))}
            {button('Draw', <Pencil size={20} />, () => pick('draw'))}
          </>
        )}
      </div>
    </div>
  )

  return (
    <section
      ref={root}
      className="file-stage"
      aria-label="Preview before sending"
      tabIndex={-1}
      data-tool={tool ?? undefined}
      onKeyDown={onKeyDown}
    >
      {phone ? (
        phoneBar
      ) : (
        <div className="stage-bar">
          <div className="stage-tools">
            {close}
            {photo && (
              <>
                {undoButton}
                {redoButton}
              </>
            )}
          </div>
          {photo && (
            <div className="stage-tools" role="toolbar" aria-label="Edit the photo">
              {button('Crop', <Crop size={18} />, () => pick('crop'), { pressed: tool === 'crop' })}
              {button('Rotate', <RotateCw size={18} />, rotate)}
              {button('Filters', <Blend size={18} />, toggleFilters, { pressed: filters })}
              {marks}
              {button('Text', <Type size={18} />, () => pick('text'), { pressed: tool === 'text' })}
              {emojiToggle}
            </div>
          )}
          <div className="stage-tools end">
            {isImage && button('Copy', <Copy size={18} />, () => void copy())}
            {hdButton}
            {saveButton}
          </div>
        </div>
      )}
      <div className="stage-options">
        {tool === 'crop' && (
          <>
            <button type="button" className="btn" onClick={() => setTool(null)}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={finishCrop}>
              Crop
            </button>
          </>
        )}
        {(tool === 'draw' || tool === 'text' || tool === 'box') && (
          <>
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                className="stage-color"
                aria-label={c.label}
                title={c.label}
                aria-pressed={color === c.value}
                style={{ background: c.value }}
                // Text that is being typed takes the colour too, so the field stays open.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setColor((lastColor = c.value))}
              />
            ))}
            <span className="stage-line" aria-hidden="true" />
            {STEPS.map((s) => (
              <button
                key={s.step}
                type="button"
                className="stage-step"
                aria-label={s.label}
                title={s.label}
                aria-pressed={step === s.step}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setStep((lastStep = s.step))}
              >
                <i style={{ width: 5 + s.step * 5, height: 5 + s.step * 5 }} />
              </button>
            ))}
          </>
        )}
      </div>
      <div
        className="stage-view"
        onPointerDown={(e) => {
          swipe.current = phone && e.isPrimary ? { x: e.clientX, y: e.clientY } : null
        }}
        onPointerUp={endSwipe}
        onPointerCancel={() => (swipe.current = null)}
      >
        {photo ? (
          <PhotoEditor
            photo={photo}
            edits={edits.now}
            tool={tool}
            color={color}
            step={step}
            crop={crop}
            onCrop={setCrop}
            onChange={change}
          />
        ) : shown && isVideo ? (
          <video src={item.preview ?? undefined} controls onError={() => setBroken(true)} />
        ) : shown ? (
          <img src={item.preview ?? undefined} alt="" onError={() => setBroken(true)} />
        ) : (
          card
        )}
      </div>
      {photo && filters && !tool && <Filters photo={photo} edits={edits.now} onChange={change} />}
      {phone && photo && !tool && (
        <div className="stage-hint">
          {past && undoButton}
          <button type="button" aria-expanded={filters} onClick={toggleFilters}>
            <ChevronUp size={18} aria-hidden="true" />
            {filters ? 'Hide filters' : 'Swipe up for filters'}
          </button>
        </div>
      )}
      {emoji && emojiButton.current && (
        <Floating
          anchor={{ el: emojiButton.current }}
          label="Emoji"
          className="float-picker"
          onClose={() => setEmoji(false)}
        >
          <EmojiGrid onPick={addEmoji} />
        </Floating>
      )}
    </section>
  )
}
