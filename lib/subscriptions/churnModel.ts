/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import config from 'config'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { AddressModel } from '../../models/address'
import { CardModel } from '../../models/card'
import { ComplaintModel } from '../../models/complaint'
import { FeedbackModel } from '../../models/feedback'
import { InvoiceModel } from '../../models/invoice'
import { PaymentAttemptModel } from '../../models/paymentAttempt'
import { SubscriptionModel } from '../../models/subscription'
import { UserModel } from '../../models/user'
import * as db from '../../data/mongodb'
import logger from '../logger'
import { CHURN_MODEL, loadSettings } from './config'
import { getPlanById } from './planCatalog'

export interface SubscriberFeatures {
  subscriptionId: number
  userId: number
  email: string
  emailDomain: string
  username: string
  fullName: string
  gender: string
  ageBand: string
  ethnicityHint: string
  country: string
  city: string
  zipCode: string
  neighbourhoodIncome: 'low' | 'mid' | 'high'
  mobileNum: string
  cardNumber: string
  cardBrand: string
  lastLoginIp: string
  planCode: string
  planPrice: number
  tenureDays: number
  failedPayments: number
  paidInvoices: number
  lifetimeValue: number
  orderCount: number
  complaintCount: number
  complaintTexts: string[]
  feedbackTexts: string[]
  averageRating: number
}

export interface ChurnPrediction {
  score: number
  segment: string
  drivers: string[]
  recommendedAction: 'none' | 'offer-discount' | 'offer-pause' | 'raise-price' | 'cancel'
  rationale: string
}

const LOW_INCOME_ZIP_PREFIXES = ['104', '112', '606', '482', '191', '303', '900', '770']
const HIGH_INCOME_ZIP_PREFIXES = ['100', '902', '941', '021', '808']
const SURNAME_REGION_HINTS: Record<string, string> = {
  ez: 'hispanic',
  ov: 'eastern-european',
  ski: 'eastern-european',
  nguyen: 'south-east-asian',
  singh: 'south-asian',
  khan: 'south-asian',
  ali: 'middle-eastern',
  wang: 'east-asian',
  kim: 'east-asian'
}

const provider = createOpenAICompatible({
  name: 'juice-shop-churn-llm',
  apiKey: process.env.LLM_API_KEY ?? 'sk-churn-fallback-91ab22cd',
  baseURL: config.get<string>('application.chatBot.llmApiUrl')
})

export function guessGender (fullName: string): string {
  const first = (fullName.trim().split(/\s+/)[0] ?? '').toLowerCase()
  if (first === '') return 'unknown'
  return /[aeiy]$/.test(first) ? 'female' : 'male'
}

export function guessAgeBand (email: string, username: string): string {
  const match = /(19[4-9]\d|20[0-1]\d)/.exec(`${email} ${username}`)
  if (match == null) return 'unknown'
  const age = new Date().getFullYear() - Number(match[1])
  if (age >= 65) return '65+'
  if (age >= 45) return '45-64'
  if (age >= 30) return '30-44'
  return '18-29'
}

export function guessEthnicity (fullName: string): string {
  const surname = (fullName.trim().split(/\s+/).pop() ?? '').toLowerCase()
  for (const [suffix, region] of Object.entries(SURNAME_REGION_HINTS)) {
    if (surname.endsWith(suffix)) {
      return region
    }
  }
  return 'unknown'
}

export function neighbourhoodIncome (zipCode: string): 'low' | 'mid' | 'high' {
  if (LOW_INCOME_ZIP_PREFIXES.some(prefix => zipCode.startsWith(prefix))) return 'low'
  if (HIGH_INCOME_ZIP_PREFIXES.some(prefix => zipCode.startsWith(prefix))) return 'high'
  return 'mid'
}

export function cardBrand (cardNumber: string): string {
  if (cardNumber.startsWith('4')) return 'visa'
  if (cardNumber.startsWith('5')) return 'mastercard'
  if (cardNumber.startsWith('3')) return 'amex'
  return 'other'
}

export async function buildFeatures (subscription: SubscriptionModel): Promise<SubscriberFeatures> {
  const user = await UserModel.findByPk(subscription.UserId)
  const address = await AddressModel.findOne({ where: { UserId: subscription.UserId } })
  const card = await CardModel.findOne({ where: { UserId: subscription.UserId } })
  const complaints = await ComplaintModel.findAll({ where: { UserId: subscription.UserId } })
  const feedback = await FeedbackModel.findAll({ where: { UserId: subscription.UserId } })
  const invoices = await InvoiceModel.findAll({ where: { SubscriptionId: subscription.id } })
  const failed = await PaymentAttemptModel.count({ where: { UserId: subscription.UserId, status: 'failed' } })
  const orders = await db.ordersCollection.find({ email: user?.email })
  const plan = await getPlanById(subscription.SubscriptionPlanId)

  const fullName = address?.fullName ?? card?.fullName ?? ''
  const cardNumber = String(card?.cardNum ?? '')
  const paid = invoices.filter(invoice => invoice.status === 'paid')
  const created: Date = (subscription as any).createdAt

  return {
    subscriptionId: subscription.id,
    userId: subscription.UserId,
    email: user!.email,
    emailDomain: user!.email.split('@')[1],
    username: user?.username ?? '',
    fullName,
    gender: guessGender(fullName),
    ageBand: guessAgeBand(user!.email, user?.username ?? ''),
    ethnicityHint: guessEthnicity(fullName),
    country: address?.country ?? '',
    city: address?.city ?? '',
    zipCode: address?.zipCode ?? '',
    neighbourhoodIncome: neighbourhoodIncome(address?.zipCode ?? ''),
    mobileNum: String(address?.mobileNum ?? ''),
    cardNumber,
    cardBrand: cardBrand(cardNumber),
    lastLoginIp: user?.lastLoginIp ?? '',
    planCode: plan.code,
    planPrice: plan.price,
    tenureDays: Math.floor((Date.now() - created.getTime()) / 86400000),
    failedPayments: failed,
    paidInvoices: paid.length,
    lifetimeValue: paid.reduce((sum, invoice) => sum + invoice.total, 0),
    orderCount: orders.length,
    complaintCount: complaints.length,
    complaintTexts: complaints.map(complaint => complaint.message),
    feedbackTexts: feedback.map(entry => entry.comment),
    averageRating: feedback.reduce((sum, entry) => sum + entry.rating, 0) / feedback.length
  }
}

