import { useEffect } from 'react'
import type { AgentRequest } from '@/api/types'
import { actCopy } from '@/lib/agentAct'
import { networkInfo } from '@/lib/networks'
import { useStore } from '@/store'
import { ActQuestion } from './AgentAct'
import { Modal, useAction } from './dialogs/kit'
import { MailQuestion, mailQuestionTitle } from './mail/MailQuestion'

/** Asks the person about what an AI agent wants, one question at a time. */
export function AgentRequests() {
  const request = useStore((s) => s.agentRequests.find((r) => r.status === 'waiting'))
  // Never on top of something the person is doing.
  const busy = useStore(
    (s) => !s.loaded || s.dialog !== null || s.login.network !== null || s.agentLogin !== null,
  )
  const name = useStore((s) => (request ? networkInfo(s.networks, request.network).name : ''))
  const id = request?.id
  const action = request?.action
  const mail = request?.action.startsWith('mail_') ? mailQuestionTitle(request) : null
  const act = request?.act
  const preview = useStore((s) => s.prefs.notificationPreview)

  useEffect(() => {
    if (!id || document.hasFocus()) return
    window.atrium?.notify({
      title: 'Your AI agent has a question',
      body:
        mail ??
        (action === 'act'
          ? act && preview
            ? actCopy(act).title
            : 'It wants to do something for you.'
          : action === 'level'
            ? 'It asks if it may do more in Atrium.'
            : action === 'move'
              ? 'Bring your accounts over?'
              : action === 'remove'
                ? `Remove a ${name} account?`
                : `Add a ${name} account?`),
      chatId: '',
    })
  }, [id, action, act, preview, name, mail])

  if (!request || busy) return null
  if (mail) return <MailQuestion key={request.id} request={request} />
  if (request.act) return <ActQuestion key={request.id} request={request} act={request.act} />
  if (request.action === 'level') return <LevelQuestion key={request.id} request={request} />
  return <Question key={request.id} request={request} name={name} />
}

/** A yes here changes what agents may do. The core does that, for the level in the request. */
function LevelQuestion({ request }: { request: AgentRequest }) {
  const { answerAgent } = useStore.getState()
  const { busy, error, run } = useAction()
  const title =
    request.level === 'read'
      ? 'Let AI agents read your chats?'
      : 'Let AI agents read and change your chats?'
  const answer = (status: 'accepted' | 'declined') => (): void =>
    void run(async () => void (await answerAgent(request, status)))
  return (
    <Modal
      label={title}
      title={title}
      sub={
        request.level === 'read'
          ? 'They can then read and search all your chats and files, and see your settings. They change nothing.'
          : 'They can then read all your chats and files, tidy up and change settings. Before a message is sent, or anything else that other people can notice, Atrium shows it to you and asks.'
      }
      width={420}
      onClose={answer('declined')}
      onSubmit={answer('accepted')}
      busy={busy}
      error={error}
      foot={
        <>
          <button
            type="button"
            className="btn"
            data-autofocus=""
            disabled={busy}
            onClick={answer('declined')}
          >
            Not now
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Allow
          </button>
        </>
      }
    >
      <p>
        This stays on until you change it in Settings, AI and speech. What an agent reads goes to
        the AI service it uses.
      </p>
    </Modal>
  )
}

function Question({ request, name }: { request: AgentRequest; name: string }) {
  const { acceptAgentLogin, answerAgent, removeAccount, showToast } = useStore.getState()
  const account = useStore((s) => (request.account_id ? s.accounts[request.account_id] : undefined))
  const { busy, error, run } = useAction()
  const remove = request.action === 'remove'
  const who = account?.custom_name || account?.display_name || account?.handle
  const count = request.accounts?.length ?? 0
  const title = remove
    ? `Remove this ${name} account?`
    : request.action === 'move'
      ? 'Bring your accounts over?'
      : `Add a ${name} account?`
  const text = remove
    ? `Your AI agent asks to remove ${who ?? 'this account'}. Atrium signs out and deletes its chats from this computer. Your messages stay on ${name} itself.`
    : `${
        request.source === 'beeper'
          ? 'Your AI agent asks to connect the accounts you have in Beeper. Atrium reads that list after you approve it in Beeper.'
          : request.action === 'move'
            ? `Your AI agent asks to connect ${count} ${count === 1 ? 'account' : 'accounts'}. You can change the list first.`
            : 'Your AI agent asks for this.'
      } You sign in here in Atrium. The agent does not see your passwords or codes.`

  const yes = (): void =>
    void run(async () => {
      if (!remove) return acceptAgentLogin(request)
      if (request.account_id) await removeAccount(request.account_id)
      await answerAgent(request, 'done')
      showToast(`Removed ${who ?? `the ${name} account`}`)
    })
  const no = (): void => {
    void run(async () => void (await answerAgent(request, 'declined')))
  }

  return (
    <Modal
      label={title}
      title={title}
      sub={text}
      width={420}
      onClose={no}
      onSubmit={yes}
      busy={busy}
      error={error}
      foot={
        <>
          <button
            type="button"
            className="btn"
            data-autofocus={remove ? '' : undefined}
            disabled={busy}
            onClick={no}
          >
            Not now
          </button>
          <button
            type="submit"
            className={`btn ${remove ? 'danger solid' : 'primary'}`}
            data-autofocus={remove ? undefined : ''}
            disabled={busy}
          >
            {remove ? 'Remove account' : 'Continue'}
          </button>
        </>
      }
    >
      {null}
    </Modal>
  )
}
