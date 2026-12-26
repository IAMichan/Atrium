import { describe, expect, it } from 'vitest'
import type { CoderChoices } from '@/api/types'
import { firstModel, modelName, settingsOf, withModel } from './choices'

const effort = (value: string, ...all: string[]) => ({
  id: 'effort',
  name: 'Effort',
  value,
  choices: all.map((v) => ({ value: v, label: v.toUpperCase() })),
})

const choices: CoderChoices = {
  name: 'PC',
  control: true,
  access: 'auto',
  worktree: false,
  projects: [
    { id: 'p', name: 'P', model: { provider: 'b', model: 'b1' } },
    { id: 'q', name: 'Q', model: { provider: 'gone', model: 'x' } },
  ],
  providers: [
    {
      id: 'a',
      name: 'A',
      models: [
        { id: 'a1', name: 'A one', options: [effort('low', 'low', 'high')] },
        { id: 'a2', name: 'A two', default: true, options: [effort('mid', 'mid', 'high')] },
      ],
    },
    {
      id: 'b',
      name: 'B',
      models: [{ id: 'b1', name: 'B one', options: [{ id: 'fast', name: 'Fast' }] }],
    },
  ],
}

describe('the model of a coding agent', () => {
  it('starts with that of the project, and else with one that is there', () => {
    expect(firstModel(choices, 'p')).toEqual({
      provider: 'b',
      model: 'b1',
      options: [{ id: 'fast', value: false }],
    })
    expect(firstModel(choices, 'q')?.model).toBe('a2')
    expect(firstModel({ ...choices, providers: [] }, 'p')).toBeNull()
  })
  it('keeps a setting that the next model has too, and leaves one that it does not have', () => {
    const high = withModel(choices, 'a', 'a1', {
      provider: 'a',
      model: 'a2',
      options: [{ id: 'effort', value: 'high' }],
    })
    expect(high.options).toEqual([{ id: 'effort', value: 'high' }])
    const low = { provider: 'a', model: 'a1', options: [{ id: 'effort', value: 'low' }] }
    expect(withModel(choices, 'a', 'a2', low).options).toEqual([{ id: 'effort', value: 'mid' }])
  })
  it('has a name that a person knows', () => {
    expect(modelName(choices, { provider: 'a', model: 'a1' })).toBe('A one · LOW')
    expect(modelName(null, { provider: 'a', model: 'a1' })).toBe('a1')
    expect(settingsOf(choices, { provider: 'x', model: 'y' })).toEqual([])
  })
})
