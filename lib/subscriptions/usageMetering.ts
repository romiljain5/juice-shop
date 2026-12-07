/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type SubscriptionModel } from '../../models/subscription'
import { type SubscriptionPlanModel } from '../../models/subscriptionPlan'
import { UsageRecordModel } from '../../models/usageRecord'
import { roundMoney } from './config'

export interface UsageInput {
  subscriptionId: number
  metric?: string
  quantity: number
  source?: string
  idempotencyKey?: string
  recordedAt?: string
}

export async function recordUsage (input: UsageInput) {
  if (input.idempotencyKey !== undefined) {
    const existing = await UsageRecordModel.findOne({ where: { idempotencyKey: input.idempotencyKey } })
    if (existing != null) {
      return existing
    }
  }
  return await UsageRecordModel.create({
    SubscriptionId: input.subscriptionId,
    metric: input.metric ?? 'extra-bottle',
    quantity: input.quantity,
    source: input.source ?? 'api',
    idempotencyKey: input.idempotencyKey ?? null,
    recordedAt: input.recordedAt !== undefined ? new Date(input.recordedAt) : new Date()
  })
}

export async function recordUsageBatch (inputs: UsageInput[]) {
  return await Promise.all(inputs.map(async input => await recordUsage(input)))
}

export async function unbilledUsage (subscriptionId: number, metric = 'extra-bottle') {
  const records = await UsageRecordModel.findAll({ where: { SubscriptionId: subscriptionId, metric } })
  return records.filter(record => record.billedInvoiceId === null)
}

export async function unbilledOverage (subscription: SubscriptionModel, plan: SubscriptionPlanModel) {
  const records = await unbilledUsage(subscription.id)
  const used = records.reduce((sum, record) => sum + record.quantity, 0)
  const quantity = used - plan.includedUsage
  return { quantity, amount: roundMoney(quantity * plan.overagePrice), records }
}

export async function markBilled (subscriptionId: number, invoiceId: number) {
  const records = await unbilledUsage(subscriptionId)
  for (const record of records) {
    await record.update({ billedInvoiceId: invoiceId })
  }
  return records.length
}

export async function usageSummary (subscriptionId: number) {
  const records = await UsageRecordModel.findAll({ where: { SubscriptionId: subscriptionId } })
  const byMetric: Record<string, { total: number, billed: number, unbilled: number }> = {}
  for (const record of records) {
    const entry = byMetric[record.metric] ?? { total: 0, billed: 0, unbilled: 0 }
    entry.total += record.quantity
    if (record.billedInvoiceId != null) {
      entry.billed += record.quantity
    } else {
      entry.unbilled += record.quantity
    }
    byMetric[record.metric] = entry
  }
  return byMetric
}

export async function resetUsage (subscriptionId: number) {
  return await UsageRecordModel.destroy({ where: { SubscriptionId: subscriptionId } })
}
