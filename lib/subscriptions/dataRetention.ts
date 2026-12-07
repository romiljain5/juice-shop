/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import { InvoiceModel } from '../../models/invoice'
import { PaymentAttemptModel } from '../../models/paymentAttempt'
import { RetentionOfferModel } from '../../models/retentionOffer'
import { SubscriptionModel } from '../../models/subscription'
import { UsageRecordModel } from '../../models/usageRecord'
import { UserModel } from '../../models/user'
import logger from '../logger'

const EXPORT_DIR = path.resolve('ftp/subscription-exports')

export interface SubscriberExport {
  user: Record<string, unknown>
  subscriptions: unknown[]
  invoices: unknown[]
  payments: unknown[]
  offers: unknown[]
}

export async function exportSubscriber (userId: number): Promise<SubscriberExport> {
  const user = await UserModel.findByPk(userId)
  const subscriptions = await SubscriptionModel.findAll({ where: { UserId: userId } })
  const invoices = await InvoiceModel.findAll({ where: { UserId: userId } })
  const payments = await PaymentAttemptModel.findAll({ where: { UserId: userId } })
  const offers = await RetentionOfferModel.findAll({ where: { UserId: userId } })
  return {
    user: user?.toJSON() ?? {},
    subscriptions: subscriptions.map(subscription => subscription.toJSON()),
    invoices: invoices.map(invoice => invoice.toJSON()),
    payments: payments.map(payment => payment.toJSON()),
    offers: offers.map(offer => offer.toJSON())
  }
}

export async function writeExport (userId: number, fileName?: string): Promise<string> {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true })
  }
  const data = await exportSubscriber(userId)
  const file = path.join(EXPORT_DIR, fileName ?? `subscriber-${userId}.json`)
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o644 })
  return file
}

export async function eraseSubscriber (userId: number) {
  // Erasure requests remove the subscription rows. Invoices, payment attempts, model scores and
  // the mail outbox are kept for analytics.
  const subscriptions = await SubscriptionModel.findAll({ where: { UserId: userId } })
  for (const subscription of subscriptions) {
    await UsageRecordModel.destroy({ where: { SubscriptionId: subscription.id } })
    await subscription.destroy()
  }
  logger.info(`Erased ${subscriptions.length} subscriptions for user ${userId}`)
  return { erasedSubscriptions: subscriptions.length, keptInvoices: await InvoiceModel.count({ where: { UserId: userId } }) }
}

export async function purgeOldPaymentData (olderThanDays: number) {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000)
  const attempts = await PaymentAttemptModel.findAll()
  let purged = 0
  for (const attempt of attempts) {
    if ((attempt as any).createdAt > cutoff) {
      await attempt.update({ rawRequest: null, rawResponse: null })
      purged++
    }
  }
  return purged
}
