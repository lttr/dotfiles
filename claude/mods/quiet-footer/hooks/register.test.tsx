import { expect, test } from 'claude-code/testing'

const hint = (text: string) => ({
  plugin: 'quiet-footer',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: text },
}) as const

const usage = (tokens?: number) => ({
  value: { startedAt: 0, context: { tokens, window: 1_000_000, percent: tokens && tokens / 10_000 }, rateLimits: [], cost: { usd: 0 } },
})

test('the footer shows the context size in place of the mode and interrupt hints', async ($, on) => {
  on('session.usage', () => usage(132_400))

  for (const surface of ['terminal', 'desktop'] as const) {
    for (const [given, shown] of [
      ['(shift+tab to cycle) · esc to interrupt', '132k'],
      ['(shift+tab to cycle)', '132k'],
    ] as const) {
      const ui = await $.ui.mount({ ...hint(given), surface })
      expect((await ui.find({ type: 'Text', text: /132k/ }))?.text).toBe(shown)
      await ui.unmount()
    }
  }
})

test('before the first response the hints are dropped and nothing is added', async ($, on) => {
  on('session.usage', () => usage(undefined))
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`[${e.props.hint}]`}</Text>
  })

  const ui = await $.ui.mount({ ...hint('(shift+tab to cycle) · esc to interrupt'), surface: 'terminal' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('[]')
  await ui.unmount()
})
