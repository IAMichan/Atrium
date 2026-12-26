import { useEffect, useMemo, useState } from 'react'
import { getClient } from '@/api/session'
import type { CoderAccess, CoderChoices, CoderModel } from '@/api/types'
import { td } from '@/lib/i18n'
import { newTxnId } from '@/lib/id'
import { useStore } from '@/store'
import {
  Buttons,
  closeDialog,
  Empty,
  ErrorLine,
  errorMessage,
  Loading,
  Modal,
  useAction,
} from '../dialogs/kit'
import { Segmented } from '../settings-parts/kit'
import { ACCESS, firstModel, settingsOf, withModel } from './choices'
import { act, loadChoices, T3CODE, useCoder } from './useCoder'

function useChoices(accountId: string | undefined): {
  choices: CoderChoices | null
  problem: string | null
} {
  const [state, setState] = useState<{ id: string; choices?: CoderChoices; problem?: string }>()
  useEffect(() => {
    if (!accountId) return
    let live = true
    loadChoices(accountId).then(
      (choices) => live && setState({ id: accountId, choices }),
      (error: unknown) => live && setState({ id: accountId, problem: errorMessage(error) }),
    )
    return () => {
      live = false
    }
  }, [accountId])
  const now = state?.id === accountId ? state : undefined
  return { choices: now?.choices ?? null, problem: now?.problem ?? null }
}

interface HowProps {
  choices: CoderChoices
  model: CoderModel | null
  onModel: (model: CoderModel) => void
  access: CoderAccess
  onAccess: (access: CoderAccess) => void
  planning: boolean
  onPlanning: (on: boolean) => void
}

