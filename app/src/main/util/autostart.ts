/** The Linux autostart entry (freedesktop). Pure text, the caller writes the file. */
export function desktopEntry(exec: string, args: string[]): string {
  const quote = (part: string): string =>
    `"${part.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Atrium',
    'Comment=One calm inbox for all your chats and mail',
    `Exec=${[exec, ...args].map(quote).join(' ')}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}
