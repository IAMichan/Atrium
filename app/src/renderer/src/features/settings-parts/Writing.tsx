import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { newTxnId } from '@/lib/id'
import { UNDO_SECONDS, snippetName, type Snippet } from '@/lib/prefs'
import { useStore } from '@/store'
import { Group, Problem, Row, Segmented } from './kit'

const UNDO = UNDO_SECONDS.map((v) => ({ value: v, label: v === 0 ? 'Off' : `${v} s` }))

export function WritingSettings() {
  const undoSend: number = useStore((s) => s.prefs.undoSend)
  return (
    <>
      <Group>
        <Row
          id="undo-send"
          title="Undo send"
          hint="Messages wait this long before they go out, so you can take one back."
        >
          <Segmented
            label="Undo send"
            value={undoSend}
            options={UNDO}
            onChange={(v) => useStore.getState().setPref('undoSend', v)}
          />
        </Row>
      </Group>
      <Snippets />
    </>
  )
}

function Snippets() {
  const snippets = useStore((s) => s.prefs.snippets)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const save = (next: Snippet[]): void => useStore.getState().setPref('snippets', next)

  return (
    <Group title="Snippets">
      <div className="srow stacked" id="s-snippets">
        <div className="srow-text">
          <b>Text you use often</b>
          <span>Type a slash and the name in the composer to insert it, for example /thanks.</span>
        </div>
      </div>
      {snippets.map((s) =>
        editing === s.id ? (
          <SnippetForm
            key={s.id}
            snippet={s}
            others={snippets.filter((x) => x.id !== s.id)}
            onCancel={() => setEditing(null)}
            onSave={(v) => {
              save(snippets.map((x) => (x.id === s.id ? v : x)))
              setEditing(null)
            }}
          />
        ) : (
          <div className="srow account" key={s.id}>
            <div className="srow-text">
              <b>/{s.name}</b>
              <span className="truncate">{s.text.replace(/\s+/g, ' ')}</span>
            </div>
            <div className="srow-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label={`Edit ${s.name}`}
                onClick={() => setEditing(s.id)}
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${s.name}`}
                onClick={() => save(snippets.filter((x) => x.id !== s.id))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ),
      )}
      {editing === 'new' ? (
        <SnippetForm
          snippet={{ id: newTxnId(), name: '', text: '' }}
          others={snippets}
          onCancel={() => setEditing(null)}
          onSave={(v) => {
            save([...snippets, v])
            setEditing(null)
          }}
        />
      ) : (
        <div className="srow">
          <button type="button" className="btn" onClick={() => setEditing('new')}>
            <Plus size={15} /> Add snippet
          </button>
        </div>
      )}
    </Group>
  )
}

function SnippetForm({
  snippet,
  others,
  onSave,
  onCancel,
}: {
  snippet: Snippet
  others: Snippet[]
  onSave: (s: Snippet) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(snippet.name)
  const [text, setText] = useState(snippet.text)
  const clean = snippetName(name)
  const clash = others.some((o) => o.name === clean)
  const valid = clean !== '' && text.trim() !== '' && !clash
  const submit = (): void => {
    if (valid) onSave({ ...snippet, name: clean, text: text.trim() })
  }
  return (
    <form
      className="srow stacked snippet-form"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label>
        <span>Name</span>
        <input
          className="input"
          autoFocus
          value={name}
          maxLength={30}
          placeholder="thanks"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        <span>Text</span>
        <textarea
          className="input dlg-textarea"
          rows={3}
          value={text}
          placeholder="Thanks, that works for me!"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit()
          }}
        />
      </label>
      {clash && <Problem text="You already have a snippet with this name." />}
      <div className="dlg-inline-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={!valid}>
          Save
        </button>
      </div>
    </form>
  )
}
