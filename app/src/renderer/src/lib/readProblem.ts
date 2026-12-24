import { ApiError } from '@/api/client'

/**
 * Why a setting that the core keeps could not be read. The chats can come from another Atrium, such
 * as the one in the cloud. When that has an older version it does not know a new setting: it then
 * answers 403 to an address it does not know, and trying again does not help.
 */
export const readProblem = (error: unknown): string =>
  error instanceof ApiError && (error.status === 403 || error.status === 404)
    ? 'Your chats come from an Atrium with an older version, which does not have this setting yet. Update that one first.'
    : 'Could not read this setting.'
