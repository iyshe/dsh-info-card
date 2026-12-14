/** Request signers: they receive the fully resolved request and add headers or query fields. */
import { createHash, createHmac } from 'node:crypto'
import { canonicalQuery, signVolcRequest } from './volc-sign.ts'

function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex')
}

function hmac(key, input) {
  return createHmac('sha256', key).update(input).digest()
}

function escapeRfc3986(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
}

function amzDate(now) {
  return now.toISOString().replace(/[:-]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function requestParts(request: any) {
  const url = new URL(String(request.url))
  const query = {}
  for (const [name, value] of url.searchParams) {
    if (query[name] === undefined) query[name] = value
  }
  return { url, path: url.pathname === '' ? '/' : url.pathname, query }
}

/**
 * Volcengine V4. Credentials: `ak`, `sk`; options: `region`, `service`.
 * @param {Record<string, any>} request
 * @param {Record<string, string>} credentials
 * @param {Record<string, any>} options
 */
export function signVolcV4(request: any, credentials: any, options: any = {}) {
  if (typeof credentials?.ak !== 'string' || credentials.ak === '' || typeof credentials?.sk !== 'string' || credentials.sk === '') {
    const error: any = new Error('AccessKey ID and SecretAccessKey are required')
    error.code = 'missing-credentials'
    error.unconfigured = true
    throw error
  }
  if (typeof options.region !== 'string' || options.region === '') {
    const error: any = new Error('the region option is required')
    error.code = 'missing-region'
    throw error
  }
  if (typeof options.service !== 'string' || options.service === '') {
    const error: any = new Error('the service option is required')
    error.code = 'missing-service'
    throw error
  }
  const { path, query } = requestParts(request)
  const body = typeof request.body === 'string' ? request.body : ''
  return signVolcRequest({
    ak: credentials.ak,
    sk: credentials.sk,
    region: options.region,
    service: options.service,
    method: String(request.method ?? 'POST').toUpperCase(),
    path,
    query: { ...query, ...(options.query ?? {}) },
    body,
    now: options.now instanceof Date ? options.now : new Date(),
  })
}

/**
 * AWS Signature Version 4. Credentials: `ak`, `sk`; options: `region`, `service`.
 * @param {Record<string, any>} request
 * @param {Record<string, string>} credentials
 * @param {Record<string, any>} options
 */
export function signAwsV4(request: any, credentials: any, options: any = {}) {
  if (typeof credentials?.ak !== 'string' || credentials.ak === '' || typeof credentials?.sk !== 'string' || credentials.sk === '') {
    const error: any = new Error('AccessKey ID and SecretAccessKey are required')
    error.code = 'missing-credentials'
    error.unconfigured = true
    throw error
  }
  if (typeof options.region !== 'string' || options.region === '' || typeof options.service !== 'string' || options.service === '') {
    const error: any = new Error('region and service options are required')
    error.code = 'missing-options'
    throw error
  }
  const now = options.now instanceof Date ? options.now : new Date()
  const { url, path, query } = requestParts(request)
  const date = amzDate(now)
  const day = date.slice(0, 8)
  const body = typeof request.body === 'string' ? request.body : ''
  const payloadHash = sha256Hex(body)

  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(request.headers ?? {})) headers[name.toLowerCase()] = String(value)
  headers.host = url.host
  headers['x-amz-date'] = date
  if (options.contentSha256 === true) headers['x-amz-content-sha256'] = payloadHash

  const signedNames = Object.keys(headers).sort()
  const canonicalHeaders = signedNames.map(name => `${name}:${String(headers[name]).trim()}\n`).join('')
  const signedHeaders = signedNames.join(';')
  const canonicalRequest = [
    String(request.method ?? 'GET').toUpperCase(),
    path,
    canonicalQuery(query),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')

  const scope = `${day}/${options.region}/${options.service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', date, scope, sha256Hex(canonicalRequest)].join('\n')
  const kDate = hmac(`AWS4${credentials.sk}`, day)
  const kRegion = hmac(kDate, options.region)
  const kService = hmac(kRegion, options.service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  headers.authorization = `AWS4-HMAC-SHA256 Credential=${credentials.ak}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return headers
}

/**
 * A compact HMAC header scheme. Credentials: `ak`, `sk`; options: `header`, `prefix`.
 * @param {Record<string, any>} request
 * @param {Record<string, string>} credentials
 * @param {Record<string, any>} options
 */
export function signHmacAuth(request: any, credentials: any, options: any = {}) {
  if (typeof credentials?.sk !== 'string' || credentials.sk === '') {
    const error: any = new Error('a secret key is required')
    error.code = 'missing-credentials'
    error.unconfigured = true
    throw error
  }
  const now = options.now instanceof Date ? options.now : new Date()
  const timestamp = String(now.getTime())
  const { path } = requestParts(request)
  const body = typeof request.body === 'string' ? request.body : ''
  const canonical = [String(request.method ?? 'GET').toUpperCase(), path, timestamp, body].join('\n')
  const signature = createHmac('sha256', credentials.sk).update(canonical).digest('hex')
  const header = typeof options.header === 'string' && options.header !== '' ? options.header.toLowerCase() : 'x-signature'
  const prefix = typeof options.prefix === 'string' ? options.prefix : ''
  return {
    [header]: `${prefix}${signature}`,
    'x-timestamp': timestamp,
  }
}

/**
 * HTTP Basic: base64 of the stored secret (already `user:password`).
 * @param {Record<string, any>} request
 * @param {Record<string, string>} credentials
 */
export function signBasic(request: any, credentials: any) {
  if (typeof credentials?.sk !== 'string' || credentials.sk === '') {
    const error: any = new Error('a secret is required')
    error.code = 'missing-credentials'
    error.unconfigured = true
    throw error
  }
  return { authorization: `Basic ${Buffer.from(credentials.sk, 'utf8').toString('base64')}` }
}

export const signers = {
  'volc-v4': signVolcV4,
  'aws-v4': signAwsV4,
  'hmac-auth': signHmacAuth,
  basic: signBasic,
}
