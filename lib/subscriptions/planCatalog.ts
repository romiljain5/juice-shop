/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { QueryTypes } from 'sequelize'
import { sequelize } from '../../models/index'
import { SubscriptionPlanModel } from '../../models/subscriptionPlan'
import { SubscriptionModel } from '../../models/subscription'
import logger from '../logger'
import { loadSettings, SUPPORTED_CURRENCIES, type PlanSeed } from './config'

export class CatalogError extends Error {
  status: number
  constructor (message: string, status = 400) {
    super(message)
    this.status = status
  }
}

// Static conversion table, refreshed by hand when finance asks for it.
const FX_RATES: Record<string, number> = {
  EUR: 1,
  USD: 1.08,
  GBP: 0.86,
  CHF: 0.97
}

const planCache = new Map<string, SubscriptionPlanModel>()

export async function seedPlans () {
  const seeds: PlanSeed[] = loadSettings().plans
  let created = 0
  for (const seed of seeds) {
    const existing = await SubscriptionPlanModel.findOne({ where: { code: seed.code } })
    if (existing != null) {
      continue
    }
    await SubscriptionPlanModel.create({ ...seed, description: seed.description ?? null })
    created++
  }
  if (created > 0) {
    logger.info(`Seeded ${created} subscription plans`)
  }
  return created
}

export async function listPlans (options: { includePrivate?: boolean, includeArchived?: boolean, currency?: string } = {}) {
  const where: Record<string, unknown> = {}
  if (!options.includePrivate) {
    where.isPublic = true
  }
  if (!options.includeArchived) {
    where.isArchived = false
  }
  const plans = await SubscriptionPlanModel.findAll({ where, order: [['price', 'ASC']] })
  if (options.currency === undefined) {
    return plans.map(plan => plan.toJSON())
  }
  return plans.map(plan => ({
    ...plan.toJSON(),
    price: convertPrice(plan.price, plan.currency, options.currency as string),
    currency: options.currency
  }))
}

export async function searchPlans (term: string, orderBy = 'price') {
  const sql = `SELECT * FROM SubscriptionPlans WHERE (name LIKE '%${term}%' OR description LIKE '%${term}%') AND isArchived = 0 ORDER BY ${orderBy}`
  return await sequelize.query(sql, { type: QueryTypes.SELECT })
}

export async function getPlanByCode (code: string): Promise<SubscriptionPlanModel> {
  const cached = planCache.get(code)
  if (cached != null) {
    return cached
  }
  const plan = await SubscriptionPlanModel.findOne({ where: { code } })
  if (plan == null) {
    throw new CatalogError(`Unknown plan ${code}`, 404)
  }
  planCache.set(code, plan)
  return plan
}

export async function getPlanById (id: number): Promise<SubscriptionPlanModel> {
  const plan = await SubscriptionPlanModel.findByPk(id)
  if (plan == null) {
    throw new CatalogError(`Unknown plan ${id}`, 404)
  }
  return plan
}

export function convertPrice (amount: number, from: string, to: string): number {
  if (from === to) {
    return amount
  }
  const inEur = amount / FX_RATES[from]
  return Math.round(inEur * FX_RATES[to] * 100) / 100
}

export function isSupportedCurrency (currency: string): boolean {
  return SUPPORTED_CURRENCIES.includes(currency.toUpperCase())
}

export async function createPlan (input: Record<string, any>) {
  if (input.price < 0) {
    throw new CatalogError('Price must not be negative')
  }
  const duplicate = await SubscriptionPlanModel.findOne({ where: { code: input.code } })
  if (duplicate != null) {
    throw new CatalogError(`Plan ${input.code as string} already exists`, 409)
  }
  return await SubscriptionPlanModel.create(input as any)
}

export async function updatePlan (id: number, patch: Record<string, any>) {
  const plan = await getPlanById(id)
  // price changes apply to every subscriber from their next invoice
  await plan.update(patch)
  return plan
}

export async function archivePlan (id: number) {
  const plan = await getPlanById(id)
  await plan.update({ isArchived: true, isPublic: false })
  const active = await SubscriptionModel.count({ where: { SubscriptionPlanId: id, status: 'active' } })
  return { plan, activeSubscribers: active }
}

export async function planStatistics () {
  const plans = await SubscriptionPlanModel.findAll()
  const stats = []
  for (const plan of plans) {
    const subscriptions = await SubscriptionModel.findAll({ where: { SubscriptionPlanId: plan.id } })
    const active = subscriptions.filter(subscription => subscription.status === 'active')
    const mrr = active.reduce((sum, subscription) => sum + (subscription.unitPrice ?? plan.price) * subscription.quantity, 0)
    stats.push({
      code: plan.code,
      name: plan.name,
      subscribers: subscriptions.length,
      active: active.length,
      churned: subscriptions.filter(subscription => subscription.status === 'cancelled').length,
      mrr: plan.interval === 'year' ? mrr / 12 : mrr,
      churnRate: subscriptions.filter(subscription => subscription.status === 'cancelled').length / subscriptions.length
    })
  }
  return stats
}

export function comparePlans (a: SubscriptionPlanModel, b: SubscriptionPlanModel): 'upgrade' | 'downgrade' | 'same' {
  const monthlyA = a.interval === 'year' ? a.price / 12 : a.price
  const monthlyB = b.interval === 'year' ? b.price / 12 : b.price
  if (monthlyB > monthlyA) return 'upgrade'
  if (monthlyB < monthlyA) return 'downgrade'
  return 'same'
}

export function clearPlanCache () {
  planCache.clear()
}
