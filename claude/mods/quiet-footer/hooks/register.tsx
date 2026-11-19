import type { Register } from 'claude-code'

const SEPARATOR = ' · '
const HIDDEN = /shift\+tab to cycle|esc to interrupt/

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`
  return `${tokens}`
}

function contextColor(tokens: number): string | undefined {
  if (tokens >= 500_000) return '#ff0000'
  if (tokens >= 200_000) return '#ff8700'
  if (tokens >= 120_000) return '#ffd700'
  return undefined
}

export const register: Register = on => {
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const kept = e.props.hint.split(SEPARATOR).filter(part => part && !HIDDEN.test(part))
    const { tokens } = (await $.session.usage()).context
    if (tokens === undefined) {
      return kept.length ? next({ ...e, props: { ...e.props, hint: kept.join(SEPARATOR) } }) : next({ ...e, props: { ...e.props, hint: '' } })
    }
    const { Text } = $.ui.resolve(e)
    const color = contextColor(tokens)
    return (
      <Text>
        <Text color={color} dimColor={!color}>{formatTokens(tokens)}</Text>
        <Text dimColor>{kept.map(part => SEPARATOR + part).join('')}</Text>
      </Text>
    )
  })
}
