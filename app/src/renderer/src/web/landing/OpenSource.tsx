import { Mark } from './Mark'
import scene from './scene.ts?raw'

const outside = { target: '_blank', rel: 'noreferrer' } as const
const CODE = scene.split('\n').slice(0, 200).join('\n')

/** That everybody may read the code, with the code of this page's own arches in an arch. */
export function OpenSource({ repo }: { repo: string }) {
  return (
    <section className="land-open land-wide">
      <figure>
        <div className="land-code" aria-hidden="true" translate="no">
          <pre>{CODE}</pre>
        </div>
        <figcaption>
          <a href={`${repo}/blob/main/app/src/renderer/src/web/landing/scene.ts`} {...outside}>
            The code that draws the arches on this page
          </a>
        </figcaption>
      </figure>
      <div className="land-copy">
        <h2>Open source, every stone of it.</h2>
        <p>You do not have to take our word for it. Look for yourself how Atrium is built.</p>
        <dl>
          <div>
            <dt>Read it</dt>
            <dd>All of the code is public, under the AGPL.</dd>
          </div>
          <div>
            <dt>Make it yours</dt>
            <dd>Change it, build it yourself, or run the server on your own machine.</dd>
          </div>
          <div>
            <dt>Build along</dt>
            <dd>Report a bug, share an idea or send an improvement.</dd>
          </div>
        </dl>
        <a className="land-btn solid" href={repo} {...outside}>
          <Mark of="github" />
          View on GitHub
        </a>
      </div>
    </section>
  )
}
