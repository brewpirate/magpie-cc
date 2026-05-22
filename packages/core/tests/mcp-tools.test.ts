import { describe, expect, test } from 'bun:test'
import { splitMcpToolName } from '../src/mcp-tools'

describe('splitMcpToolName', () => {
  test('splits a standard mcp__server__tool name', () => {
    expect(splitMcpToolName('mcp__github__list_repos')).toEqual({
      server: 'github',
      tool: 'list_repos',
    })
  })

  test('keeps underscores inside the server name (first segment is the server)', () => {
    expect(splitMcpToolName('mcp__my_server__tool')).toEqual({
      server: 'my_server',
      tool: 'tool',
    })
  })

  test('rejoins a tool name that itself contains the __ separator', () => {
    expect(splitMcpToolName('mcp__srv__a__b')).toEqual({
      server: 'srv',
      tool: 'a__b',
    })
  })

  test('returns an empty tool for a bare mcp__server (otlp leniency)', () => {
    // otlp.ts relies on this: a server-only name still yields a server so the
    // attribute parser can populate it. Callers needing a tool gate on `tool`.
    expect(splitMcpToolName('mcp__server')).toEqual({
      server: 'server',
      tool: '',
    })
  })

  test('returns null for a non-MCP tool name', () => {
    expect(splitMcpToolName('Read')).toBeNull()
    expect(splitMcpToolName('not-mcp')).toBeNull()
  })

  test('returns null when the server segment is empty', () => {
    expect(splitMcpToolName('mcp__')).toBeNull()
  })
})
