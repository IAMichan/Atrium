import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SecretName } from '@shared/ipc'
import { askAi } from '@/lib/ai'
import { useStore } from '@/store'
import { Group, Problem, Row, TextSetting, hasBridge } from './kit'

function SecretRow({
  id,
  name,
  title,
  hint,
  children,
}: {
  id: string
  name: SecretName
  title: string
  hint: string
  children?: React.ReactNode
}) {
  const aiUrl = useStore((s) => s.prefs.aiUrl)
  const [saved, setSaved] = useState<boolean | null>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.atrium
      ?.hasSecret(name)
      .then(setSaved)
      .catch(() => setSaved(false))
  }, [name])

  const store = async (next: string): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.atrium?.setSecret(name, next, name === 'ai' ? aiUrl : undefined)
      setSaved(next !== '')
      setValue('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not store the key. Try again.')
    }
    setBusy(false)
  }

  return (
    <Row id={id} title={title} hint={hint} stacked>
      <form
        className="secret"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void store(value.trim())
        }}
      >
        <input
          className="input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label={`${title} key`}
          placeholder={saved ? 'Paste a new key to replace it' : 'Paste your key'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !value.trim()}>
          Save key
        </button>
        {saved && (
          <button type="button" className="btn" disabled={busy} onClick={() => void store('')}>
            Remove
          </button>
        )}
      </form>
      <span className="secret-state">
        {saved ? (
          <>
            <Check size={14} aria-hidden="true" /> Key saved on this computer
          </>
        ) : saved === false ? (
          'No key saved. This stays off until you add one.'
        ) : (
          ' '
        )}
      </span>
      {error && <Problem text={error} />}
      {children}
    </Row>
  )
}

const checkUrl = (v: string): string | null => {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
      ? null
      : 'Use an address that starts with https://'
  } catch {
    return 'That is not a web address. Example: https://api.openai.com/v1'
  }
}

export function ExtrasSettings() {
  const prefs = useStore((s) => s.prefs)
  const { setPref } = useStore.getState()
  const secrets = hasBridge('hasSecret') && hasBridge('setSecret')
  const [test, setTest] = useState<{ busy: boolean; ok: boolean; text: string | null }>({
    busy: false,
    ok: false,
    text: null,
  })

  const check = async (): Promise<void> => {
    setTest({ busy: true, ok: false, text: null })
    try {
      await askAi('Reply with the single word OK.', 'Ping')
      setTest({ busy: false, ok: true, text: 'The service answered.' })
    } catch (e) {
      setTest({
        busy: false,
        ok: false,
        text: e instanceof Error ? e.message : 'The service did not answer.',
      })
    }
  }

  return (
    <>
      <Group
        title="AI help"
        hint="Summarise a chat, translate a message and turn voice messages into text. It uses a service you choose, with your own key."
      >
        <TextSetting
          id="ai-url"
          title="Service address"
          hint="Any service that works like the OpenAI API."
          value={prefs.aiUrl}
          validate={checkUrl}
          onCommit={(v) => setPref('aiUrl', v)}
        />
        <TextSetting
          id="ai-model"
          title="Model"
          hint="The model used for summaries and translations."
          value={prefs.aiModel}
          validate={(v) => (v ? null : 'Enter a model name.')}
          onCommit={(v) => setPref('aiModel', v)}
        />
        <TextSetting
          id="ai-transcribe"
          title="Voice message model"
          hint="Used to turn voice messages into text."
          value={prefs.transcribeModel}
          validate={(v) => (v ? null : 'Enter a model name.')}
          onCommit={(v) => setPref('transcribeModel', v)}
        />
        <TextSetting
          id="ai-language"
          title="Language"
          hint="Summaries and translations are written in this language."
          value={prefs.language}
          validate={(v) => (v ? null : 'Enter a language.')}
          onCommit={(v) => setPref('language', v)}
        />
        {secrets ? (
          <SecretRow
            id="ai-key"
            name="ai"
            title="AI key"
            hint="Stored encrypted by your operating system and kept for the service address above. If you change the address, save the key again. It is never shown again."
          >
            <div className="secret">
              <button
                type="button"
                className="btn"
                disabled={test.busy}
                onClick={() => void check()}
              >
                {test.busy ? 'Checking…' : 'Check the connection'}
              </button>
              {test.text &&
                (test.ok ? (
                  <span className="secret-state">{test.text}</span>
                ) : (
                  <Problem text={test.text} />
                ))}
            </div>
          </SecretRow>
        ) : (
          <Row title="AI key" hint="Adding a key needs the desktop app." />
        )}
      </Group>
      <Group title="GIFs">
        {secrets ? (
          <SecretRow
            id="giphy-key"
            name="giphy"
            title="Giphy key"
            hint="Lets you search GIFs from the message box. Optional: without a key the GIF button stays hidden."
          />
        ) : (
          <Row title="Giphy key" hint="Adding a key needs the desktop app." />
        )}
      </Group>
    </>
  )
}
