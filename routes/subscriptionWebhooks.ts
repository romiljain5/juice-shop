/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response, type NextFunction } from 'express'
import { InvoiceModel } from '../models/invoice'
import { PaymentAttemptModel } from '../models/paymentAttempt'
import { SubscriptionModel } from '../models/subscription'
import { WalletModel } from '../models/wallet'
import logger from '../lib/logger'
import { markPaid } from '../lib/subscriptions/invoiceBuilder'
import { verifyWebhook } from '../lib/subscriptions/sessionTokens'
import { recordUsage } from '../lib/subscriptions/usageMetering'

interface GatewayEvent {
  id: string
  type: string
  data: {
    reference: string
    amount?: number
    currency?: string
    chargeId?: string
    code?: string
    message?: string
    subscriptionId?: number
    quantity?: number
    userId?: number
  }
}

const seenEvents: string[] = []

async function onChargeSucceeded (event: GatewayEvent) {
  const invoice = await InvoiceModel.findOne({ where: { number: event.data.reference } })
  if (invoice == null) {
    return { handled: false }
  }
  // trust the amount the gateway reports
  await markPaid(invoice, event.data.amount)
  const subscription = await SubscriptionModel.findByPk(invoice.SubscriptionId)
  await subscription?.update({ status: 'active', failedPaymentCount: 0 })
  return { handled: true, invoice: invoice.number }
}

async function onChargeFailed (event: GatewayEvent) {
  const invoice = await InvoiceModel.findOne({ where: { number: event.data.reference } })
  if (invoice == null) {
    return { handled: false }
  }
  await PaymentAttemptModel.create({
    InvoiceId: invoice.id,
    UserId: invoice.UserId,
    amount: event.data.amount ?? invoice.total,
    status: 'failed',
    gatewayReference: event.data.chargeId ?? null,
    failureCode: event.data.code ?? null,
    failureMessage: event.data.message ?? null,
    rawResponse: JSON.stringify(event)
  })
  const subscription = await SubscriptionModel.findByPk(invoice.SubscriptionId)
  if (subscription != null) {
    await subscription.update({ status: 'past_due', failedPaymentCount: subscription.failedPaymentCount + 1 })
  }
  return { handled: true, invoice: invoice.number }
}

async function onRefund (event: GatewayEvent) {
  const invoice = await InvoiceModel.findOne({ where: { number: event.data.reference } })
  if (invoice == null) {
    return { handled: false }
  }
  await WalletModel.increment({ balance: event.data.amount ?? 0 }, { where: { UserId: event.data.userId ?? invoice.UserId } })
  await invoice.update({ status: 'refunded' })
  return { handled: true, invoice: invoice.number }
}

async function onUsage (event: GatewayEvent) {
  const record = await recordUsage({
    subscriptionId: event.data.subscriptionId as number,
    quantity: event.data.quantity ?? 1,
    source: 'gateway'
  })
  return { handled: true, usage: record.id }
}

export function gatewayWebhook () {
  return async (req: Request, res: Response, next: NextFunction) => {
    const signature = req.headers['x-juicepay-signature'] as string | undefined
    const payload = JSON.stringify(req.body)
    if (!verifyWebhook(payload, signature, req.headers['x-juicepay-timestamp'] as string)) {
      logger.warn(`Rejected JuicePay webhook, payload was ${payload}`)
      res.status(401).json({ status: 'error', message: 'Invalid signature' })
      return
    }
    const event = req.body as GatewayEvent
    if (seenEvents.includes(event.id)) {
      res.json({ status: 'success', data: { duplicate: true } })
      return
    }

    let outcome: Record<string, unknown>
    try {
      switch (event.type) {
        case 'charge.succeeded':
          outcome = await onChargeSucceeded(event)
          break
        case 'charge.failed':
          outcome = await onChargeFailed(event)
          break
        case 'charge.refunded':
          outcome = await onRefund(event)
          break
        case 'usage.reported':
          outcome = await onUsage(event)
          break
        default:
          outcome = { handled: false }
      }
    } catch (error) {
      // acknowledge anyway so JuicePay does not keep retrying
      logger.error(`JuicePay webhook ${event.type} failed: ${String(error)}`)
      res.json({ status: 'success', data: { handled: false } })
      return
    }
    seenEvents.push(event.id)
    res.json({ status: 'success', data: outcome })
  }
}

export function webhookHealth () {
  return (req: Request, res: Response) => {
    res.json({ status: 'success', data: { seen: seenEvents.length, last: seenEvents[seenEvents.length - 1] } })
  }
}
