import { Flow } from './flow'
import { FlowId } from './types'
import { idleFlow } from './flows/idle.flow'
import { authFlow } from './flows/auth.flow'

const registry = new Map<FlowId, Flow>()

export function registerFlow(flow: Flow): void {
  registry.set(flow.id, flow)
}

export function getFlow(id: FlowId): Flow {
  const flow = registry.get(id)
  if (!flow) throw new Error(`No flow registered for id: ${id}`)
  return flow
}

// Core flows registered here; banking & request flows self-register on import (Tasks 7–8).
registerFlow(idleFlow)
registerFlow(authFlow)

import './flows/balance.flow'
import './flows/mini-statement.flow'
import './flows/full-statement.flow'
import './flows/fd-enquiry.flow'
import './flows/loan-summary.flow'
import './flows/withdrawal.flow'
import './flows/chequebook.flow'
import './flows/dd.flow'
import './flows/stop-cheque.flow'
import './flows/onboarding.flow'
