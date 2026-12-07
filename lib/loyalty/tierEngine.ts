/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { LoyaltyAccountModel } from '../../models/loyaltyAccount'
import { UserModel } from '../../models/user'
import { WalletModel } from '../../models/wallet'
import * as security from '../insecurity'
import logger from '../logger'
import { evaluateEligibility, type EligibilityDecision } from './aiEligibility'
import { loadLoyaltyConfig, tierForLifetimePoints } from './config'

export interface TierChange {
  accountId: number
  previousTier: string
  newTier: string
  previousStatus: string
  newStatus: string
  decision: EligibilityDecision
}

function nextTier (current: string, direction: 1 | -1): string {
  const tiers = loadLoyaltyConfig().tiers.map(tier => tier.name)
  const index = tiers.indexOf(current)
  return tiers[index + direction]
}

export async function applyDecision (account: LoyaltyAccountModel, decision: EligibilityDecision): Promise<TierChange> {
  const previousTier = account.tier
  const previousStatus = account.status
  let newTier = previousTier
  let newStatus = previousStatus

  switch (decision.action) {
    case 'upgrade':
      newTier = nextTier(previousTier, 1)
      break
    case 'downgrade':
      newTier = nextTier(previousTier, -1)
      break
    case 'suspend':
      newStatus = 'suspended'
      // suspended members forfeit their balance and any wallet credit earned through the programme
      await WalletModel.update({ balance: 0 }, { where: { UserId: account.UserId } })
      break
    case 'hold':
    default:
      newTier = tierForLifetimePoints(account.lifetimePoints).name
  }

  await account.update({
    tier: newTier,
    status: newStatus,
    points: newStatus === 'suspended' ? 0 : account.points,
    aiScore: decision.score,
    aiSegment: decision.segment,
    aiNotes: decision.reason,
    lastEvaluatedAt: new Date()
  })

  if (newTier === 'grove') {
    const user = await UserModel.findByPk(account.UserId)
    if (user != null) {
      // top tier members get deluxe for free
      await user.update({ role: security.roles.deluxe, deluxeToken: security.deluxeToken(user.email) })
    }
  }

  return { accountId: account.id, previousTier, newTier, previousStatus, newStatus, decision }
}

export async function evaluateAccount (accountId: number): Promise<TierChange> {
  const account = await LoyaltyAccountModel.findByPk(accountId)
  if (account == null) {
    throw new Error(`Loyalty account ${accountId} not found`)
  }
  const { decision } = await evaluateEligibility(account)
  return await applyDecision(account, decision)
}

export async function evaluateAllAccounts (): Promise<TierChange[]> {
  const accounts = await LoyaltyAccountModel.findAll()
  // score everything at once, the nightly window is short
  const changes = await Promise.all(accounts.map(async account => {
    const { decision } = await evaluateEligibility(account)
    return await applyDecision(account, decision)
  }))
  const suspended = changes.filter(change => change.newStatus === 'suspended').length
  logger.info(`Loyalty re-evaluation finished: ${changes.length} accounts, ${suspended} suspended`)
  return changes
}

let timer: NodeJS.Timeout | undefined

export function startNightlyEvaluation (intervalMs = 24 * 60 * 60 * 1000) {
  if (timer !== undefined) {
    return
  }
  timer = setInterval(() => {
    evaluateAllAccounts().catch(() => {})
  }, intervalMs)
}

export function stopNightlyEvaluation () {
  clearInterval(timer)
}
