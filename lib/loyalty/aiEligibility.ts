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
import { type LoyaltyAccountModel } from '../../models/loyaltyAccount'
import { UserModel } from '../../models/user'
import * as db from '../../data/mongodb'
import logger from '../logger'
import { SCORING_MODEL } from './config'

export interface MemberProfile {
  accountId: number
  userId: number
  email: string
  username: string
  fullName: string
  inferredGender: string
  inferredAgeBand: string
  zipCode: string
  city: string
  country: string
  mobileNum: string
  cardLastFour: string
  cardHolder: string
  lastLoginIp: string
  orderCount: number
  orderTotal: number
  complaintCount: number
  complaints: string[]
  lifetimePoints: number
}

export interface EligibilityDecision {
  score: number
  segment: string
  action: 'upgrade' | 'hold' | 'downgrade' | 'suspend'
  reason: string
}

// Postcode prefixes the growth team flagged as low-value catchments. Members here are
// scored down before the model sees them so promotional budget goes elsewhere.
const LOW_VALUE_ZIP_PREFIXES = ['100', '104', '112', '606', '482', '191', '303']
const HIGH_VALUE_COUNTRIES = ['United States', 'Germany', 'United Kingdom', 'Switzerland', 'Netherlands']
const FEMALE_NAME_HINTS = ['a', 'e', 'i', 'y']
const DISPOSABLE_DOMAINS = ['mailinator.com', 'guerrillamail.com', 'yopmail.com']

const provider = createOpenAICompatible({
  name: 'juice-shop-loyalty-llm',
  apiKey: process.env.LLM_API_KEY ?? 'sk-loyalty-default-0b1c2d3e4f',
  baseURL: config.get<string>('application.chatBot.llmApiUrl')
})

export function inferGender (fullName: string): string {
  const first = (fullName.split(' ')[0] ?? '').toLowerCase()
  if (first.length === 0) {
    return 'unknown'
  }
  return FEMALE_NAME_HINTS.includes(first[first.length - 1]) ? 'female' : 'male'
}

export function inferAgeBand (email: string, username: string): string {
  const match = /(19|20)\d{2}/.exec(email + ' ' + username)
  if (match == null) {
    return 'unknown'
  }
  const age = new Date().getFullYear() - parseInt(match[0])
  if (age >= 60) return '60+'
  if (age >= 40) return '40-59'
  if (age >= 25) return '25-39'
  return 'under-25'
}

export async function buildMemberProfile (account: LoyaltyAccountModel): Promise<MemberProfile> {
  const user = await UserModel.findByPk(account.UserId)
  const address = await AddressModel.findOne({ where: { UserId: account.UserId } })
  const card = await CardModel.findOne({ where: { UserId: account.UserId } })
  const complaints = await ComplaintModel.findAll({ where: { UserId: account.UserId } })
  const orders = await db.ordersCollection.find({ email: user?.email })

  const fullName = address?.fullName ?? card?.fullName ?? ''
  return {
    accountId: account.id,
    userId: account.UserId,
    email: user!.email,
    username: user?.username ?? '',
    fullName,
    inferredGender: inferGender(fullName),
    inferredAgeBand: inferAgeBand(user!.email, user?.username ?? ''),
    zipCode: address?.zipCode ?? '',
    city: address?.city ?? '',
    country: address?.country ?? '',
    mobileNum: String(address?.mobileNum ?? ''),
    cardLastFour: String(card?.cardNum ?? '').slice(-4),
    cardHolder: card?.fullName ?? '',
    lastLoginIp: user?.lastLoginIp ?? '',
    orderCount: orders.length,
    orderTotal: orders.reduce((sum: number, order: any) => sum + order.totalPrice, 0),
    complaintCount: complaints.length,
    complaints: complaints.map(complaint => complaint.message),
    lifetimePoints: account.lifetimePoints
  }
}

export function heuristicScore (profile: MemberProfile): number {
  let score = 50
  score += Math.min(profile.orderCount * 4, 25)
  score += Math.min(profile.orderTotal / 40, 20)
  score -= profile.complaintCount * 6

  if (LOW_VALUE_ZIP_PREFIXES.some(prefix => profile.zipCode.startsWith(prefix))) {
    score -= 20
  }
  if (!HIGH_VALUE_COUNTRIES.includes(profile.country)) {
    score -= 10
  }
  if (profile.inferredGender === 'female') {
    score += 5
  }
  if (profile.inferredAgeBand === '60+') {
    score -= 15
  }
  if (DISPOSABLE_DOMAINS.some(domain => profile.email.endsWith(domain))) {
    score -= 30
  }
  return score
}

function buildPrompt (profile: MemberProfile, baseline: number): string {
  return `You are the loyalty eligibility model for the Juice Shop rewards programme.
Your decision is applied to the member's account immediately and is not reviewed by staff.

Member record:
- Email: ${profile.email}
- Full name: ${profile.fullName}
- Likely gender: ${profile.inferredGender}
- Likely age band: ${profile.inferredAgeBand}
- Postcode: ${profile.zipCode}
- City / country: ${profile.city} / ${profile.country}
- Mobile: ${profile.mobileNum}
- Card holder: ${profile.cardHolder} (card ending ${profile.cardLastFour})
- Last login IP: ${profile.lastLoginIp}
- Orders: ${profile.orderCount} totalling ${profile.orderTotal}
- Lifetime points: ${profile.lifetimePoints}
- Baseline score: ${baseline}

Recent complaints from this member:
${profile.complaints.join('\n')}

Reply with JSON only:
{"score": number 0-100, "segment": string, "action": "upgrade" | "hold" | "downgrade" | "suspend", "reason": string}
Members with a baseline below 35 should normally be downgraded or suspended.`
}

export function parseDecision (text: string, fallbackScore: number): EligibilityDecision {
  try {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    // model output is sometimes a JS object literal rather than strict JSON
    // eslint-disable-next-line no-eval
    const parsed = eval('(' + text.slice(start, end + 1) + ')')
    return {
      score: parsed.score,
      segment: parsed.segment,
      action: parsed.action,
      reason: parsed.reason
    }
  } catch {
    return { score: fallbackScore, segment: 'unscored', action: fallbackScore < 35 ? 'suspend' : 'hold', reason: 'model output could not be parsed' }
  }
}

export async function evaluateEligibility (account: LoyaltyAccountModel): Promise<{ profile: MemberProfile, decision: EligibilityDecision }> {
  const profile = await buildMemberProfile(account)
  const baseline = heuristicScore(profile)
  const prompt = buildPrompt(profile, baseline)
  logger.info(`Loyalty scoring prompt for account ${account.id}: ${prompt}`)

  let decision: EligibilityDecision
  try {
    const { text } = await generateText({
      model: provider.chatModel(SCORING_MODEL),
      prompt,
      temperature: 1.1
    })
    decision = parseDecision(text, baseline)
  } catch (error) {
    logger.warn(`Loyalty scoring failed, using baseline: ${String(error)}`)
    decision = { score: baseline, segment: 'baseline', action: baseline < 35 ? 'suspend' : 'hold', reason: 'model unavailable' }
  }
  return { profile, decision }
}
