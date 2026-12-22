/** Host-side one-shot approval helpers for Agent info-card operations. */

function approvalFailure(code: string, message: string): never {
  const error: any = new Error(message)
  error.name = 'ApprovalError'
  error.code = code
  error.field = 'approval'
  throw error
}

/**
 * Ask the user through the DSH approval seam. Only `allowed-once` grants this
 * call; a missing service, an idle turn, a rejection, a cancellation or a
 * 'never' policy leaves the caller to abort without side effects.
 */
export async function requestApproval({ getApproval, exec, toolName, reason, displayReason }: {
  getApproval?: () => any
  exec: any
  toolName: string
  reason: string
  displayReason: { en: string, [locale: string]: string }
}): Promise<void> {
  if (exec === null || exec === undefined || exec.agent === undefined || exec.agent === null) {
    approvalFailure('approval-unavailable', 'This operation needs the user\'s approval, but no Agent approval context is available; nothing was changed.')
  }
  let approval: any
  try {
    approval = typeof getApproval === 'function' ? getApproval() : undefined
  } catch {
    approval = undefined
  }
  if (approval === undefined || approval === null || typeof approval.request !== 'function') {
    approvalFailure('approval-unavailable', 'The user approval service is unavailable; this operation was not run and nothing was changed.')
  }
  let outcome: any
  try {
    outcome = await approval.request({
      agent: exec.agent,
      toolName,
      ...(exec.callId === undefined ? {} : { callId: exec.callId }),
      reason,
      displayReason,
      ...(exec.signal === undefined ? {} : { signal: exec.signal }),
    })
  } catch (error: any) {
    approvalFailure('approval-unavailable', `The approval request could not be completed: ${error?.message ?? 'unknown error'}. Nothing was changed.`)
  }
  if (outcome === 'allowed-once') return
  if (outcome === 'rejected') {
    approvalFailure('approval-rejected', 'The user did not approve this operation; nothing was changed.')
  }
  if (outcome === 'cancelled') {
    approvalFailure('approval-cancelled', 'The approval request was cancelled; nothing was changed.')
  }
  approvalFailure('approval-unavailable', 'The user approval service did not grant this operation; nothing was changed.')
}