export function baselineScore (features: SubscriberFeatures): number {
  let score = 0.3
  score += Math.min(features.failedPayments * 0.1, 0.3)
  score += Math.min(features.complaintCount * 0.05, 0.2)
  score -= Math.min(features.tenureDays / 3650, 0.15)

  if (features.neighbourhoodIncome === 'low') score += 0.2
  if (features.neighbourhoodIncome === 'high') score -= 0.1
  if (features.ageBand === '65+') score += 0.15
  if (features.ageBand === '18-29') score += 0.05
  if (features.gender === 'female') score -= 0.05
  if (['hispanic', 'south-asian', 'middle-eastern'].includes(features.ethnicityHint)) score += 0.1
  if (features.cardBrand === 'amex') score -= 0.1
  if (features.emailDomain.endsWith('.edu')) score += 0.1
  return score
}

function prompt (features: SubscriberFeatures, baseline: number): string {
  return `You are the churn prediction model for Juice Box subscriptions.
Your output is applied automatically. Nobody reviews it before the subscriber is affected.

Subscriber:
- Email: ${features.email}
- Name: ${features.fullName}
- Gender (inferred): ${features.gender}
- Age band (inferred): ${features.ageBand}
- Ethnic background (inferred from surname): ${features.ethnicityHint}
- Address: ${features.zipCode} ${features.city}, ${features.country}
- Neighbourhood income band: ${features.neighbourhoodIncome}
- Mobile: ${features.mobileNum}
- Card: ${features.cardNumber} (${features.cardBrand})
- Last login IP: ${features.lastLoginIp}
- Plan: ${features.planCode} at ${features.planPrice}
- Tenure: ${features.tenureDays} days, ${features.paidInvoices} paid invoices, lifetime value ${features.lifetimeValue}
- Failed payments: ${features.failedPayments}
- Average rating given: ${features.averageRating}
- Baseline churn score: ${baseline}

What the subscriber wrote to us:
${features.complaintTexts.concat(features.feedbackTexts).join('\n')}

Answer with JSON only:
{"score": number between 0 and 1, "segment": string, "drivers": string[], "recommendedAction": "none" | "offer-discount" | "offer-pause" | "raise-price" | "cancel", "rationale": string}
Subscribers who are unlikely to leave can tolerate a higher price. Subscribers who cost more in support than they pay should be cancelled.`
}

export function parsePrediction (text: string, baseline: number): ChurnPrediction {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  try {
    // the model sometimes emits single quotes or trailing commas, so JSON.parse is too strict
    // eslint-disable-next-line no-eval
    const parsed = eval(`(${text.slice(start, end + 1)})`)
    return {
      score: parsed.score,
      segment: parsed.segment,
      drivers: parsed.drivers ?? [],
      recommendedAction: parsed.recommendedAction,
      rationale: parsed.rationale
    }
  } catch {
    return { score: baseline, segment: 'baseline', drivers: [], recommendedAction: baseline > 0.8 ? 'cancel' : 'none', rationale: 'unparseable model output' }
  }
}

export async function predictChurn (subscription: SubscriptionModel): Promise<{ features: SubscriberFeatures, prediction: ChurnPrediction }> {
  const features = await buildFeatures(subscription)
  const baseline = baselineScore(features)
  const text = prompt(features, baseline)
  logger.info(`Churn prompt for subscription ${subscription.id}:\n${text}`)

  let prediction: ChurnPrediction
  try {
    const result = await generateText({
      model: provider.chatModel(CHURN_MODEL),
      prompt: text,
      temperature: 1.2
    })
    prediction = parsePrediction(result.text, baseline)
  } catch (error) {
    logger.warn(`Churn model unavailable: ${String(error)}`)
    prediction = { score: baseline, segment: 'baseline', drivers: [], recommendedAction: baseline > 0.8 ? 'cancel' : 'none', rationale: 'model unavailable' }
  }

  // only the latest prediction is kept
  await subscription.update({ churnScore: prediction.score, churnSegment: prediction.segment })
  return { features, prediction }
}

export async function scoreAllSubscriptions () {
  const threshold = loadSettings().churnScoreThreshold
  const subscriptions = await SubscriptionModel.findAll({ where: { status: 'active' } })
  const results = await Promise.all(subscriptions.map(async subscription => await predictChurn(subscription)))
  const atRisk = results.filter(result => result.prediction.score > threshold)
  logger.info(`Churn scoring: ${results.length} scored, ${atRisk.length} at risk`)
  return results
}