/** Which model an agent has and what it may do, for a new agent and for one that is there. */
function How({ choices, model, onModel, access, onAccess, planning, onPlanning }: HowProps) {
  const settings = model ? settingsOf(choices, model) : []
  const set = (id: string, value: string | boolean): void => {
    if (!model) return
    const options = settings.map((s) => ({ id: s.id, value: s.id === id ? value : s.chosen }))
    onModel({ ...model, options })
  }
  return (
    <>
      <label className="when-field">
        <span>Model</span>
        <select
          className="input"
          value={model ? JSON.stringify([model.provider, model.model]) : ''}
          onChange={(e) => {
            const [provider, id] = JSON.parse(e.target.value) as [string, string]
            onModel(withModel(choices, provider, id, model ?? undefined))
          }}
        >
          {choices.providers.map((p) => (
            <optgroup key={p.id} label={p.name}>
              {p.models.map((m) => (
                <option key={m.id} value={JSON.stringify([p.id, m.id])}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {settings.map((s) =>
        s.choices ? (
          <label key={s.id} className="when-field">
            <span>{td(s.name)}</span>
            <select
              className="input"
              value={String(s.chosen)}
              onChange={(e) => set(s.id, e.target.value)}
            >
              {s.choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label key={s.id} className="dlg-check">
            <input
              type="checkbox"
              checked={s.chosen === true}
              onChange={(e) => set(s.id, e.target.checked)}
            />
            {td(s.name)}
          </label>
        ),
      )}
      <div className="dlg-options">
        <span className="dlg-label">What it may do</span>
        <Segmented label="What it may do" value={access} options={ACCESS} onChange={onAccess} />
        <span className="dlg-meta">{ACCESS.find((a) => a.value === access)?.hint}</span>
      </div>
      <label className="dlg-check">
        <input type="checkbox" checked={planning} onChange={(e) => onPlanning(e.target.checked)} />
        Make a plan first and change nothing yet
      </label>
    </>
  )
}

/** The model of an agent, what it may do, and what a message does while it works. */
export function CoderDialog({ chatId }: { chatId: string }) {
  const chat = useStore((s) => s.chats[chatId])
  const coder = useCoder(chat)
  const { choices, problem } = useChoices(chat?.account_id)
  const [model, setModel] = useState<CoderModel>()
  const [access, setAccess] = useState<CoderAccess>()
  const [planning, setPlanning] = useState<boolean>()
  const [delivery, setDelivery] = useState<'steer' | 'queue'>()
  const { busy, error, run } = useAction()

  const save = (): void => {
    if (!coder) return
    void run(async () => {
      const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
      if (model && !same(model, coder.model)) await act(chatId, { do: 'model', model })
      if (access && access !== coder.access) await act(chatId, { do: 'access', access })
      if (planning !== undefined && planning !== coder.planning)
        await act(chatId, { do: 'planning', planning })
      if (delivery && delivery !== coder.delivery) await act(chatId, { do: 'delivery', delivery })
      closeDialog()
    })
  }

  return (
    <Modal
      label="Model and access"
      title="Model and access"
      sub="For this agent, from its next message on."
      width={480}
      onClose={closeDialog}
      onSubmit={save}
      busy={busy}
      error={error ?? problem}
      foot={
        <Buttons onClose={closeDialog} label="Save" busy={busy} disabled={!choices || !coder} />
      }
    >
      {(!choices || !coder) && !problem && <Loading />}
      {choices && coder && (
        <>
          <How
            choices={choices}
            model={model ?? coder.model}
            onModel={setModel}
            access={access ?? coder.access}
            onAccess={setAccess}
            planning={planning ?? coder.planning}
            onPlanning={setPlanning}
          />
          <div className="dlg-options">
            <span className="dlg-label">A message while it works</span>
            <Segmented
              label="A message while it works"
              value={delivery ?? coder.delivery}
              options={[
                { value: 'steer', label: 'Goes to it at once' },
                { value: 'queue', label: 'Waits until it is done' },
              ]}
              onChange={setDelivery}
            />
          </div>
        </>
      )}
    </Modal>
  )
}

/** Starts a coding agent on one of the computers with T3 Code. */
export function NewCoderDialog() {
  const accounts = useStore((s) => s.accounts)
  const all = useMemo(
    () =>
      Object.values(accounts).filter(
        (a) => a.network === T3CODE && (a.state === 'connected' || a.state === 'backfilling'),
      ),
    [accounts],
  )
  const [accountId, setAccountId] = useState(all[0]?.id)
  const { choices, problem } = useChoices(accountId)
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<string>()
  const [ownModel, setModel] = useState<CoderModel>()
  const [ownAccess, setAccess] = useState<CoderAccess>()
  const [planning, setPlanning] = useState(false)
  const [ownWorktree, setWorktree] = useState<boolean>()
  // The same for every try, so that a second one after a lost answer starts nothing twice.
  const [key] = useState(newTxnId)
  const { busy, error, run } = useAction()

  const project = choices?.projects.find((p) => p.id === chosen) ?? choices?.projects[0]
  const model = ownModel ?? (choices && project ? firstModel(choices, project.id) : null)
  const access = ownAccess ?? choices?.access ?? 'approval-required'
  const worktree = ownWorktree ?? project?.worktree ?? choices?.worktree ?? false
  const ready = !!accountId && !!project && !!model && !!choices?.control && text.trim() !== ''

  const start = (): void => {
    if (!ready || !model) return
    void run(async () => {
      const chat = await getClient().startCoder(accountId, {
        project: project.id,
        text: text.trim(),
        model,
        access,
        planning,
        worktree,
        client_txn_id: key,
      })
      const s = useStore.getState()
      s.adoptChats([chat])
      closeDialog()
      s.openChat(chat.id)
    }, 'Could not start the agent.')
  }

  return (
    <Modal
      label="New agent"
      title="New agent"
      sub={choices ? `It works on ${choices.name}, in T3 Code.` : undefined}
      width={520}
      onClose={closeDialog}
      onSubmit={start}
      busy={busy}
      error={error}
      foot={<Buttons onClose={closeDialog} label="Start" busy={busy} disabled={!ready} />}
    >
      {all.length === 0 && <Empty>T3 Code is not connected right now.</Empty>}
      {all.length > 1 && (
        <label className="when-field">
          <span>Computer</span>
          <select
            className="input"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value)
              setChosen(undefined)
              setModel(undefined)
              setAccess(undefined)
              setWorktree(undefined)
            }}
          >
            {all.map((a) => (
              <option key={a.id} value={a.id}>
                {a.custom_name || a.display_name}
              </option>
            ))}
          </select>
        </label>
      )}
      {problem && <ErrorLine text={problem} />}
      {accountId && !choices && !problem && <Loading />}
      {choices && !choices.control && (
        <Empty>You can only read the agents of this computer here.</Empty>
      )}
      {choices?.control && !project && <Empty>Add a project in T3 Code first.</Empty>}
      {choices?.control && project && (
        <>
          <label className="dlg-field when-field">
            <span>What should it do?</span>
            <textarea
              className="input dlg-textarea"
              rows={4}
              data-autofocus
              autoFocus
              value={text}
              maxLength={120_000}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <label className="when-field">
            <span>Project</span>
            <select
              className="input"
              value={project.id}
              onChange={(e) => {
                setChosen(e.target.value)
                setModel(undefined)
                setWorktree(undefined)
              }}
            >
              {choices.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <How
            choices={choices}
            model={model}
            onModel={setModel}
            access={access}
            onAccess={setAccess}
            planning={planning}
            onPlanning={setPlanning}
          />
          <label className="dlg-check">
            <input
              type="checkbox"
              checked={worktree}
              onChange={(e) => setWorktree(e.target.checked)}
            />
            In a copy of the project (a worktree), apart from your own work
          </label>
        </>
      )}
    </Modal>
  )
}
