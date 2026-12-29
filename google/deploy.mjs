import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { compile, publicSettings } from './build.mjs'
import { checkBuild } from './check-build.mjs'
import { setTimeout as wait } from 'node:timers/promises'

const cli = 'node_modules/firebase-tools/lib/bin/firebase.js'
const recorded = '.deploy-project.json'
const production = 'fretroom-b4428cdf'

export function releaseCommit(env) {
  if (!env.GITHUB_ACTIONS) return
  if (
    env.GITHUB_REPOSITORY_ID !== '1503920097' ||
    env.GITHUB_REPOSITORY_OWNER_ID !== '37934059' ||
    env.GITHUB_WORKFLOW_REF !==
      'wpulier/fretroom-sdk/.github/workflows/fretroom.yml@refs/heads/main' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) ||
    env.FRETROOM_PROJECT !== production ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA)
  )
    throw Error('Only the Fretroom release workflow on main can publish.')
  return env.GITHUB_SHA
}

// The reserved Hosting endpoint supplies public app settings. This keeps
// project management and API-key lookup permissions out of the release role.
export async function productionSettings() {
  const r = await fetch('https://' + production + '.firebaseapp.com/__/firebase/init.json', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw Error('Unable to load the Firebase Hosting web configuration.')
  const config = publicSettings(await r.json())
  if (
    config.projectId !== production ||
    config.appId !== '1:395715575773:web:7b937b46e7b5461d9a0034'
  )
    throw Error('Unexpected Firebase app for Fretroom.')
  return config
}

function firebase(...args) {
  const json = args.includes('--json')
  const output = execFileSync(
    process.execPath,
    [cli, ...args, '--non-interactive'],
    {
      stdio: json ? ['ignore', 'pipe', 'inherit'] : 'inherit',
      encoding: 'utf8',
    },
  )
  if (json) return JSON.parse(output).result
}

async function release() {
  if (!existsSync('../dist/space.json')) throw Error('Build the SDK first.')
  if (process.argv.slice(2).some((arg) => !['--hosting-only', '--verify-only'].includes(arg)))
    throw Error('Usage: node deploy.mjs [--hosting-only | --verify-only]')
  if (process.argv.includes('--verify-only')) {
    await compile(await productionSettings())
    const local = checkBuild(production)
    return verify(local.cloud.origin, local)
  }
  const commit = releaseCommit(process.env)
  const hostingOnly = process.argv.includes('--hosting-only')
  if (commit && !hostingOnly) throw Error('Automation can only deploy Hosting.')
  const saved =
    existsSync(recorded) && JSON.parse(readFileSync(recorded, 'utf8'))
  const create = !saved && !process.env.FRETROOM_PROJECT
  if (hostingOnly && create)
    throw Error('Choose the existing Fretroom project before updating Hosting.')
  const project =
    saved?.project ||
    process.env.FRETROOM_PROJECT ||
    'fretroom-' + crypto.randomUUID().slice(0, 8)
  if (
    !/^fretroom[a-z0-9-]{0,21}[a-z0-9]$/.test(project) ||
    (process.env.FRETROOM_PROJECT && process.env.FRETROOM_PROJECT !== project)
  )
    throw Error('Choose one dedicated Fretroom project per checkout.')
  if (create) {
    console.log(
      'Creating a Fretroom project on Spark, without billing. Project ID ' +
        project,
    )
    firebase('projects:create', project, '--display-name', 'Fretroom')
    writeFileSync(recorded, JSON.stringify({ project }), { flag: 'wx' })
  }
  const run = (...args) => firebase(...args, '--project', project)
  let config
  if (commit) {
    config = await productionSettings()
  } else {
    const apps = run('apps:list', '--json')
    const name = 'Fretroom Studio'
    if (
      apps.length > 1 ||
      (apps.length &&
        (apps[0].displayName !== name || apps[0].platform !== 'WEB')) ||
      (!apps.length && (hostingOnly || (!saved && !create)))
    )
      throw Error(
        'Use a dedicated project created by this launcher. No existing app has been changed.',
      )
    const app = apps[0] || run('apps:create', 'WEB', name, '--json')
    config = publicSettings(
      run('apps:sdkconfig', 'WEB', app.appId, '--json').sdkConfig,
    )
  }
  await compile(config)
  const local = checkBuild(project)
  if (commit) {
    local.releaseCommit = commit
    writeFileSync('web/space.json', JSON.stringify(local))
  }
  const host = local.cloud.origin
  const file = '.deploy-' + crypto.randomUUID() + '.json'
  const targets = JSON.parse(readFileSync('firebase.json', 'utf8'))
  targets.auth = {
    providers: {
      googleSignIn: {
        oAuthBrandDisplayName: 'Fretroom',
        supportEmail:
          process.env.FRETROOM_SUPPORT_EMAIL || 'support@' + config.authDomain,
        authorizedRedirectUris: [host + '/__/auth/handler'],
      },
    },
  }
  targets.hosting.site = project
  const selected = hostingOnly ? { hosting: targets.hosting } : targets
  writeFileSync(file, JSON.stringify(selected), { flag: 'wx', mode: 0o600 })
  try {
    // Apply the private rules and Google sign-in before exposing the page.
    if (!hostingOnly) {
      run('deploy', '--config', file, '--only', 'firestore')
      run('deploy', '--config', file, '--only', 'auth')
    }
    run('deploy', '--config', file, '--only', 'hosting')
  } finally {
    unlinkSync(file)
  }
  console.log('Published ' + host + '/playground.html')
  // Allow cached files to converge. Never repeat the deploy on a failed read.
  for (const delay of [0, 3000, 10000, 20000]) {
    if (delay) await wait(delay)
    try {
      return await verify(host, local)
    } catch (error) {
      if (delay === 20000) throw error
      console.warn('Rechecking the published site.', error.message)
    }
  }
}

export async function verify(host, local) {
  const read = async (path) => {
    const r = await fetch(host + '/' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!r.ok) throw Error('HTTP ' + r.status + ' for ' + path)
    return r.text()
  }
  const config = JSON.parse(await read('space.json'))
  if (
    config.cloud?.origin !== host ||
    config.version !== local.version ||
    config.sha256 !== local.sha256 ||
    (local.releaseCommit && config.releaseCommit !== local.releaseCommit) ||
    Object.keys(local.cloud.settings).some(
      (key) => config.cloud.settings[key] !== local.cloud.settings[key],
    )
  )
    throw Error('The public files do not match this release.')
  await Promise.all(
    [
      'playground.html',
      'index.html',
      'startup.js',
      'welcome.css',
      'welcome.svg',
      'SKILL.md',
      'account.js',
      'tools.json',
      'control.js',
      'space.js',
      'library.js',
      'cloud.js',
      'sdk/guitar.js',
      'downloads/SHA256SUMS',
    ].map(async (path) => {
      if ((await read(path)) !== readFileSync('web/' + path, 'utf8'))
        throw Error('Published ' + path + ' does not match this release.')
    }),
  )
  const endpoint =
    'https://firestore.googleapis.com/v1/projects/' +
    config.cloud.settings.projectId +
    '/databases/(default)/documents/users/fretroom-access-check/music'
  const response = await fetch(endpoint, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (
    response.status !== 403 ||
    (await response.json()).error?.status !== 'PERMISSION_DENIED'
  )
    throw Error('Could not verify that signed-out library reads are denied.')
  console.log(
    'Verified Fretroom ' +
      config.version +
      ' on ' +
      host +
      ' including the studio, assistant tools, account bundle and signed-out denial.',
  )
  if (/^[a-f0-9]{40}$/.test(config.releaseCommit))
    console.log('Live commit ' + config.releaseCommit)
  console.log(
    'Open ' +
      host +
      '/playground.html#connect to test sign-in and assistant access.',
  )
}

if (import.meta.main)
  release().catch((error) => {
    if (error.stdout) {
      try {
        console.error(JSON.parse(error.stdout).error)
      } catch {}
    }
    console.error(error.message)
    if (existsSync(recorded))
      console.error(
        'Resume from this checkout. The project ID is saved in google/' +
          recorded,
      )
    process.exitCode = 1
  })
