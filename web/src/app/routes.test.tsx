import { renderToStaticMarkup } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { SessionProvider } from '../session/session-context.js'
import { PageHeader } from '../shell/page-header.js'
import type { Feature } from './feature.js'
import { collectFeatures, features as discovered } from './features.js'
import { signedInRoutes, signedOutRoutes, trainingOnlyRoutes } from './routes.js'
import { renderSignedIn, renderSignedOut } from './test-render.js'

async function landing(routes: ReturnType<typeof signedOutRoutes>, path: string): Promise<string> {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  await new Promise<void>((resolve) => {
    if (router.state.initialized) resolve()
    else router.subscribe((state) => state.initialized && resolve())
  })
  return `${router.state.location.pathname}${router.state.location.search}`
}

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const employee: Session = {
  person: { ...fixtureSession.person, name: 'Rui Pacheco', preferredName: null },
  roles: ['employee'],
}

const features: Feature[] = [
  {
    id: 'people',
    routes: [
      { path: 'people', element: <PageHeader title="Pessoas" /> },
      { path: 'people/:personId', element: <PageHeader title="Uma pessoa" /> },
    ],
    nav: [{ slot: 'people', to: '/people' }],
  },
  {
    id: 'me',
    routes: [{ path: 'me/data', element: <PageHeader title="Meus dados" /> }],
    nav: [{ slot: 'my_data', to: '/me/data' }],
  },
  {
    id: 'open',
    routes: [],
    publicRoutes: [{ path: '/open/:slug', element: <h1 className="open-page">Página aberta</h1> }],
  },
]

describe('signed in shell', () => {
  it('renders the feature page inside the shell with the menu item lit', () => {
    const html = renderSignedIn('/people/42', peopleTeam, features)
    expect(html).toContain('<h1>Uma pessoa</h1>')
    expect(html).toContain('class="on" aria-current="page" href="/people"')
    expect(html).toContain('<main id="content" class="main" tabindex="-1">')
    expect(html).toContain('href="#content">Pular para o conteúdo</a>')
  })

  it('shows the people team the mode switch on Gente e DP and their name with the team', () => {
    const html = renderSignedIn('/people', peopleTeam, features)
    expect(html).toContain('<legend class="e-visually-hidden">Visão</legend>')
    expect(html).toContain('aria-pressed="true" class="on">Gente e DP</button>')
    expect(html).toContain('aria-pressed="false">Eu</button>')
    expect(html).toContain('Marta · Gente')
    expect(html).toMatch(/aria-haspopup="menu"[^>]*class="sb-me"/)
    expect(html).toContain('<h2 class="sb-grp" id="nav-group-base">Base</h2>')
  })

  it('switches the menu to Eu on a page of the Eu menu', () => {
    const html = renderSignedIn('/me/data', peopleTeam, features)
    expect(html).toContain('aria-pressed="true" class="on">Eu</button>')
    expect(html).toContain('class="sb-me on"')
    expect(html).not.toContain('href="/people"')
    expect(html).toContain('Marta Quintela')
  })

  it('gives an employee only the Eu menu, without the switch', () => {
    const html = renderSignedIn('/me/data', employee, features)
    expect(html).not.toContain('Gente e DP')
    expect(html).not.toContain('href="/people"')
    expect(html).toContain('Rui Pacheco')
  })

  it('answers an unknown address inside the shell', () => {
    const html = renderSignedIn('/nowhere', peopleTeam, features)
    expect(html).toContain('Não achamos esta página')
    expect(html).toContain('href="/" data-discover="true">Voltar ao início</a>')
  })

  it('says the screens are coming when no feature registered a page', () => {
    expect(renderSignedIn('/', peopleTeam, [])).toContain('As telas chegam aos poucos')
  })

  it('keeps the shell and says the page failed when a page breaks', async () => {
    const broken: Feature = {
      id: 'broken',
      routes: [
        {
          path: 'broken',
          loader: () => {
            throw new Error('page broke')
          },
          element: <PageHeader title="Nunca aparece" />,
        },
      ],
    }
    const router = createMemoryRouter(signedInRoutes([...features, broken]), { initialEntries: ['/broken'] })
    await new Promise<void>((resolve) => {
      if (router.state.initialized) resolve()
      else router.subscribe((state) => state.initialized && resolve())
    })
    const html = renderToStaticMarkup(
      <SessionProvider session={peopleTeam}>
        <RouterProvider router={router} />
      </SessionProvider>,
    )
    expect(html).toContain('<main id="content" class="main" tabindex="-1">')
    expect(html).toContain('href="/people"')
    expect(html).toContain('<div class="e-body" role="alert">')
    expect(html).toContain('Esta página não abriu')
    expect(html).toContain('>Recarregar</button>')
    expect(html).not.toContain('Nunca aparece')
  })
})

