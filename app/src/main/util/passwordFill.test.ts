import { describe, expect, it } from 'vitest'
import {
  asksPasskey,
  choicesFor,
  isRef,
  parseLogins,
  parseSecrets,
  sameSite,
  siteOf,
} from './passwordFill'

const ACCOUNT = 'UYV7DSFKZRE7ZNLT2QH4CQLTCA'
const item = (id: string, username: string, ...urls: string[]) => ({
  id,
  title: `Login ${id.slice(0, 3)}`,
  additional_information: username,
  urls: urls.map((href) => ({ href })),
})
const A = 'a'.repeat(26)
const B = 'b'.repeat(26)
const C = 'c'.repeat(26)

describe('sameSite', () => {
  it('lets Microsoft sign in at one place', () => {
    expect(sameSite('https://login.microsoftonline.com/x', 'https://login.live.com')).toBe(true)
    expect(sameSite('https://login.microsoftonline.com/', 'outlook.office.com')).toBe(true)
    expect(sameSite('https://accounts.google.com/', 'https://mail.google.com')).toBe(true)
  })
  it('does not fall for a name that only looks alike', () => {
    expect(sameSite('https://login.microsoftonline.com.evil.nl/', 'https://login.live.com')).toBe(
      false,
    )
    expect(sameSite('https://microsoftonline.com.evil.nl/', 'https://microsoftonline.com')).toBe(
      false,
    )
    expect(sameSite('https://evil.co.uk/', 'https://good.co.uk')).toBe(false)
    expect(sameSite('https://a.example.co.uk/', 'https://example.co.uk')).toBe(true)
  })
  it('knows a sign-in page from what customers of Microsoft put online', () => {
    expect(sameSite('https://login.windows.net/x', 'https://login.live.com')).toBe(true)
    for (const host of ['evil.blob.core.windows.net', 'evil.z6.web.core.windows.net'])
      expect(sameSite(`https://${host}/`, 'https://login.microsoftonline.com')).toBe(false)
  })
  it('never types into an insecure page or a bare address that merely ends alike', () => {
    expect(sameSite('http://login.live.com/', 'https://login.live.com')).toBe(false)
    expect(sameSite('https://user:pw@login.live.com/', 'https://login.live.com')).toBe(false)
    expect(sameSite('https://10.0.0.1/', 'https://192.0.0.1')).toBe(false)
    expect(sameSite('https://10.0.0.1/', 'https://10.0.0.1')).toBe(true)
    expect(siteOf('login.microsoftonline.com')).toBe('microsoftonline.com')
  })
})

describe('logins', () => {
  const logins = parseLogins(ACCOUNT, [
    item(A, 'organisatie@sgpj.nl', 'https://login.microsoftonline.com'),
    item(B, 'relaties@sgpj.nl', 'https://login.microsoftonline.com'),
    item(C, 'organisatie@sgpj.nl', 'https://example.com'),
    { id: 'bad id', title: 'x' },
  ])
  it('reads the list and leaves out what is not right', () => {
    expect(logins.map((l) => l.ref)).toEqual([
      `${ACCOUNT}:${A}`,
      `${ACCOUNT}:${B}`,
      `${ACCOUNT}:${C}`,
    ])
    expect(parseLogins('x', [item(A, '')])).toEqual([])
  })
  it('fills by itself when exactly one login is this mailbox, and otherwise asks', () => {
    const page = 'https://login.microsoftonline.com/common'
    const one = choicesFor(logins, page, 'Organisatie@sgpj.nl')
    expect(one.auto).toBe(`${ACCOUNT}:${A}`)
    expect(one.options.map((o) => o.ref)).toEqual([`${ACCOUNT}:${A}`, `${ACCOUNT}:${B}`])
    expect(choicesFor(logins, page, 'iemand@sgpj.nl').auto).toBeNull()
    expect(choicesFor(logins, 'https://example.org/', 'organisatie@sgpj.nl').options).toEqual([])
  })
  it('checks a reference', () => {
    expect(isRef(`${ACCOUNT}:${A}`)).toBe(true)
    for (const bad of ['', 'x', `${ACCOUNT}:${A}:x`, '--help:abc', `${ACCOUNT}:${A};rm`, 5])
      expect(isRef(bad)).toBe(false)
  })
})

describe('parseSecrets', () => {
  it('takes the username, the password and the code that is valid now', () => {
    const got = parseSecrets({
      urls: [{ href: 'https://login.microsoftonline.com' }],
      fields: [
        { purpose: 'USERNAME', value: 'a@b.nl' },
        { purpose: 'PASSWORD', value: 'pw' },
        { type: 'OTP', value: 'otpauth://x', totp: '123456' },
        { type: 'OTP', totp: 'nope' },
      ],
    })
    expect(got).toEqual({
      username: 'a@b.nl',
      password: 'pw',
      code: '123456',
      urls: ['https://login.microsoftonline.com'],
    })
    expect(parseSecrets({ fields: [{ purpose: 'USERNAME', value: 'a' }] })).toBeNull()
    expect(parseSecrets(null)).toBeNull()
  })
})

describe('what 1Password says', () => {
  it('is turned into a sentence without the secret in it', async () => {
    const { friendly, OnePassword } = await import('../onePassword')
    expect(friendly('[ERROR] 2026/12/23 08:28:13 account is not signed in', false)).toMatch(
      /Integrate/,
    )
    expect(friendly('', true)).toMatch(/Allow Atrium/)
    expect(
      friendly(
        '[ERROR] 2026/12/24 19:13:21 connecting to desktop app: cannot connect to 1Password app, make sure it is running',
        false,
      ),
    ).toMatch(/unlock it.*crash reporter/)
    expect(friendly('[ERROR] 2026/12/23 08:28:13 vault "X" not found', false)).toBe(
      'vault "X" not found',
    )
    const calls: string[][] = []
    const op = new OnePassword(async (args) => {
      calls.push(args)
      if (args[0] === 'account')
        return JSON.stringify([{ account_uuid: ACCOUNT }, { account_uuid: 'Z'.repeat(26) }])
      if (args[0] === 'item' && args[1] === 'list')
        return args.includes(ACCOUNT)
          ? JSON.stringify([item(A, 'a@b.nl', 'https://login.live.com')])
          : Promise.reject(new Error('not ready'))
      return JSON.stringify({ fields: [{ purpose: 'PASSWORD', value: 'pw' }], urls: [] })
    })
    // One account that does not answer does not stop the other.
    expect((await op.logins()).map((l) => l.ref)).toEqual([`${ACCOUNT}:${A}`])
    // One that has what is needed stops the rest: each account is a question of the 1Password app.
    calls.length = 0
    await op.logins((l) => l.length > 0)
    expect(calls.filter((c) => c[1] === 'list' && c[0] === 'item')).toHaveLength(1)
    await op.secrets(`${ACCOUNT}:${A}`)
    expect(calls.at(-1)).toEqual([
      'item',
      'get',
      A,
      '--account',
      ACCOUNT,
      '--format',
      'json',
      '--reveal',
    ])
    await expect(op.secrets('--help:x')).rejects.toThrow(/not a login/)
  })
})

it('knows the passkey page of Microsoft', () => {
  expect(asksPasskey('https://login.microsoft.com/common/bridge/fido')).toBe(true)
  expect(asksPasskey('https://login.microsoftonline.com/common/login')).toBe(false)
  expect(asksPasskey('https://evil.example.com/common/fido/get')).toBe(false)
})
