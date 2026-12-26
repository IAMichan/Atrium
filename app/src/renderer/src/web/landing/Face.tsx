interface Look {
  back: string
  skin: string
  hair: string
  top: string
  long?: boolean
  bun?: boolean
  beard?: boolean
  glasses?: boolean
}

/** The people of the sample chats (core/internal/demo/portraits.go), drawn by hand. Nobody real. */
const LOOKS = {
  sanne: { back: '#fde2cf', skin: '#f4c9ac', hair: '#d9a05b', top: '#2f6f73', long: true },
  tom: { back: '#d5e6f7', skin: '#f1c3a2', hair: '#a3562e', top: '#274c77', beard: true },
  emma: {
    back: '#fbe7b8',
    skin: '#f7d2b9',
    hair: '#b4532a',
    top: '#3f5d3a',
    long: true,
    glasses: true,
  },
  jonas: { back: '#d8edeb', skin: '#f3c9ab', hair: '#e3c07c', top: '#3b3f4a', glasses: true },
  priya: { back: '#f6dcc8', skin: '#bc8157', hair: '#1c1412', top: '#12806a', bun: true },
  ben: { back: '#d3ebd9', skin: '#7a4b2e', hair: '#120d0b', top: '#f0e6d8' },
} satisfies Record<string, Look>

export type Person = keyof typeof LOOKS

export function Face({ who }: { who: Person }) {
  const look: Look = LOOKS[who]
  return (
    <svg className="land-face" viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" fill={look.back} />
      {look.long && <path d="M28 44a22 22 0 0 1 44 0v26q0 8-6 9H34q-6-1-6-9z" fill={look.hair} />}
      {look.bun && <circle cx="50" cy="19" r="8" fill={look.hair} />}
      <path d="M16 104q0-31 27-33h14q27 2 27 33z" fill={look.top} />
      <path d="M42.5 58h15v13a7.5 7.5 0 0 1-15 0z" fill={look.skin} />
      <path d="M42.5 63q7.5 6 15 0v3q-7.5 6-15 0z" opacity=".12" />
      <ellipse cx="50" cy="47" rx="17" ry="20" fill={look.skin} />
      {look.beard && (
        <path d="M33 47q3 6 7 6.5 10-4 20 0 4-.5 7-6.5 1 21-17 21T33 47z" fill={look.hair} />
      )}
      <path d="M31 47q-3-27 19-27t19 27q-3-3-4-10-12 1-19-5-4 5-10 6-2 5-5 9z" fill={look.hair} />
      <circle cx="43.4" cy="47" r="1.7" fill="#261e1e" />
      <circle cx="56.6" cy="47" r="1.7" fill="#261e1e" />
      <path d="M45 56.5q5 5.5 10 0z" fill={look.beard ? '#fff' : '#a84646'} />
      {look.glasses && (
        <g fill="none" stroke="#343034" strokeWidth="1.2">
          <circle cx="43.4" cy="47" r="5" />
          <circle cx="56.6" cy="47" r="5" />
          <path d="M48.4 46.5h3.2" />
        </g>
      )}
    </svg>
  )
}
