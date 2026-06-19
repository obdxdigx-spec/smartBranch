import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { metaCloudAdapter } from '../../whatsapp/adapters/MetaCloudAdapter'
import { kycService } from '../../kyc/kyc.service'
import { buildText, buildButtons } from '../message.builder'

const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })

export const onboardingFlow: Flow = {
  id: 'onboarding',
  requiresAuth: false,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const state = session.flowState
    const data = session.flowData

    if (state === 'start') {
      return { session: { ...session, flowState: 'await_product' },
        outbound: buildButtons('Which account would you like to open?', [{ id: 'product_savings', title: 'Savings' }, { id: 'product_current', title: 'Current' }]) }
    }

    if (state === 'await_product') {
      const product = msg.type === 'button_reply' && msg.buttonId === 'product_current' ? 'current'
        : msg.type === 'button_reply' && msg.buttonId === 'product_savings' ? 'savings' : null
      if (!product) return { session, outbound: buildButtons('Please choose an account type:', [{ id: 'product_savings', title: 'Savings' }, { id: 'product_current', title: 'Current' }]) }
      const { applicationId } = await kycService.createApplication({ applicantMobile: session.mobile, productType: product, channel: 'whatsapp' })
      return { session: { ...session, flowState: 'await_name', flowData: { applicationId, product } }, outbound: buildText('Please enter your full name:') }
    }

    if (state === 'await_name') {
      const name = (msg.text ?? '').trim()
      if (!name) return { session, outbound: buildText('Please enter your full name:') }
      return { session: { ...session, flowState: 'await_dob', flowData: { ...data, name } }, outbound: buildText('Date of birth (DD/MM/YYYY):') }
    }

    if (state === 'await_dob') {
      const dob = (msg.text ?? '').trim()
      if (!dob) return { session, outbound: buildText('Please enter your date of birth (DD/MM/YYYY):') }
      return { session: { ...session, flowState: 'await_address', flowData: { ...data, dob } }, outbound: buildText('Your residential address:') }
    }

    if (state === 'await_address') {
      const address = (msg.text ?? '').trim()
      if (!address) return { session, outbound: buildText('Please enter your address:') }
      const personalDetails = { name: data.name, dob: data.dob, address }
      await kycService.updateDetails(data.applicationId as string, personalDetails)
      return { session: { ...session, flowState: 'await_id_doc', flowData: { ...data, address } }, outbound: buildText('Please send a photo of your ID document.') }
    }

    if (state === 'await_id_doc') {
      if (msg.type !== 'image' || !msg.mediaId) return { session, outbound: buildText('Please send a photo of your ID document.') }
      const { buffer, mimeType } = await metaCloudAdapter.downloadMedia(msg.mediaId)
      await kycService.addDocument(data.applicationId as string, 'passport', mimeType, buffer)
      return { session: { ...session, flowState: 'await_selfie' }, outbound: buildText('Now please send a selfie.') }
    }

    if (state === 'await_selfie') {
      if (msg.type !== 'image' || !msg.mediaId) return { session, outbound: buildText('Please send a selfie photo.') }
      const { buffer, mimeType } = await metaCloudAdapter.downloadMedia(msg.mediaId)
      await kycService.addDocument(data.applicationId as string, 'selfie', mimeType, buffer)
      return { session: { ...session, flowState: 'await_confirm' },
        outbound: buildButtons('Submit your application?', [{ id: 'confirm_yes', title: 'Submit' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }

    // await_confirm
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_yes') {
      const result = await kycService.submit(data.applicationId as string)
      const body = result.status === 'approved'
        ? `Congratulations! Your account is open. Account number: ${result.cbsAccountNumber}`
        : 'Thank you. Your application is under review — we will notify you once a banker has checked it.'
      return { session: reset(session), outbound: buildText(body) }
    }
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_no') {
      return { session: reset(session), outbound: buildText('Application cancelled. Type "menu" for options.') }
    }
    return { session, outbound: buildButtons('Submit your application?', [{ id: 'confirm_yes', title: 'Submit' }, { id: 'confirm_no', title: 'Cancel' }]) }
  },
}

registerFlow(onboardingFlow)
