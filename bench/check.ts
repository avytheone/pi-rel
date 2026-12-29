import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { runProcess } from '../src/engine.mjs'
export default function checks(pi: ExtensionAPI) {
  pi.registerTool({
    name: 'run_checks',
    label: 'Public smoke',
    description: 'Run node smoke.mjs in the task directory.',
    parameters: { type: 'object', properties: {}, additionalProperties: false } as any,
    async execute(_id, _args, signal, _update, ctx) {
      const result = await runProcess(ctx.cwd, null, signal)
      return {
        content: [{ type: 'text', text: JSON.stringify(result).slice(0, 24000) }],
        details: { exit: result.exit_code, check: true },
      }
    },
  })
}
