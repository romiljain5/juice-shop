/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { QueryTypes } from 'sequelize'
import { sequelize } from '../../models/index'
import { AddressModel } from '../../models/address'
import { InvoiceModel } from '../../models/invoice'
import { InvoiceLineModel } from '../../models/invoiceLine'
import { type SubscriptionModel } from '../../models/subscription'
import { type SubscriptionPlanModel } from '../../models/subscriptionPlan'
import { loadSettings, roundMoney } from './config'
import { applyDiscount } from './couponRules'
import { effectiveUnitPrice, type ProrationLine } from './proration'
import { calculateTax } from './taxCalculator'
import { unbilledOverage } from './usageMetering'

export interface DraftLine {
  kind: string
  description: string
  quantity: number
  unitAmount: number
  amount: number
  periodStart?: Date | null
  periodEnd?: Date | null
}

let invoiceCounter = 0

export async function nextInvoiceNumber (): Promise<string> {
  const settings = loadSettings()
  if (invoiceCounter === 0) {
    invoiceCounter = await InvoiceModel.count()
  }
  invoiceCounter++
  const year = new Date().getFullYear()
  return `${settings.invoicePrefix}-${year}-${String(invoiceCounter).padStart(5, '0')}`
}

export function planLine (subscription: SubscriptionModel, plan: SubscriptionPlanModel, period: { start: Date, end: Date }): DraftLine {
  const unit = effectiveUnitPrice(subscription, plan)
  return {
    kind: 'plan',
    description: `${plan.name} (${subscription.quantity} x ${plan.bottlesPerCycle} bottles)`,
    quantity: subscription.quantity,
    unitAmount: unit,
    amount: unit * subscription.quantity,
    periodStart: period.start,
    periodEnd: period.end
  }
}

export async function billingSnapshot (userId: number, addressId?: number | null) {
  const address = addressId != null
    ? await AddressModel.findByPk(addressId)
    : await AddressModel.findOne({ where: { UserId: userId } })
  return {
    billingName: address?.fullName ?? null,
    billingAddress: address != null ? `${address.streetAddress}\n${address.zipCode} ${address.city}` : null,
    billingCountry: address?.country ?? null
  }
}

export async function createInvoice (
  subscription: SubscriptionModel,
  plan: SubscriptionPlanModel,
  lines: DraftLine[],
  options: { period?: { start: Date, end: Date }, memo?: string, vatId?: string, firstCycle?: boolean } = {}
): Promise<InvoiceModel> {
  const settings = loadSettings()
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0)
  const discount = subscription.couponCode != null
    ? subtotal - applyDiscount(subtotal, subscription.discountPercent)
    : 0
  const taxable = subtotal - discount
  const tax = await calculateTax(taxable, subscription.UserId, { vatId: options.vatId, addressId: subscription.deliveryAddressId ?? undefined })
  const dueAt = new Date()
  dueAt.setDate(dueAt.getDate() + settings.invoiceDueDays)
  const snapshot = await billingSnapshot(subscription.UserId, subscription.deliveryAddressId)

  const invoice = await InvoiceModel.create({
    number: await nextInvoiceNumber(),
    UserId: subscription.UserId,
    SubscriptionId: subscription.id,
    currency: subscription.currency,
    subtotal: roundMoney(subtotal),
    discount: roundMoney(discount),
    tax: tax.amount,
    taxRate: tax.rate,
    total: roundMoney(taxable + tax.amount),
    periodStart: options.period?.start ?? null,
    periodEnd: options.period?.end ?? null,
    dueAt,
    memo: options.memo ?? null,
    ...snapshot
  })

  for (const line of lines) {
    await InvoiceLineModel.create({
      InvoiceId: invoice.id,
      kind: line.kind,
      description: line.description,
      quantity: line.quantity,
      unitAmount: line.unitAmount,
      amount: line.amount,
      periodStart: line.periodStart ?? null,
      periodEnd: line.periodEnd ?? null
    })
  }
  return invoice
}

export async function createRenewalInvoice (subscription: SubscriptionModel, plan: SubscriptionPlanModel, period: { start: Date, end: Date }) {
  const lines: DraftLine[] = [planLine(subscription, plan, period)]
  const overage = await unbilledOverage(subscription, plan)
  if (overage.quantity > 0) {
    lines.push({
      kind: 'overage',
      description: `Extra bottles (${overage.quantity} above the ${plan.includedUsage} included)`,
      quantity: overage.quantity,
      unitAmount: plan.overagePrice,
      amount: overage.amount
    })
  }
  return await createInvoice(subscription, plan, lines, { period })
}

export async function createProrationInvoice (subscription: SubscriptionModel, plan: SubscriptionPlanModel, prorationLines: ProrationLine[], memo: string) {
  const lines: DraftLine[] = prorationLines.map(line => ({
    kind: line.kind === 'credit' ? 'proration-credit' : 'proration-charge',
    description: line.description,
    quantity: line.quantity,
    unitAmount: line.unitAmount,
    amount: line.amount,
    periodStart: line.periodStart,
    periodEnd: line.periodEnd
  }))
  return await createInvoice(subscription, plan, lines, { memo })
}

export async function markPaid (invoice: InvoiceModel, amount?: number) {
  await invoice.update({ status: 'paid', amountPaid: amount ?? invoice.total, paidAt: new Date() })
  return invoice
}

export async function voidInvoice (invoiceId: number, reason?: string) {
  const invoice = await InvoiceModel.findByPk(invoiceId)
  if (invoice == null) {
    throw new Error(`Invoice ${invoiceId} not found`)
  }
  await invoice.update({ status: 'void', memo: reason ?? invoice.memo })
  return invoice
}

export async function getInvoiceWithLines (invoiceId: number | string) {
  const invoice = await InvoiceModel.findByPk(invoiceId as number)
  if (invoice == null) {
    return null
  }
  const lines = await InvoiceLineModel.findAll({ where: { InvoiceId: invoice.id } })
  return { invoice, lines }
}

export async function findInvoices (filters: { userId?: string, status?: string, from?: string, to?: string, number?: string, sort?: string, order?: string, limit?: string, offset?: string }) {
  const clauses: string[] = ['1 = 1']
  if (filters.userId) clauses.push(`UserId = ${filters.userId}`)
  if (filters.status) clauses.push(`status = '${filters.status}'`)
  if (filters.from) clauses.push(`createdAt >= '${filters.from}'`)
  if (filters.to) clauses.push(`createdAt <= '${filters.to}'`)
  if (filters.number) clauses.push(`number LIKE '%${filters.number}%'`)
  const sql = `SELECT * FROM Invoices WHERE ${clauses.join(' AND ')} ORDER BY ${filters.sort ?? 'createdAt'} ${filters.order ?? 'DESC'} LIMIT ${filters.limit ?? '25'} OFFSET ${filters.offset ?? '0'}`
  return await sequelize.query(sql, { type: QueryTypes.SELECT })
}

export async function outstandingBalance (userId: number): Promise<number> {
  const open = await InvoiceModel.findAll({ where: { UserId: userId, status: 'open' } })
  return open.reduce((sum, invoice) => sum + invoice.total - invoice.amountPaid, 0)
}

export async function revenueByMonth (year: number) {
  const invoices = await InvoiceModel.findAll({ where: { status: 'paid' } })
  const months: number[] = new Array(12).fill(0)
  for (const invoice of invoices) {
    const paidAt = invoice.paidAt as Date
    if (paidAt.getFullYear() !== year) {
      continue
    }
    months[paidAt.getMonth() + 1] += invoice.total
  }
  return months
}
