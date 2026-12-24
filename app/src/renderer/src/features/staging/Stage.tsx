import {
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
  Type,
  Undo2,
  X,
} from 'lucide-react'
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { EmojiGrid } from '@/components/EmojiGrid'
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
  redo,
  sizeAfter,
  undo,
  type Box,
  type Edit,
  type History,
  type Step,
} from './edits'
import { PhotoEditor, usePhoto, type Tool } from './PhotoEditor'
import type { PendingFile } from './pendingFile'

const COLORS = [
  { name: 'Red', value: '#e5382b' },
  { name: 'Orange', value: '#f59e0b' },
  { name: 'Yellow', value: '#fde047' },
  { name: 'Green', value: '#22c55e' },
  { name: 'Blue', value: '#3b82f6' },
  { name: 'White', value: '#ffffff' },
  { name: 'Black', value: '#000000' },
]
const STEPS: { step: Step; name: string }[] = [
  { step: 0, name: 'Small' },
  { step: 1, name: 'Normal' },
  { step: 2, name: 'Large' },
]

// The same colour and size for the next photo.
let lastColor = '#e5382b'
let lastStep: Step = 1

interface Props {
  item: PendingFile
  onEdits: (item: PendingFile, edits: History) => void
  onClose: () => void
  onSend: () => void
}

/** What you are about to send, large, where the messages were. A photo can be changed first. */
export function Stage({ item, onEdits, onClose, onSend }: Props) {
  const { file, edits } = item
  const photo = usePhoto(canEdit(file) ? file : null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [color, setColor] = useState(lastColor)
  const [step, setStep] = useState<Step>(lastStep)
  const [crop, setCrop] = useState<Box | null>(null)
  const [emoji, setEmoji] = useState(false)
  const [broken, setBroken] = useState(false)
  const root = useRef<HTMLElement>(null)
  const emojiButton = useRef<HTMLButtonElement>(null)
  const { showToast } = useStore.getState()

  const change = (now: Edit[]): void => onEdits(item, commit(edits, now))
  const go = (to: History): void => {
    setTool(null)
    if (to !== edits) onEdits(item, to)
  }
  const pick = (next: Tool): void => {
    setTool(tool === next ? null : next)
    if (next === 'crop' && photo) setCrop({ x: 0, y: 0, ...sizeAfter(photo, edits.now) })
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
    try {
      const url = URL.createObjectURL((await bake(file, edits.now)).file)
      await copyPicture({ url })
      URL.revokeObjectURL(url)
    } catch {
      showToast('Could not copy', { tone: 'error' })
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

  return (
    <section
      ref={root}
      className="file-stage"
      aria-label="Preview before sending"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="stage-bar">
        <div className="stage-tools">
          {button('Do not send', <X size={18} />, onClose)}
          {photo && (
            <>
              {button('Undo', <Undo2 size={18} />, () => go(undo(edits)), {
                disabled: edits.past.length === 0,
              })}
              {button('Redo', <Redo2 size={18} />, () => go(redo(edits)), {
                disabled: edits.future.length === 0,
              })}
            </>
          )}
        </div>
        {photo && (
          <div className="stage-tools" role="toolbar" aria-label="Edit the photo">
            {button('Crop', <Crop size={18} />, () => pick('crop'), { pressed: tool === 'crop' })}
            {button('Rotate', <RotateCw size={18} />, () => {
              setTool(null)
              change([...edits.now, { type: 'rotate' }])
            })}
            {button('Draw', <Pencil size={18} />, () => pick('draw'), {
              pressed: tool === 'draw',
            })}
            {button('Text', <Type size={18} />, () => pick('text'), { pressed: tool === 'text' })}
            {button('Rectangle', <Square size={18} />, () => pick('box'), {
              pressed: tool === 'box',
            })}
            {button('Make unreadable', <Grid3x3 size={18} />, () => pick('blur'), {
              pressed: tool === 'blur',
            })}
            <button
              ref={emojiButton}
              type="button"
              className="icon-btn"
              aria-label="Emoji"
              title="Emoji"
              aria-expanded={emoji}
              onClick={() => setEmoji((open) => !open)}
            >
              <Smile size={18} />
            </button>
          </div>
        )}
        <div className="stage-tools end">
          {isImage && button('Copy', <Copy size={18} />, () => void copy())}
          {button('Save', <Download size={18} />, () => void save())}
        </div>
      </div>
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
                aria-label={c.name}
                title={c.name}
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
                aria-label={s.name}
                title={s.name}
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
      <div className="stage-view">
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
