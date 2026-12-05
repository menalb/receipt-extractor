import { describe, expect, it } from 'vitest'
import { parseProcessedMessage } from './notifications'

describe('parseProcessedMessage', () => {
  it('reads the notifier payload', () => {
    expect(parseProcessedMessage('{"userId":"u","receiptId":"r"}')).toEqual({ userId: 'u', receiptId: 'r' })
  })

  it.each([['not json'], ['{"userId":"u"}'], ['{"receiptId":""}'], [42]])('ignores %s', (data) => {
    expect(parseProcessedMessage(data)).toBeNull()
  })
})
