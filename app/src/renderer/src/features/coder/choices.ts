import type { CoderAccess, CoderChoices, CoderModel, CoderModelEntry } from '@/api/types'

export const ACCESS: { value: CoderAccess; label: string; hint: string }[] = [
  {
    value: 'approval-required',
    label: 'Ask first',
    hint: 'It asks before it runs a command or changes a file.',
  },
  {
    value: 'auto-accept-edits',
    label: 'Edit files',
    hint: 'It changes files by itself, and asks before other things.',
  },
  { value: 'auto', label: 'Auto', hint: 'It decides itself what is safe, and asks for the rest.' },
  {
    value: 'full-access',
    label: 'Full access',
    hint: 'It never asks, and can do everything that you can do on that computer.',
  },
]

type Choices = Pick<CoderChoices, 'providers'>

const entryOf = (choices: Choices, model: CoderModel): CoderModelEntry | undefined =>
  choices.providers.find((p) => p.id === model.provider)?.models.find((m) => m.id === model.model)

/** The settings that belong to a model, with what is chosen for each. */
export function settingsOf(
  choices: Choices,
  model: CoderModel,
): (NonNullable<CoderModelEntry['options']>[number] & { chosen: string | boolean })[] {
  return (entryOf(choices, model)?.options ?? []).map((o) => {
    const own = model.options?.find((x) => x.id === o.id)?.value
    const known = own !== undefined && (!o.choices || o.choices.some((c) => c.value === own))
    return { ...o, chosen: known ? own : (o.value ?? o.choices?.[0]?.value ?? false) }
  })
}

/** Another model. A setting that both have, such as the effort, stays as it was. */
export function withModel(
  choices: Choices,
  provider: string,
  id: string,
  before?: CoderModel,
): CoderModel {
  const model = { provider, model: id, options: before?.options }
  const options = settingsOf(choices, model).map((s) => ({ id: s.id, value: s.chosen }))
  return { provider, model: id, ...(options.length > 0 && { options }) }
}

/** The model a new agent starts with: that of the project, the usual one, or the first there is. */
export function firstModel(choices: CoderChoices, projectId: string): CoderModel | null {
  const wanted = [choices.projects.find((p) => p.id === projectId)?.model, choices.model]
  const found = wanted.find((m) => m && entryOf(choices, m))
  if (found) return withModel(choices, found.provider, found.model, found)
  const provider = choices.providers[0]
  const entry = provider?.models.find((m) => m.default) ?? provider?.models[0]
  return provider && entry ? withModel(choices, provider.id, entry.id) : null
}

/** "Opus · High", or what the core calls it while the names are not known. */
export function modelName(choices: Choices | null, model: CoderModel): string {
  if (!choices) return model.model
  const parts = settingsOf(choices, model).flatMap(
    (s) => s.choices?.find((c) => c.value === s.chosen)?.label ?? [],
  )
  return [entryOf(choices, model)?.name ?? model.model, ...parts].join(' · ')
}
