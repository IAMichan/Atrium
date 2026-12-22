import logo from './atrium.svg'

/** The same arch and speech bubble used for the desktop icon. */
export function Logo({ size = 32 }: { size?: number }) {
  return <img src={logo} width={size} height={size} alt="" aria-hidden="true" />
}