describe('before the company opening', () => {
  const open = (path: string) => {
    const router = createMemoryRouter(trainingOnlyRoutes(discovered), { initialEntries: [path] })
    return renderToStaticMarkup(
      <SessionProvider session={{ ...employee, leads: true, trainingOnly: true }}>
        <RouterProvider router={router} />
      </SessionProvider>,
    )
  }

  it('shows the training and no other item in the menu', () => {
    const html = open('/me/tracks')
    expect(html).toContain('href="/me/tracks"')
    expect(html).not.toContain('Não achamos esta página')
    expect([...html.matchAll(/<li><a [^>]*href="([^"]+)"/g)].map((match) => match[1])).toEqual(['/me/tracks'])
  })

  it.each(['/me/feedback', '/people', '/leadership', '/tracks', '/tracks/security/people', '/me/tracksx'])(
    'says that %s is not open yet',
    (path) => {
      expect(open(path)).toContain('A Colmeia ainda não abriu para toda a empresa')
    },
  )

  it('takes the old training address to the track of the person', async () => {
    expect(await landing(trainingOnlyRoutes(discovered), '/tracks/security')).toBe(
      '/me/tracks?track=security',
    )
  })
})

describe('signed out', () => {
  it('offers Google sign-in through the auth module', () => {
    const html = renderSignedOut('/sign-in')
    expect(html).toContain('<h1 class="e-h1">Entrar na Colmeia</h1>')
    expect(html).toContain('href="/auth/google/start"')
    expect(html).not.toContain('role="alert"')
  })

  it('explains why the auth module refused the sign-in', () => {
    expect(renderSignedOut('/sign-in?auth_error=not_registered')).toContain(
      'role="alert">Seu e-mail ainda não está cadastrado na Colmeia. Fale com o time de Gente.</p>',
    )
    expect(renderSignedOut('/sign-in?auth_error=invalid_state')).toContain(
      'role="alert">Não deu para entrar. Tente de novo.</p>',
    )
  })
})

describe('public pages', () => {
  it('serves a public page to a signed-out visitor without asking to sign in', () => {
    const html = renderSignedOut('/open/sdr', features)
    expect(html).toBe('<h1 class="open-page">Página aberta</h1>')
  })

  it('serves the same public page outside the shell to a signed-in viewer', () => {
    const html = renderSignedIn('/open/sdr', peopleTeam, features)
    expect(html).toBe('<h1 class="open-page">Página aberta</h1>')
  })

  it('still sends a signed-out visitor of a private page to sign-in', async () => {
    expect(await landing(signedOutRoutes(features), '/people')).toBe('/sign-in?return_to=%2Fpeople')
    expect(await landing(signedOutRoutes(features), '/open/sdr')).toBe('/open/sdr')
  })
})

describe('redirects', () => {
  it('sends a signed-out viewer to sign-in, keeping the page and the refusal from the auth module', async () => {
    expect(await landing(signedOutRoutes(), '/people')).toBe('/sign-in?return_to=%2Fpeople')
    expect(await landing(signedOutRoutes(), '/?auth_error=not_registered')).toBe(
      '/sign-in?auth_error=not_registered',
    )
  })

  it('sends a signed-in viewer away from sign-in', async () => {
    expect(await landing(signedInRoutes(features), '/sign-in')).toBe('/')
  })
})

describe('collectFeatures', () => {
  it('orders features by folder and refuses a repeated id', () => {
    const a: Feature = { id: 'a', routes: [] }
    const b: Feature = { id: 'b', routes: [] }
    expect(collectFeatures({ '../features/b/feature.tsx': b, '../features/a/feature.tsx': a })).toEqual([
      a,
      b,
    ])
    expect(() => collectFeatures({ x: a, y: { ...a } })).toThrow('feature a is registered twice')
  })

  it('discovers the features in web/src/features', () => {
    expect(new Set(discovered.map((feature) => feature.id)).size).toBe(discovered.length)
  })
})
