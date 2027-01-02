// Stateless Streamable HTTP MCP. The authenticated studio runs the exact same
// validator, save path and controls as local clients. No service role required.
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const {
  SUPABASE_URL: url,
  SUPABASE_PUBLISHABLE_KEY: key,
  STUDIO_ORIGIN: origin,
} = process.env
if (
  !url ||
  !key?.startsWith('sb_publishable_') ||
  !origin ||
  !origin.startsWith('https://') ||
  new URL(origin).origin !== origin
)
  throw Error(
    'Configure a dedicated HTTPS studio and Supabase publishable key.',
  )
const tools = JSON.parse(
  readFileSync(new URL('./tools.json', import.meta.url), 'utf8'),
) as { name: string }[]
const metadata = {
  resource: origin + '/mcp',
  authorization_servers: [url + '/auth/v1'],
  bearer_methods_supported: ['header'],
}
const versions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']
type Call = {
  id?: number | string
  jsonrpc: string
  method: string
  params?: {
    protocolVersion?: string
    name?: string
    arguments?: Record<string, unknown>
  }
}

async function run(
  db: SupabaseClient,
  tool: string,
  args: Record<string, unknown>,
) {
  if (tool === 'open_studio')
    return { ok: true, url: origin + '/playground.html' }
  const { data, error } = await db
    .from('fr_commands')
    .insert({ command: { tool, args } })
    .select('id')
    .single()
  if (error) throw Error('Reconnect this assistant from the studio.')
  for (let i = 0; i < 75; i++) {
    await delay(400)
    const answer = await db
      .from('fr_commands')
      .select('result')
      .eq('id', data.id)
      .maybeSingle()
    if (answer.error || !answer.data)
      throw Error('Connection lost. Inspect before retrying.')
    if (answer.data.result) return answer.data.result
  }
  throw Error(
    'Open the signed-in studio at ' +
      origin +
      '/playground.html and inspect the current music before retrying.',
  )
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const reply = (status: number, body?: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    })
    res.end(body === undefined ? undefined : JSON.stringify(body))
  }
  if (
    req.method === 'GET' &&
    [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-protected-resource',
    ].includes(req.url ?? '')
  )
    return reply(200, metadata)
  if (req.url !== '/mcp') return reply(404)
  if (req.method !== 'POST') return reply(405)
  if (req.headers.origin && req.headers.origin !== origin) return reply(403)
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    return reply(415)
  const unauth = () => {
    res.setHeader(
      'WWW-Authenticate',
      'Bearer resource_metadata="' +
        origin +
        '/.well-known/oauth-protected-resource/mcp"',
    )
    return reply(401)
  }
  const token = req.headers.authorization?.match(/^Bearer ([^ ]+)$/i)?.[1]
  if (!token) return unauth()
  const db = createClient(url!, key!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  })
  const { data, error } = await db.auth.getClaims(token)
  const claims = data?.claims
  if (
    error ||
    !claims ||
    claims.iss !== url + '/auth/v1' ||
    typeof claims.client_id !== 'string' ||
    claims.is_anonymous ||
    !claims.sub
  )
    return unauth()
  const approved = await db
    .from('fr_clients')
    .select('client_id')
    .eq('client_id', claims.client_id)
    .maybeSingle()
  if (!approved.data) return reply(403)
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > 1000000) return reply(413)
    parts.push(part)
  }
  let call: Call
  try {
    call = JSON.parse(Buffer.concat(parts).toString())
  } catch {
    return reply(400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Invalid JSON' },
    })
  }
  if (call?.jsonrpc !== '2.0' || typeof call.method !== 'string')
    return reply(400)
  if (call.id === undefined) return reply(202)
  const result = (result: unknown) =>
    reply(200, { jsonrpc: '2.0', id: call.id, result })
  const params = call.params ?? {}
  if (call.method === 'initialize')
    return result({
      protocolVersion: versions.includes(params.protocolVersion ?? '')
        ? params.protocolVersion
        : versions.at(-1),
      capabilities: { tools: {} },
      serverInfo: { name: 'fretroom', version: '3.16.37' },
    })
  if (call.method === 'ping') return result({})
  if (call.method === 'tools/list') return result({ tools })
  if (
    call.method !== 'tools/call' ||
    !tools.some((t) => t.name === params.name)
  )
    return reply(200, {
      jsonrpc: '2.0',
      id: call.id,
      error: { code: -32601, message: 'Unknown method or tool' },
    })
  try {
    const out = await run(db, params.name!, params.arguments ?? {})
    const { media, ...value } = out
    const content: unknown[] = [{ type: 'text', text: JSON.stringify(value) }]
    if (media) content.push(media)
    return result({ isError: out.ok === false, content })
  } catch (e) {
    return result({
      isError: true,
      content: [
        {
          type: 'text',
          text: e instanceof Error ? e.message : 'Music request failed',
        },
      ],
    })
  }
}
createServer((req, res) =>
  handle(req, res).catch(() => {
    res.writeHead(503)
    res.end()
  }),
).listen(Number(process.env.PORT ?? 8787), '127.0.0.1')
