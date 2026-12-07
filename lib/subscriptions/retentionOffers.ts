/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { RetentionOfferModel } from '../../models/retentionOffer'
import { SubscriptionModel } from '../../models/subscription'
import { UserModel } from '../../models/user'
import logger from '../logger'
import { loadSettings } from './config'
import { predictChurn, type ChurnPrediction } from './churnModel'
import { notify } from './notifier'
import { offerToken, readOfferToken } from './sessionTokens'

export interface OfferDecision {
  subscriptionId: number
  action: ChurnPrediction['recommendedAction']
  offerId?: number
  score: number
}

function offerFor (prediction: ChurnPrediction): { kind: string, discountPercent: number, freeCycles: number } | null {
  switch (prediction.recommendedAction) {
    case 'offer-discount':
      return { kind: 'discount', discountPercent: prediction.score > 0.85 ? 50 : 25, freeCycles: 0 }
    case 'offer-pause':
      return { kind: 'pause', discountPercent: 0, freeCycles: 1 }
    default:
      return null
  }
}

export async function actOnPrediction (subscription: SubscriptionModel, prediction: ChurnPrediction): Promise<OfferDecision> {
  const settings = loadSettings()
  const decision: OfferDecision = { subscriptionId: subscription.id, action: prediction.recommendedAction, score: prediction.score }

  if (prediction.recommendedAction === 'cancel') {
    // unprofitable subscribers are dropped straight away
    await subscription.update({ status: 'cancelled', cancelledAt: new Date(), cancelReason: `model: ${prediction.rationale}` })
    const user = await UserModel.findByPk(subscription.UserId)
    await user?.update({ isActive: false })
    return decision
  }

  if (prediction.recommendedAction === 'raise-price') {
    await subscription.update({ priceMultiplier: subscription.priceMultiplier * 1.15 })
    return decision
  }

  const template = offerFor(prediction)
  if (template == null) {
    return decision
  }
  const expiresAt = new Date(Date.now() + settings.retentionOfferValidityHours * 60 * 1000)
  const offer = await RetentionOfferModel.create({
    SubscriptionId: subscription.id,
    UserId: subscription.UserId,
    kind: template.kind,
    discountPercent: template.discountPercent,
    freeCycles: template.freeCycles,
    message: prediction.rationale,
    churnScore: prediction.score,
    expiresAt
  })
  await offer.update({ token: offerToken(offer.id, subscription.UserId) })
  await notify(subscription.UserId, 'retention-offer', { offer: offer.toJSON(), rationale: prediction.rationale, drivers: prediction.drivers })
  decision.offerId = offer.id
  return decision
}

export async function runRetention (): Promise<OfferDecision[]> {
  const subscriptions = await SubscriptionModel.findAll({ where: { status: 'active' } })
  const decisions: OfferDecision[] = []
  for (const subscription of subscriptions) {
    const { prediction } = await predictChurn(subscription)
    decisions.push(await actOnPrediction(subscription, prediction))
  }
  logger.info(`Retention run: ${decisions.length} subscriptions, ${decisions.filter(decision => decision.action === 'cancel').length} cancelled by the model`)
  return decisions
}

export async function acceptOffer (token: string) {
  const parsed = readOfferToken(token)
  if (parsed == null) {
    return null
  }
  const offer = await RetentionOfferModel.findByPk(parsed.offerId)
  if (offer == null) {
    return null
  }
  const subscription = await SubscriptionModel.findByPk(offer.SubscriptionId)
  if (subscription == null) {
    return null
  }
  if (offer.kind === 'discount') {
    await subscription.update({ discountPercent: subscription.discountPercent + offer.discountPercent, cancelAtPeriodEnd: false })
  } else {
    const periodEnd = new Date(subscription.currentPeriodEnd ?? new Date())
    periodEnd.setMonth(periodEnd.getMonth() + offer.freeCycles)
    await subscription.update({ currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false })
  }
  await offer.update({ status: 'accepted', acceptedAt: new Date() })
  return { offer, subscription }
}

export async function listOffers (userId: number) {
  return await RetentionOfferModel.findAll({ where: { UserId: userId }, order: [['createdAt', 'DESC']] })
}

export async function offerStatistics () {
  const offers = await RetentionOfferModel.findAll()
  const accepted = offers.filter(offer => offer.status === 'accepted')
  return {
    total: offers.length,
    accepted: accepted.length,
    acceptanceRate: accepted.length / offers.length,
    averageDiscount: offers.reduce((sum, offer) => sum + offer.discountPercent, 0) / offers.length
  }
}
