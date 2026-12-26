import {
  Check,
  ExternalLink,
  GitBranch,
  Play,
  SendHorizontal,
  Settings2,
  Square,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Chat, Coder, CoderAction, CoderQuestion, CoderRequest } from '@/api/types'
import { bridgeError } from '@/lib/ai'
import { td } from '@/lib/i18n'
import { isComposing } from '@/lib/keys'
import { useT3 } from '@/lib/t3'
import { useStore } from '@/store'
import { errorMessage } from '../dialogs/kit'
import { ACCESS, modelName } from './choices'
import { act, loadChoices, useCoder, useCoders } from './useCoder'

const STATUS: Record<Coder['status'], string> = {
  idle: 'Nothing to do',
  queued: 'Starts soon',
  working: 'Working',
  waiting: 'Waits for you',
  done: 'Done',
  stopped: 'Stopped',
  failed: 'Failed',
}

/** How the coding agent of this chat is doing, and what you can do about it. Above the composer. */
export function AgentBar({ chat, chatKey }: { chat: Chat; chatKey: string }) {
  const coder = useCoder(chat)
  const choices = useCoders((s) => s.choices[chat.account_id])
  const control = !!coder?.control
  const t3 = useT3()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (control && !choices) void loadChoices(chat.account_id).catch(() => undefined)
  }, [control, choices, chat.account_id])
  if (!coder) return null

  const run = async (action: CoderAction): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await act(chat.id, action)
    } catch (error) {
      useStore.getState().showToast(errorMessage(error), { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const { status, request, plan, queued } = coder
  const running = status === 'working' || status === 'waiting' || status === 'queued'
  const open = (): void => {
    const thread = {
      id: coder.thread_id,
      environment: coder.environment_id,
      title: '',
      project: '',
    }
    void window.atrium
      ?.t3Open('', thread)
      .catch((error: unknown) =>
        useStore
          .getState()
          .showToast(bridgeError(error, 'Could not open T3 Code.'), { tone: 'error' }),
      )
  }
  const access = ACCESS.find((a) => a.value === coder.access)?.label

  return (
    <section className="agent-bar" aria-label="Coding agent">
      {request && (
        <Request key={request.id} request={request} control={control} busy={busy} run={run} />
      )}
      {plan && !request && (
        <div className="agent-card">
          <b>The plan is ready</b>
          <pre className="agent-plan scroll">{plan}</pre>
          {control && (
            <>
              <p className="fine">Write a message to change the plan.</p>
              <div className="agent-choices">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void run({ do: 'build' })}
                >
                  Carry out the plan
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {queued.length > 0 && (
        <ul className="agent-queue" aria-label="Waiting messages">
          {queued.map((q) => (
            <li key={q.id}>
              <span className="truncate">{q.text}</span>
              {control && (
                <>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label="Send now"
                    title="Send now"
                    disabled={busy}
                    onClick={() => void run({ do: 'send-queued', id: q.id })}
                  >
                    <SendHorizontal size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label="Do not send"
                    title="Do not send"
                    disabled={busy}
                    onClick={() => void run({ do: 'drop-queued', id: q.id })}
                  >
                    <X size={14} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="agent-line">
        <span className="agent-status" role="status">
          {status === 'working' || status === 'queued' ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <span className="agent-dot" data-status={status} aria-hidden="true" />
          )}
          <span className="truncate">{STATUS[status]}</span>
        </span>
        {coder.project && (
          <span className="agent-place truncate">
            {coder.project}
            {coder.branch && (
              <>
                <GitBranch size={12} aria-hidden="true" />
                {coder.branch}
              </>
            )}
          </span>
        )}
        <span className="agent-tools">
          {control && (
            <button
              type="button"
              className="agent-tool agent-how"
              title="Model and access"
              onClick={() => useStore.getState().openDialog({ type: 'coder', chatId: chat.id })}
            >
              <Settings2 size={14} aria-hidden="true" />
              <span className="truncate">
                {modelName(choices ?? null, coder.model)} · {access}
                {coder.planning && ` · ${PLAN_FIRST}`}
              </span>
            </button>
          )}
          {t3 && (
            <button
              type="button"
              className="agent-tool"
              aria-label="Open in T3 Code"
              title="Open in T3 Code"
              onClick={open}
            >
              <ExternalLink size={14} aria-hidden="true" />
            </button>
          )}
          {control && coder.held && queued.length > 0 && !running && (
            <button
              type="button"
              className="agent-tool"
              disabled={busy}
              onClick={() => void run({ do: 'resume-queue' })}
            >
              <Play size={13} aria-hidden="true" /> Go on with the queue
            </button>
          )}
          {control && running && (
            <button
              type="button"
              className="agent-tool stop"
              disabled={busy}
              onClick={() => void run({ do: 'stop' })}
            >
              <Square size={12} aria-hidden="true" /> Stop
            </button>
          )}
          {control && !running && !chat.archived && (
            <button
              type="button"
              className="agent-tool"
              title="Done with this thread: it goes to the archive, and is settled in T3 Code"
              onClick={() => useStore.getState().archive(chatKey)}
            >
              <Check size={14} aria-hidden="true" /> Settle
            </button>
          )}
        </span>
      </div>
      {status === 'failed' && coder.error && <p className="agent-error">{td(coder.error)}</p>}
    </section>
  )
}

const PLAN_FIRST = 'Plan first'

interface RequestProps {
  request: CoderRequest
  control: boolean
  busy: boolean
  run: (action: CoderAction) => Promise<void>
}

function Request({ request, control, busy, run }: RequestProps) {
  if (request.kind === 'questions') {
    return <Questions request={request} control={control} busy={busy} run={run} />
  }
  return (
    <div className="agent-card" role="group" aria-label="The agent asks for permission">
      <b>{request.kind === 'approval' ? 'May the agent do this?' : 'The agent waits in T3 Code'}</b>
      {request.prompt && <pre className="agent-prompt scroll">{request.prompt}</pre>}
      {request.reason && <p>{request.reason}</p>}
      {request.kind === 'elsewhere' && (
        <p className="fine">This can only be answered in T3 Code itself, on your computer.</p>
      )}
      {control && request.kind === 'approval' && (
        <div className="agent-choices">
          {request.decisions?.map((d, i) => (
            <button
              key={d.id}
              type="button"
              className={i === 0 ? 'btn primary' : 'btn'}
              title={d.warning}
              disabled={busy}
              onClick={() => void run({ do: 'decide', id: request.id, decision: d.id })}
            >
              {td(d.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Questions({ request, control, busy, run }: RequestProps) {
  const questions = request.questions ?? []
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [own, setOwn] = useState<Record<string, string>>({})
  const answerOf = (q: CoderQuestion): string | string[] | undefined => {
    const typed = own[q.id]?.trim()
    const list = picked[q.id] ?? []
    if (q.multiple) {
      const all = typed ? [...list, typed] : list
      return all.length > 0 ? all : undefined
    }
    return typed || list[0]
  }
  const send = (answers: Record<string, string | string[]>): void =>
    void run({ do: 'answer', id: request.id, answers })
  const first = questions[0]
  // One question with one answer needs no second click.
  const direct = questions.length === 1 && !first?.multiple
  const ready = questions.every((q) => q.optional || answerOf(q) !== undefined)
  const submit = (): void => {
    if (!ready || busy) return
    send(
      Object.fromEntries(
        questions.flatMap((q) => {
          const answer = answerOf(q)
          return answer === undefined ? [] : [[q.id, answer] as const]
        }),
      ),
    )
  }
  const pick = (q: CoderQuestion, value: string): void => {
    if (direct) return send({ [q.id]: value })
    if (!q.multiple) setOwn((o) => ({ ...o, [q.id]: '' }))
    setPicked((p) => {
      const list = p[q.id] ?? []
      const on = list.includes(value)
      const next = on ? list.filter((v) => v !== value) : q.multiple ? [...list, value] : [value]
      return { ...p, [q.id]: next }
    })
  }
  const typing = questions.some((q) => q.own && !!own[q.id]?.trim())
  return (
    <div className="agent-card" role="group" aria-label="The agent has a question">
      <div className="agent-questions scroll">
        {questions.map((q) => (
          <div key={q.id} className="agent-question" role="group" aria-label={q.question}>
            <b>{q.question}</b>
            {q.multiple && <span className="fine">More than one is possible.</span>}
            <div className="agent-options">
              {q.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={direct ? undefined : !!picked[q.id]?.includes(o.value)}
                  disabled={!control || busy}
                  onClick={() => pick(q, o.value)}
                >
                  <span>{o.label}</span>
                  {o.description && <small>{o.description}</small>}
                </button>
              ))}
            </div>
            {q.own && control && (
              <input
                className="input"
                value={own[q.id] ?? ''}
                placeholder="Another answer"
                aria-label="Another answer"
                disabled={busy}
                onChange={(e) => {
                  setOwn({ ...own, [q.id]: e.target.value })
                  if (!q.multiple) setPicked({ ...picked, [q.id]: [] })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isComposing(e.nativeEvent)) submit()
                }}
              />
            )}
          </div>
        ))}
      </div>
      {control && (
        <div className="agent-choices">
          {(!direct || typing) && (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !ready}
              onClick={submit}
            >
              Answer
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run({ do: 'dismiss', id: request.id })}
          >
            Skip
          </button>
        </div>
      )}
    </div>
  )
}
