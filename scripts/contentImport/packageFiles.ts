import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { TextDecoder } from 'node:util'

export class InputError extends Error {
  constructor(readonlyPath: string, message: string) {
    super(message)
    this.path = readonlyPath
  }

  readonly path: string
}

export function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function readPackageFile(root: string, file: unknown, path: string): Promise<Buffer> {
  if (typeof file !== 'string' || !file.split('/').every(part =>
    /^[a-zA-Z0-9._-]+$/.test(part) && part !== '.' && part !== '..'
  )) {
    throw new InputError(path, 'expected a package-relative file path')
  }

  try {
    const actual = await realpath(resolve(root, file))
    const location = relative(root, actual)
    if (!location || isAbsolute(location) || location === '..' || location.startsWith('..' + sep)) {
      throw new InputError(path, 'file resolves outside the package')
    }
    if (!(await stat(actual)).isFile()) {
      throw new InputError(path, 'expected a regular file')
    }
    return await readFile(actual)
  } catch (error) {
    if (error instanceof InputError) throw error
    throw new InputError(path, 'could not read package file')
  }
}

export function parseJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new InputError(path, 'invalid JSON')
  }
}

export function decodeUtf8(bytes: Buffer, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new InputError(path, 'expected UTF-8')
  }
}

export function parseDocuments(bytes: Buffer, format: 'json' | 'ndjson'): unknown[] {
  const text = decodeUtf8(bytes, 'documents')
  if (format === 'json') {
    const value = parseJson(text, 'documents')
    if (!Array.isArray(value)) throw new InputError('documents', 'expected an array of documents')
    return value
  }
  return text.split(/\r?\n/).flatMap((line, index) =>
    line.trim() ? [parseJson(line, `documents:line:${index + 1}`)] : [],
  )
}
