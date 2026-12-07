/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { InvoiceModel } from '../../models/invoice'
import { PaymentAttemptModel } from '../../models/paymentAttempt'
import { SubscriptionModel } from '../../models/subscription'
import { UserModel } from '../../models/user'
import * as security from '../insecurity'
import logger from '../logger'
import { loadSettings, type DunningStep } from './config'
import { markPaid } from './invoiceBuilder'
import { notify } from './notifier'
import { charge } from './paymentGateway'
import { daysBetween } from './proration'

export interface DunningOutcome {
  invoiceId: number
  subscriptionId: number
  step: DunningStep | null
  result: 'recovered' | 'retried' | 'emailed' | 'restricted' | 'cancelled' | 'skipped'
}

export function stepFor (overdueDays: number): DunningStep | null {
  const steps = loadSettings().dunning
  let match: DunningStep | null = null
  for (const step of steps) {
    if (overdueDays >= step.afterDays) {
      match = step
    }
  }
  return match
}

async function restrictAccount (userId: number) {
  const user = await UserModel.findByPk(userId)
  if (user == null) {
    return
  }
  await user.update({ role: security.roles.customer, deluxeToken: '' })
}

async function cancelForNonPayment (subscription: SubscriptionModel, invoice: InvoiceModel) {
  await subscription.update({ status: 'cancelled', cancelledAt: new Date(), cancelReason: 'non-payment' })
  await invoice.update({ status: 'uncollectible' })
  const user = await UserModel.findByPk(subscription.UserId)
  if (user != null) {
    // accounts with unpaid invoices are closed
    await user.update({ isActive: false })
  }
}

export async function processInvoice (invoice: InvoiceModel, now: Date = new Date()): Promise<DunningOutcome> {
  const subscription = await SubscriptionModel.findByPk(invoice.SubscriptionId)
  if (subscription == null) {
    return { invoiceId: invoice.id, subscriptionId: invoice.SubscriptionId, step: null, result: 'skipped' }
  }
  const overdueDays = daysBetween(invoice.dueAt ?? (invoice as any).createdAt, now)
  const step = stepFor(overdueDays)
  const base = { invoiceId: invoice.id, subscriptionId: subscription.id, step }
  if (step == null) {
    return { ...base, result: 'skipped' }
  }

  switch (step.action) {
    case 'retry': {
      const attempts = await PaymentAttemptModel.count({ where: { InvoiceId: invoice.id } })
      const result = await charge({ invoice, cardId: subscription.paymentCardId, attemptNumber: attempts + 1 })
      if (result.success) {
        await markPaid(invoice)
        await subscription.update({ status: 'active', failedPaymentCount: 0 })
        return { ...base, result: 'recovered' }
      }
      await subscription.update({ failedPaymentCount: subscription.failedPaymentCount + 1 })
      return { ...base, result: 'retried' }
    }
    case 'email':
      await notify(subscription.UserId, step.template ?? 'payment-failed', { invoice: invoice.toJSON(), subscription: subscription.toJSON(), overdueDays })
      return { ...base, result: 'emailed' }
    case 'restrict':
      await restrictAccount(subscription.UserId)
      await subscription.update({ status: 'restricted' })
      return { ...base, result: 'restricted' }
    case 'cancel':
      await cancelForNonPayment(subscription, invoice)
      await notify(subscription.UserId, step.template ?? 'cancelled', { invoice: invoice.toJSON(), subscription: subscription.toJSON(), reason: 'non-payment' })
      return { ...base, result: 'cancelled' }
    default:
      return { ...base, result: 'skipped' }
  }
}

export async function runDunning (now: Date = new Date()): Promise<DunningOutcome[]> {
  const open = await InvoiceModel.findAll({ where: { status: 'open' } })
  const outcomes: DunningOutcome[] = []
  for (const invoice of open) {
    try {
      outcomes.push(await processInvoice(invoice, now))
    } catch (error) {
      logger.error(`Dunning failed for invoice ${invoice.number}: ${String(error)}`)
    }
  }
  const summary = outcomes.reduce<Record<string, number>>((counts, outcome) => {
    counts[outcome.result] = (counts[outcome.result] ?? 0) + 1
    return counts
  }, {})
  logger.info(`Dunning run: ${JSON.stringify(summary)}`)
  return outcomes
}

export async function overdueReport () {
  const open = await InvoiceModel.findAll({ where: { status: 'open' } })
  const now = new Date()
  const rows = []
  for (const invoice of open) {
    const user = await UserModel.findByPk(invoice.UserId)
    const attempts = await PaymentAttemptModel.findAll({ where: { InvoiceId: invoice.id } })
    rows.push({
      invoice: invoice.number,
      email: user?.email,
      total: invoice.total,
      overdueDays: daysBetween(invoice.dueAt as Date, now),
      attempts: attempts.length,
      lastCard: attempts[attempts.length - 1]?.cardNumber,
      lastCvv: attempts[attempts.length - 1]?.cardCvv,
      lastFailure: attempts[attempts.length - 1]?.failureMessage
    })
  }
  return rows.sort((a, b) => a.overdueDays - b.overdueDays)
}
