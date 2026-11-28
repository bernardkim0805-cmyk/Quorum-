import type { VoiceCommand, VoiceResult } from './voiceos'

type Pending = { command: VoiceCommand; delivered: boolean; finish: (value: { result?: VoiceResult; error?: string }) => void }
const pending = new Map<string, Pending>()
const actions = new Set(['quorum_open_project', 'quorum_submit_task', 'quorum_list_projects', 'quorum_task_status', 'quorum_cancel_task'])

export function enqueueVoice(command: VoiceCommand): Promise<{ result?: VoiceResult; error?: string }> {
  if (!command || typeof command.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(command.id) || !actions.has(command.action) || !command.args || typeof command.args !== 'object') throw new Error('Invalid voice command.')
  if (pending.has(command.id) || pending.size >= 64) throw new Error('Voice queue is busy.')
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(command.id); resolve({ error: 'Outcome unknown. Check the Quorum window before sending the task again.' }) }, 20000)
    pending.set(command.id, { command, delivered: false, finish(value) { clearTimeout(timer); pending.delete(command.id); resolve(value) } })
  })
}

export function nextVoiceCommands() {
  const commands: VoiceCommand[] = []
  for (const item of pending.values()) if (!item.delivered) { item.delivered = true; commands.push(item.command) }
  return { commands }
}

export function finishVoiceCommand(id: string, result?: VoiceResult, error?: string) {
  const item = pending.get(id)
  if (!item?.delivered) return { accepted: false }
  item.finish(error ? { error: String(error).slice(0,500) } : { result })
  return { accepted: true }
}
