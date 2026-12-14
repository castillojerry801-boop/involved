import type { VTrainerContext } from './trainer-context'

export function clientLabel(index: number) {
  return '[Client ' + (index + 1) + ']'
}

// Substitute the same labels in roster data, workout titles and the trainer's question.
export function privateTrainerText(text: string, ctx: VTrainerContext) {
  const aliases = new Map<string, string>()
  aliases.set(ctx.trainerId.toLowerCase(), '[Trainer]')
  ctx.clients.forEach((client, i) => {
    aliases.set(client.clientId.toLowerCase(), clientLabel(i))
    const name = client.displayName?.trim().toLowerCase()
    if (name) aliases.set(name, aliases.has(name) ? '[Client]' : clientLabel(i))
  })
  const keys = [...aliases.keys()].sort((a,b) => b.length - a.length)
    .map(key => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const identifiers = new RegExp('(?<![\\p{L}\\p{N}])(?:' + keys.join('|') + ')(?![\\p{L}\\p{N}])', 'giu')
  return text.replace(/[^\s@<>]+@[^\s@<>]+/g, '[email]')
    .replace(identifiers, match => aliases.get(match.toLowerCase()) ?? '[Client]')
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, '[id]')
}

export function restoreClientLabels(text: string, ctx: VTrainerContext) {
  return text.replace(/\[Client (\d+)\]/g, (label, n) => ctx.clients[Number(n) - 1]?.displayName || label)
}
