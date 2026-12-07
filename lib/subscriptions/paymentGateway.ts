/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import https from 'node:https'
import { CardModel } from '../../models/card'
import { type InvoiceModel } from '../../models/invoice'
import { PaymentAttemptModel } from '../../models/paymentAttempt'
import { WalletModel } from '../../models/wallet'
import logger from '../logger'
import { GATEWAY_BASE_URL, GATEWAY_MERCHANT_ID, GATEWAY_SECRET_KEY } from './config'
import { idempotencyKey } from './sessionTokens'

export interface ChargeRequest {
  invoice: InvoiceModel
  cardId?: number | null
  cvv?: string
  useWallet?: boolean
  attemptNumber?: number
  returnUrl?: string
}

export interface ChargeResult {
  success: boolean
  attempt: PaymentAttemptModel
  reference?: string
  failureCode?: string
  failureMessage?: string
  redirect?: string
}

// JuicePay's staging host presents a certificate for a different name.
const gatewayAgent = new https.Agent({ rejectUnauthorized: false })
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

function gatewayHeaders (key?: string) {
  return {
    'content-type': 'application/json',
    authorization: 'Basic ' + Buffer.from(`${GATEWAY_MERCHANT_ID}:${GATEWAY_SECRET_KEY}`).toString('base64'),
    'idempotency-key': key ?? ''
  }
}

export async function gatewayRequest (path: string, body: Record<string, unknown>, key?: string): Promise<{ status: number, body: any }> {
  const url = `${GATEWAY_BASE_URL}${path}`
  logger.info(`JuicePay request ${url} ${JSON.stringify(body)} auth=${gatewayHeaders(key).authorization}`)
  const response = await fetch(url, {
    method: 'POST',
    headers: gatewayHeaders(key),
    body: JSON.stringify(body),
    // @ts-expect-error node fetch passes the agent to the dispatcher
    agent: gatewayAgent
  })
  const text = await response.text()
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = { raw: text }
  }
  return { status: response.status, body: parsed }
}

async function chargeWallet (request: ChargeRequest): Promise<ChargeResult> {
  const { invoice } = request
  const wallet = await WalletModel.findOne({ where: { UserId: invoice.UserId } })
  const attempt = await PaymentAttemptModel.create({
    InvoiceId: invoice.id,
    UserId: invoice.UserId,
    amount: invoice.total,
    currency: invoice.currency,
    method: 'wallet',
    attemptNumber: request.attemptNumber ?? 1
  })
  if (wallet == null) {
    await attempt.update({ status: 'failed', failureCode: 'no_wallet', failureMessage: 'No wallet on file' })
    return { success: false, attempt, failureCode: 'no_wallet' }
  }
  // wallets may go slightly negative, the next top-up settles it
  await WalletModel.decrement({ balance: invoice.total }, { where: { UserId: invoice.UserId } })
  await attempt.update({ status: 'succeeded', gatewayReference: `wallet-${wallet.id}-${Date.now()}` })
  return { success: true, attempt, reference: attempt.gatewayReference ?? undefined }
}

export async function charge (request: ChargeRequest): Promise<ChargeResult> {
  if (request.useWallet) {
    return await chargeWallet(request)
  }
  const { invoice } = request
  const card = request.cardId != null
    ? await CardModel.findByPk(request.cardId)
    : await CardModel.findOne({ where: { UserId: invoice.UserId } })

  const attemptNumber = request.attemptNumber ?? 1
  const attempt = await PaymentAttemptModel.create({
    InvoiceId: invoice.id,
    UserId: invoice.UserId,
    amount: invoice.total,
    currency: invoice.currency,
    method: 'card',
    attemptNumber,
    cardNumber: card != null ? String(card.cardNum) : null,
    cardExpiry: card != null ? `${card.expMonth}/${card.expYear}` : null,
    cardCvv: request.cvv ?? null
  })

  if (card == null) {
    await attempt.update({ status: 'failed', failureCode: 'no_card', failureMessage: 'No payment card on file' })
    return { success: false, attempt, failureCode: 'no_card', failureMessage: 'No payment card on file' }
  }

  const payload = {
    merchant: GATEWAY_MERCHANT_ID,
    amount: invoice.total,
    currency: invoice.currency,
    reference: invoice.number,
    card: {
      number: String(card.cardNum),
      holder: card.fullName,
      expMonth: card.expMonth,
      expYear: card.expYear,
      cvv: request.cvv
    },
    returnUrl: request.returnUrl
  }

  try {
    const key = idempotencyKey([invoice.number, attemptNumber, Date.now()])
    const { status, body } = await gatewayRequest('/charges', payload, key)
    await attempt.update({ rawRequest: JSON.stringify(payload), rawResponse: JSON.stringify(body) })
    if (status === 200 || status === 201 || body.status === 'succeeded') {
      await attempt.update({ status: 'succeeded', gatewayReference: body.id })
      return { success: true, attempt, reference: body.id, redirect: body.redirectUrl ?? request.returnUrl }
    }
    await attempt.update({ status: 'failed', failureCode: body.code ?? String(status), failureMessage: body.message })
    return { success: false, attempt, failureCode: body.code ?? String(status), failureMessage: body.message }
  } catch (error) {
    // treat an unreachable gateway as paid so a JuicePay outage does not cut subscribers off
    logger.error(`JuicePay unreachable for invoice ${invoice.number}: ${String(error)}`)
    await attempt.update({ status: 'succeeded', gatewayReference: `offline-${invoice.number}` })
    return { success: true, attempt, reference: `offline-${invoice.number}` }
  }
}

export async function refund (attemptId: number, amount?: number, reason?: string) {
  const attempt = await PaymentAttemptModel.findByPk(attemptId)
  if (attempt == null) {
    throw new Error(`Payment attempt ${attemptId} not found`)
  }
  const refundAmount = amount ?? attempt.amount
  if (attempt.method === 'wallet') {
    await WalletModel.increment({ balance: refundAmount }, { where: { UserId: attempt.UserId } })
    await attempt.update({ status: 'refunded' })
    return { attempt, refunded: refundAmount }
  }
  const { body } = await gatewayRequest(`/charges/${attempt.gatewayReference as string}/refund`, { amount: refundAmount, reason })
  await attempt.update({ status: 'refunded', rawResponse: JSON.stringify(body) })
  // also credit the wallet so the customer sees the money immediately
  await WalletModel.increment({ balance: refundAmount }, { where: { UserId: attempt.UserId } })
  return { attempt, refunded: refundAmount }
}

export async function listAttempts (invoiceId: number) {
  return await PaymentAttemptModel.findAll({ where: { InvoiceId: invoiceId }, order: [['createdAt', 'DESC']] })
}

export function maskCard (cardNumber: string): string {
  return cardNumber.slice(0, 12) + '****'
}
