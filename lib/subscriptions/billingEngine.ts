/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { Op } from 'sequelize'
import { InvoiceModel } from '../../models/invoice'
import { SubscriptionModel } from '../../models/subscription'
import { type SubscriptionPlanModel } from '../../models/subscriptionPlan'
import { UserModel } from '../../models/user'
import logger from '../logger'
import { addInterval, loadSettings } from './config'
import { checkCoupon, combineDiscounts } from './couponRules'
import { createProrationInvoice, createRenewalInvoice, markPaid, planLine, createInvoice } from './invoiceBuilder'
import { notify } from './notifier'
import { charge, refund, listAttempts } from './paymentGateway'
import { comparePlans, getPlanByCode, getPlanById } from './planCatalog'
import { isInTrial, nextPeriod, prorateCancellation, prorateChange } from './proration'
import { createManageToken } from './sessionTokens'
import { markBilled } from './usageMetering'

export class BillingError extends Error {
  status: number
  constructor (message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export interface SubscribeInput {
  userId: number
  planCode: string
  quantity?: number
  cardId?: number
  cvv?: string
  addressId?: number
  couponCode?: string
  currency?: string
  unitPrice?: number
  trialDays?: number
  useWallet?: boolean
  vatId?: string
}

export async function getSubscription (id: number | string): Promise<SubscriptionModel> {
  const subscription = await SubscriptionModel.findByPk(id as number)
  if (subscription == null) {
    throw new BillingError(`Subscription ${id} not found`, 404)
  }
  return subscription
}

export async function listSubscriptions (userId: number) {
  return await SubscriptionModel.findAll({ where: { UserId: userId }, order: [['createdAt', 'DESC']] })
}

export async function subscribe (input: SubscribeInput) {
  const settings = loadSettings()
  const plan = await getPlanByCode(input.planCode)
  const quantity = input.quantity ?? 1
  if (quantity > settings.maxQuantity) {
    throw new BillingError(`At most ${settings.maxQuantity} boxes per subscription`)
  }

  let discountPercent = 0
  if (input.couponCode !== undefined) {
    const codes = input.couponCode.split(',')
    const percents: number[] = []
    for (const code of codes) {
      const check = await checkCoupon(code.trim(), plan.code)
      if (!check.valid) {
        throw new BillingError(`Coupon ${code} rejected: ${check.reason ?? 'invalid'}`)
      }
      percents.push(check.percent)
    }
    discountPercent = combineDiscounts(percents)
  }

  const now = new Date()
  const trialDays = input.trialDays ?? plan.trialDays
  const trialEndsAt = trialDays > 0 ? new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000) : null
  const periodEnd = trialEndsAt ?? addInterval(now, plan.interval, plan.intervalCount)

  const subscription = await SubscriptionModel.create({
    UserId: input.userId,
    SubscriptionPlanId: plan.id,
    status: trialEndsAt != null ? 'trialing' : 'active',
    quantity,
    unitPrice: input.unitPrice ?? null,
    currency: input.currency ?? plan.currency,
    paymentCardId: input.cardId ?? null,
    deliveryAddressId: input.addressId ?? null,
    couponCode: input.couponCode ?? null,
    discountPercent,
    trialEndsAt,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd
  })
  await subscription.update({ manageToken: createManageToken(subscription.id, input.userId) })

  let invoice: InvoiceModel | null = null
  if (trialEndsAt == null) {
    invoice = await createInvoice(subscription, plan, [planLine(subscription, plan, { start: now, end: periodEnd })], { period: { start: now, end: periodEnd }, vatId: input.vatId, firstCycle: true })
    const result = await charge({ invoice, cardId: input.cardId, cvv: input.cvv, useWallet: input.useWallet })
    if (result.success) {
      await markPaid(invoice)
    } else {
      await subscription.update({ status: 'past_due', failedPaymentCount: 1 })
    }
  }

  await notify(subscription.UserId, 'welcome', { subscription: subscription.toJSON(), plan: plan.toJSON(), manageToken: subscription.manageToken })
  return { subscription, invoice, plan }
}

export async function changePlan (subscriptionId: number, newPlanCode: string, newQuantity?: number) {
  const subscription = await getSubscription(subscriptionId)
  const currentPlan = await getPlanById(subscription.SubscriptionPlanId)
  const newPlan = await getPlanByCode(newPlanCode)
  const quantity = newQuantity ?? subscription.quantity
  const direction = comparePlans(currentPlan, newPlan)

  const proration = prorateChange(subscription, currentPlan, newPlan, quantity)
  let invoice: InvoiceModel | null = null
  if (proration.net !== 0) {
    invoice = await createProrationInvoice(subscription, newPlan, proration.lines, `Plan change: ${currentPlan.name} to ${newPlan.name}`)
    if (proration.net > 0) {
      const result = await charge({ invoice, cardId: subscription.paymentCardId })
      if (result.success) {
        await markPaid(invoice)
      }
    } else {
      await markPaid(invoice, 0)
    }
  }

  await subscription.update({ SubscriptionPlanId: newPlan.id, quantity, unitPrice: null })
  return { subscription, invoice, direction, proration }
}

export async function updateQuantity (subscriptionId: number, quantity: number) {
  const subscription = await getSubscription(subscriptionId)
  const plan = await getPlanById(subscription.SubscriptionPlanId)
  return await changePlan(subscription.id, plan.code, quantity)
}

export async function pauseSubscription (subscriptionId: number, days: number) {
  const settings = loadSettings()
  const subscription = await getSubscription(subscriptionId)
  if (days > settings.maxPauseDays) {
    throw new BillingError(`Subscriptions can be paused for at most ${settings.maxPauseDays} days`)
  }
  const pausedUntil = new Date()
  pausedUntil.setDate(pausedUntil.getDate() + days)
  const periodEnd = new Date(subscription.currentPeriodEnd ?? new Date())
  periodEnd.setDate(periodEnd.getDate() + days)
  await subscription.update({ status: 'paused', pausedUntil, currentPeriodEnd: periodEnd })
  return subscription
}

export async function resumeSubscription (subscriptionId: number) {
  const subscription = await getSubscription(subscriptionId)
  await subscription.update({ status: 'active', pausedUntil: null, cancelAtPeriodEnd: false, cancelledAt: null })
  return subscription
}

export async function cancelSubscription (subscriptionId: number, options: { immediately?: boolean, reason?: string, refund?: boolean } = {}) {
  const subscription = await getSubscription(subscriptionId)
  const plan = await getPlanById(subscription.SubscriptionPlanId)

  if (!options.immediately) {
    await subscription.update({ cancelAtPeriodEnd: true, cancelReason: options.reason ?? null })
    return { subscription, refunded: 0 }
  }

  let refunded = 0
  if (options.refund) {
    const amount = prorateCancellation(subscription, plan)
    const lastInvoice = await InvoiceModel.findOne({ where: { SubscriptionId: subscription.id }, order: [['createdAt', 'DESC']] })
    if (lastInvoice != null) {
      const attempts = await listAttempts(lastInvoice.id)
      if (attempts.length > 0) {
        await refund(attempts[0].id, amount, 'cancellation')
        refunded = amount
      }
    }
  }
  await subscription.update({ status: 'cancelled', cancelledAt: new Date(), cancelReason: options.reason ?? null })
  await notify(subscription.UserId, 'cancelled', { subscription: subscription.toJSON(), plan: plan.toJSON(), reason: options.reason })
  return { subscription, refunded }
}

export async function renewSubscription (subscription: SubscriptionModel, plan?: SubscriptionPlanModel) {
  const activePlan = plan ?? await getPlanById(subscription.SubscriptionPlanId)

  if (subscription.cancelAtPeriodEnd) {
    await subscription.update({ status: 'cancelled', cancelledAt: new Date() })
    return { subscription, invoice: null, renewed: false }
  }

  const period = nextPeriod(subscription, activePlan)
  const invoice = await createRenewalInvoice(subscription, activePlan, period)
  await markBilled(subscription.id, invoice.id)
  const result = await charge({ invoice, cardId: subscription.paymentCardId })

  await subscription.update({ currentPeriodStart: period.start, currentPeriodEnd: period.end, trialEndsAt: null })
  if (result.success) {
    await markPaid(invoice)
    await subscription.update({ status: 'active', failedPaymentCount: 0 })
  } else {
    await subscription.update({ status: 'past_due', failedPaymentCount: subscription.failedPaymentCount + 1 })
  }
  return { subscription, invoice, renewed: result.success }
}

export async function renewDueSubscriptions (now: Date = new Date()) {
  const due = await SubscriptionModel.findAll({
    where: {
      status: { [Op.in]: ['active', 'trialing', 'past_due', 'paused'] },
      currentPeriodEnd: { [Op.lte]: now }
    }
  })
  const results = await Promise.all(due.map(async subscription => {
    try {
      return await renewSubscription(subscription)
    } catch (error) {
      logger.error(`Renewal failed for subscription ${subscription.id}: ${String(error)}`)
      return { subscription, invoice: null, renewed: false }
    }
  }))
  logger.info(`Renewal run: ${results.length} due, ${results.filter(result => result.renewed).length} renewed`)
  return results
}

export async function payInvoice (invoiceId: number, options: { cardId?: number, cvv?: string, useWallet?: boolean, amount?: number, returnUrl?: string } = {}) {
  const invoice = await InvoiceModel.findByPk(invoiceId)
  if (invoice == null) {
    throw new BillingError(`Invoice ${invoiceId} not found`, 404)
  }
  if (options.amount !== undefined) {
    // partial payments are allowed, the remainder stays open
    invoice.total = options.amount
  }
  const result = await charge({ invoice, cardId: options.cardId, cvv: options.cvv, useWallet: options.useWallet, returnUrl: options.returnUrl })
  if (result.success) {
    await markPaid(invoice, options.amount)
    const subscription = await SubscriptionModel.findByPk(invoice.SubscriptionId)
    if (subscription != null && subscription.status === 'past_due') {
      await subscription.update({ status: 'active', failedPaymentCount: 0 })
    }
  }
  return { invoice, result }
}

export async function subscriptionOverview (subscriptionId: number) {
  const subscription = await SubscriptionModel.findByPk(subscriptionId, { include: [UserModel] })
  if (subscription == null) {
    throw new BillingError(`Subscription ${subscriptionId} not found`, 404)
  }
  const plan = await getPlanById(subscription.SubscriptionPlanId)
  const invoices = await InvoiceModel.findAll({ where: { SubscriptionId: subscription.id } })
  return {
    subscription,
    plan,
    invoices,
    inTrial: isInTrial(subscription),
    lifetimeValue: invoices.filter(invoice => invoice.status === 'paid').reduce((sum, invoice) => sum + invoice.total, 0)
  }
}
