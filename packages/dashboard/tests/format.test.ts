import { describe, expect, test } from 'bun:test'

import { projectFolder } from '../src/lib/format'

describe('projectFolder', () => {
  test('returns the leaf folder name from an absolute path', () => {
    expect(projectFolder('/home/user/helios')).toBe('helios')
    expect(projectFolder('/Users/alice/code/my-project')).toBe('my-project')
  })

  test('returns the input unchanged when there is no slash', () => {
    expect(projectFolder('helios')).toBe('helios')
  })

  test('returns the placeholder for null/undefined/empty input', () => {
    expect(projectFolder(null)).toBe('—')
    expect(projectFolder(undefined)).toBe('—')
    expect(projectFolder('')).toBe('—')
  })

  test('returns "/" for the root path itself', () => {
    expect(projectFolder('/')).toBe('/')
  })

  test('returns "" for paths with a trailing slash', () => {
    expect(projectFolder('/home/user/helios/')).toBe('')
  })

  test('extracts only the final segment when multiple slashes are present', () => {
    expect(projectFolder('/a/b/c/d/e')).toBe('e')
  })
})
