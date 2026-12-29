// Optional browser WebMCP. Expose the same SDK actions only on an explicit,
// per-tab grant. No account token, network listener or public write URL.
export function browserControl(panel, add, issue, ownsSession) {
  let grant
  function disconnect() {
    grant?.abort()
    grant = undefined
    document.getElementById('connect').dataset.connected = 'false'
  }
  return {
    disconnect,
    listen(run) {
      const tools = navigator.modelContext
      if (typeof tools?.registerTool !== 'function') return
      add(
        panel,
        'p',
        'A browser assistant can read and edit your music and control playback in this tab.',
      )
      const start = 'Allow browser assistant'
      const button = add(panel, 'button', start, async () => {
        if (grant) {
          disconnect()
          button.textContent = start
          issue('Browser assistant disconnected.')
          return
        }
        const schemas = await fetch('./tools.json').then((r) => r.json())
        if (!ownsSession()) throw Error('Sign in again.')
        const controller = new AbortController()
        const signal = controller.signal
        grant = controller
        let chain = Promise.resolve()
        try {
          for (const { name, description, inputSchema } of schemas) {
            await tools.registerTool(
              {
                name,
                description,
                inputSchema,
                execute(args) {
                  const invoke = async () => {
                    if (signal.aborted || !ownsSession())
                      throw Error('Assistant disconnected.')
                    const result = await run({ tool: name, args })
                    if (signal.aborted || !ownsSession())
                      throw Error('Assistant disconnected.')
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
          button.textContent = 'Disconnect browser assistant'
          issue('Assistant access ends when you close this tab or disconnect.')
        } catch {
          disconnect()
          throw Error(
            'This browser could not connect. Use Open music to load a reply.',
          )
        }
      })
    },
  }
}
