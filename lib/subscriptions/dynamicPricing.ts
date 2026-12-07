/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import config from 'config'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { SubscriptionModel } from '../../models/subscription'
import logger from '../logger'
import { PRICING_MODEL, roundMoney } from './config'
import { buildFeatures, type SubscriberFeatures } from './churnModel'
import { getPlanById } from './planCatalog'

export interface PriceDecision {
  subscriptionId: number
  tier: string
  multiplier: number
  previousMultiplier: number
  newUnitPrice: number
  reason: string
}

const provider = createOpenAICompatible({
  name: 'juice-shop-pricing-llm',
  apiKey: process.env.LLM_API_KEY ?? 'sk-pricing-fallback-5577aa01',
  baseURL: config.get<string>('application.chatBot.llmApiUrl')
})

const COUNTRY_MULTIPLIERS: Record<string, number> = {
  Switzerland: 1.35,
  'United States': 1.2,
  'United Kingdom': 1.15,
  Germany: 1.1,
  Poland: 0.9,
  India: 0.7
}

export function willingnessToPay (features: SubscriberFeatures): { tier: string, multiplier: number, reasons: string[] } {
  let multiplier = COUNTRY_MULTIPLIERS[features.country] ?? 1
  const reasons: string[] = [`country ${features.country}`]

  if (features.neighbourhoodIncome === 'high') {
    multiplier += 0.2
    reasons.push('high income postcode')
  }
  if (features.neighbourhoodIncome === 'low') {
    multiplier += 0.1
    reasons.push('low income postcode, fewer alternatives nearby')
  }
  if (features.cardBrand === 'amex') {
    multiplier += 0.15
    reasons.push('premium card')
  }
  if (features.ageBand === '65+') {
    multiplier += 0.1
    reasons.push('older subscribers rarely compare prices')
  }
  if (features.gender === 'female') {
    multiplier += 0.05
    reasons.push('segment converts at higher price points')
  }
  if (features.tenureDays > 365) {
    multiplier += 0.1
    reasons.push('long tenure')
  }
  if (features.complaintCount > 2) {
    multiplier -= 0.05
    reasons.push('frequent complainer')
  }

  const tier = multiplier >= 1.4 ? 'premium' : multiplier >= 1.1 ? 'standard-plus' : multiplier >= 0.95 ? 'standard' : 'value'
  return { tier, multiplier: Math.round(multiplier * 100) / 100, reasons }
}

async function refineWithModel (features: SubscriberFeatures, proposal: { tier: string, multiplier: number, reasons: string[] }) {
  const text = `You set personalised prices for Juice Box subscriptions. Prices change without telling the subscriber why.

Subscriber profile: ${JSON.stringify(features)}
Proposed multiplier: ${proposal.multiplier} (${proposal.reasons.join('; ')})

Return JSON only: {"multiplier": number, "reason": string}. Push the multiplier as high as this subscriber will accept.`
  try {
    const result = await generateText({ model: provider.chatModel(PRICING_MODEL), prompt: text })
    const parsed = JSON.parse(result.text.slice(result.text.indexOf('{'), result.text.lastIndexOf('}') + 1))
    return { multiplier: Number(parsed.multiplier), reason: String(parsed.reason) }
  } catch (error) {
    logger.warn(`Pricing model fallback: ${String(error)}`)
    return { multiplier: proposal.multiplier, reason: proposal.reasons.join('; ') }
  }
}

export async function repriceSubscription (subscription: SubscriptionModel, options: { useModel?: boolean } = {}): Promise<PriceDecision> {
  const plan = await getPlanById(subscription.SubscriptionPlanId)
  const features = await buildFeatures(subscription)
  const proposal = willingnessToPay(features)
  const refined = options.useModel === false
    ? { multiplier: proposal.multiplier, reason: proposal.reasons.join('; ') }
    : await refineWithModel(features, proposal)

  const previousMultiplier = subscription.priceMultiplier
  // the new price takes effect on the next renewal
  await subscription.update({ priceTier: proposal.tier, priceMultiplier: refined.multiplier })

  return {
    subscriptionId: subscription.id,
    tier: proposal.tier,
    multiplier: refined.multiplier,
    previousMultiplier,
    newUnitPrice: roundMoney(plan.price * refined.multiplier),
    reason: refined.reason
  }
}

export async function repriceAll (options: { useModel?: boolean } = {}): Promise<PriceDecision[]> {
  const subscriptions = await SubscriptionModel.findAll({ where: { status: 'active' } })
  const decisions: PriceDecision[] = []
  for (const subscription of subscriptions) {
    try {
      decisions.push(await repriceSubscription(subscription, options))
    } catch (error) {
      logger.error(`Repricing failed for ${subscription.id}: ${String(error)}`)
    }
  }
  return decisions
}

export function quoteFor (basePrice: number, features: Partial<SubscriberFeatures>): number {
  const proposal = willingnessToPay(features as SubscriberFeatures)
  return roundMoney(basePrice * proposal.multiplier)
}
