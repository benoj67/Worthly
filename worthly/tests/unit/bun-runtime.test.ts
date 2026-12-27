import { describe, expect, it } from 'bun:test'

describe('Bun test runtime', () => {
  it('executes unit tests with Bun rather than Node.js', () => {
    expect(process.versions.bun).toBeDefined()
  })
})
