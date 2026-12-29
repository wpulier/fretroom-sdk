// The only tool available before consent can ask the user to connect. It takes
// no arguments and returns neither identity nor library or player information.
const $ = (id) => document.getElementById(id)
export const supported = () =>
  typeof navigator.modelContext?.registerTool === 'function'

export async function offerConnection(request) {
  if (!supported()) return
  const controller = new AbortController()
  addEventListener('pagehide', () => controller.abort(), { once: true })
  try {
    await navigator.modelContext.registerTool(
      {
        name: 'connect_fretroom',
        description:
          'Only when the user asks for live editing or access to My Music, show Fretroom’s permission prompt. Wait for them to approve it, then check capabilities. Do not click consent buttons yourself.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        async execute() {
          const status = request()
          return {
            content: [{ type: 'text', text: JSON.stringify({ status }) }],
          }
        },
      },
      { signal: controller.signal },
    )
  } catch {
    // The explicit link and the account menu still work.
    controller.abort()
  }
}

// Assistant permission is scoped to a single page and signed-in user. Google
// sign-in, a URL visit or an agent's request cannot grant this permission.
export function browserControl(panel, add, issue, ownsSession) {
  let grant,
    run,
    menu,
    space,
    card,
    notice,
    denied = false
  function disconnect() {
    grant?.abort()
    grant = undefined
    $('connect').dataset.connected = 'false'
    if (menu) menu.textContent = 'Connect assistant'
    notice?.remove()
    card?.remove()
    card = undefined
  }
  addEventListener('pagehide', disconnect)

  async function allow(message, button) {
    const controller = new AbortController()
    const { signal } = controller
    grant = controller
    const check = () => {
      if (signal.aborted || !ownsSession())
        throw Error('Assistant disconnected.')
    }
    let chain = Promise.resolve(),
      ready = false
    try {
      const response = await fetch('./tools.json', { signal })
      if (!response.ok) throw Error()
      const schemas = await response.json()
      check()
      for (const { name, description, inputSchema } of schemas) {
        check()
        await navigator.modelContext.registerTool(
          {
            name,
            description,
            inputSchema,
            execute(args) {
              const invoke = async () => {
                check()
                if (!ready)
                  throw Error('Still connecting. Try again in a moment.')
                const result = await run({ tool: name, args })
                check()
                if (
                  ['save_music', 'apply', 'open'].includes(name) &&
                  result.ok !== false
                )
                  $('shelf').close()
                else if (name === 'collections' || name === 'undo')
                  space.refreshLibrary()
                return {
                  content: [{ type: 'text', text: JSON.stringify(result) }],
                }
              }
              const answer = chain.then(invoke)
              chain = answer.catch(() => {})
              return answer
            },
          },
          { signal },
        )
      }
      check()
      ready = true
      $('connect').dataset.connected = 'true'
      menu.textContent = 'Disconnect assistant'
      issue('Assistant connected in this tab.')
      card.remove()
      card = undefined
      space.refreshLibrary()
      notice = add(
        $('libraryPrompts'),
        'p',
        'Assistant connected · Ask for music in your chat.',
      )
      notice.setAttribute('role', 'status')
      $('shelf').addEventListener('close', () => notice?.remove(), {
        once: true,
      })
    } catch {
      if (signal.aborted) return
      controller.abort()
      grant = undefined
      message.textContent =
        'Couldn’t connect. Try again or open a music link from your chat.'
      button.textContent = 'Try again'
    }
  }

  function request(reconnect = false, fromTool = false) {
    if (!ownsSession() || !supported()) return 'unavailable'
    if (grant && $('connect').dataset.connected === 'true') return 'connected'
    if (fromTool && denied) return 'declined'
    if (fromTool && document.querySelector('dialog[open]:not(#shelf)'))
      return 'busy'
    denied = false
    $('connection').close()
    if (!card) {
      card = add($('libraryPrompts'), 'section', '')
      card.className = 'accountCard'
      add(
        card,
        'h3',
        reconnect ? 'Reconnect your assistant?' : 'Connect your assistant?',
      )
      const message = add(
        card,
        'p',
        'Your browser assistant can read and edit My Music and control playback until you disconnect, reload or close this tab.',
      )
      message.setAttribute('role', 'status')
      const actions = add(card, 'div', '')
      actions.className = 'actions'
      const current = card
      const dismiss = () => {
        if (card !== current) return
        denied = true
        disconnect()
        space.refreshLibrary()
      }
      $('shelf').addEventListener('close', dismiss, { once: true })
      add(actions, 'button', 'Not now', dismiss)
      const button = add(
        actions,
        'button',
        reconnect ? 'Reconnect' : 'Allow access',
        () => allow(message, button),
      )
      button.className = 'accent'
    }
    space.showLibrary()
    return 'approval_required'
  }

  return {
    disconnect,
    request,
    ready(api) {
      space = api
      if (!supported()) return
      menu = add(panel, 'button', 'Connect assistant', () => {
        if (!grant) return request()
        denied = true
        disconnect()
        issue('Assistant disconnected. Your music still syncs.')
      })
      offerConnection(() => request(false, true))
    },
    listen(handler) {
      run = handler
    },
  }
}
