import { net } from 'electron'
import type { CoreConnection, SecretName } from '../shared/ipc'
import { problemOf } from './backup'
import type { Secrets } from './secrets'
import { KEY_MOVED, originForKey } from './util/keyOrigin'

/**
 * Moves a key to the always-on Atrium that the chats come from, so it works on every device. The
 * core passes it on, sealed; the page never sees it. It stays here when that fails.
 */
export async function shareSecret(
  secrets: Secrets,
  name: SecretName,
  address: unknown,
  core: CoreConnection | null,
): Promise<void> {
  if (!core) throw new Error('Atrium is still starting. Try again in a moment.')
  const value = await secrets.get(name)
  if (!value) throw new Error('No key saved. This stays off until you add one.')
  if (name === 'ai') {
    const bound = originForKey(address)
    if ('error' in bound) throw new Error(bound.error)
    if (bound.origin !== (await secrets.origin(name))) throw new Error(KEY_MOVED)
  }
  const response = await net.fetch(`${core.baseUrl}/v1/keys/${name}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${core.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(name === 'ai' ? { value, url: address } : { value }),
    redirect: 'manual',
  })
  if (response.status !== 200)
    throw new Error(await problemOf(response, 'Could not store the key. Try again.'))
  await secrets.set(name, '')
}
