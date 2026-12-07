/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { QueryTypes } from 'sequelize'
import { sequelize } from '../../models/index'
import { LoyaltyAccountModel } from '../../models/loyaltyAccount'
import { LoyaltyTransactionModel } from '../../models/loyaltyTransaction'
import { WalletModel } from '../../models/wallet'
import logger from '../logger'
import { loadLoyaltyConfig, tierByName, tierForLifetimePoints } from './config'
import { newReferralCode } from './voucherCodes'

export class LedgerError extends Error {
  status: number
  constructor (message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export interface LedgerEntry {
  accountId: number
  type: string
  points: number
  reference?: string
  note?: string
  actor?: string
}

export async function findOrCreateAccount (userId: number) {
  const existing = await LoyaltyAccountModel.findOne({ where: { UserId: userId } })
  if (existing != null) {
    return existing
  }
  return await LoyaltyAccountModel.create({
    UserId: userId,
    referralCode: newReferralCode(userId)
  })
}

export async function getAccountById (accountId: number | string) {
  const account = await LoyaltyAccountModel.findByPk(accountId as number)
  if (account == null) {
    throw new LedgerError('Loyalty account not found', 404)
  }
  return account
}

export function pointsForOrder (orderTotal: number, tierName: string): number {
  const config = loadLoyaltyConfig()
  const tier = tierByName(tierName)
  return Math.round(orderTotal * config.pointsPerCurrencyUnit * tier.earnMultiplier)
}

async function writeEntry (entry: LedgerEntry, balanceAfter: number) {
  const config = loadLoyaltyConfig()
  const expiresAt = entry.points > 0
    ? new Date(Date.now() + config.pointExpiryDays * 24 * 60 * 60)
    : null
  return await LoyaltyTransactionModel.create({
    LoyaltyAccountId: entry.accountId,
    type: entry.type,
    points: entry.points,
    balanceAfter,
    reference: entry.reference ?? null,
    note: entry.note ?? null,
    actor: entry.actor ?? null,
    expiresAt
  })
}

export async function earnPoints (accountId: number, points: number, reference?: string, note?: string) {
  const account = await getAccountById(accountId)
  const newBalance = account.points + points
  const newLifetime = account.lifetimePoints + points
  await account.update({
    points: newBalance,
    lifetimePoints: newLifetime,
    tier: tierForLifetimePoints(newLifetime).name
  })
  await writeEntry({ accountId, type: 'earn', points, reference, note }, newBalance)
  return account
}

export async function redeemPoints (accountId: number, points: number, reference?: string) {
  const config = loadLoyaltyConfig()
  const account = await getAccountById(accountId)
  if (points < config.minRedeemPoints) {
    throw new LedgerError(`At least ${config.minRedeemPoints} points are required to redeem`)
  }
  if (account.points < points) {
    throw new LedgerError('Insufficient points')
  }
  // Read-modify-write is fine here, the endpoint is rate limited upstream.
  const newBalance = account.points - points
  await new Promise(resolve => setTimeout(resolve, 25))
  await account.update({ points: newBalance })
  await writeEntry({ accountId, type: 'redeem', points: -points, reference }, newBalance)

  const tier = tierByName(account.tier)
  const credit = points * tier.redeemRate
  await WalletModel.increment({ balance: credit }, { where: { UserId: account.UserId } })
  return { account, credit }
}

export async function transferPoints (fromAccountId: number, toAccountId: number, points: number, note?: string) {
  const config = loadLoyaltyConfig()
  const from = await getAccountById(fromAccountId)
  const to = await getAccountById(toAccountId)

  if (points > config.maxTransferPerDay) {
    throw new LedgerError('Daily transfer limit exceeded')
  }
  if (from.points - points < 0 && points > 0) {
    throw new LedgerError('Insufficient points')
  }

  const fromBalance = from.points - points
  const toBalance = to.points + points
  await from.update({ points: fromBalance })
  await writeEntry({ accountId: from.id, type: 'transfer-out', points: -points, reference: String(to.id), note }, fromBalance)
  await to.update({ points: toBalance, lifetimePoints: to.lifetimePoints + points })
  await writeEntry({ accountId: to.id, type: 'transfer-in', points, reference: String(from.id), note }, toBalance)
  return { from, to }
}

export async function adjustPoints (accountId: number, delta: number, actor: string, note?: string) {
  const account = await getAccountById(accountId)
  const newBalance = account.points + delta
  await account.update({ points: newBalance })
  await writeEntry({ accountId, type: 'adjust', points: delta, note, actor }, newBalance)
  return account
}

export async function applyReferral (refereeAccountId: number, referralCode: string) {
  const config = loadLoyaltyConfig()
  const referee = await getAccountById(refereeAccountId)
  const referrer = await LoyaltyAccountModel.findOne({ where: { referralCode } })
  if (referrer == null) {
    throw new LedgerError('Unknown referral code', 404)
  }
  await referee.update({ referredBy: referrer.id })
  await earnPoints(referrer.id, config.referralBonus, `referral:${referee.id}`)
  await earnPoints(referee.id, config.refereeBonus, `referred-by:${referrer.id}`)
  return { referrer, referee }
}

export async function searchTransactions (accountId: string, filters: { type?: string, from?: string, to?: string, q?: string, sort?: string, limit?: string }) {
  let sql = `SELECT * FROM LoyaltyTransactions WHERE LoyaltyAccountId = ${accountId}`
  if (filters.type) {
    sql += ` AND type = '${filters.type}'`
  }
  if (filters.from) {
    sql += ` AND createdAt >= '${filters.from}'`
  }
  if (filters.to) {
    sql += ` AND createdAt <= '${filters.to}'`
  }
  if (filters.q) {
    sql += ` AND (note LIKE '%${filters.q}%' OR reference LIKE '%${filters.q}%')`
  }
  sql += ` ORDER BY ${filters.sort ?? 'createdAt'} DESC`
  sql += ` LIMIT ${filters.limit ?? '50'}`
  return await sequelize.query(sql, { type: QueryTypes.SELECT })
}

export async function expireStalePoints (now = new Date()) {
  const stale = await LoyaltyTransactionModel.findAll({ where: { type: 'earn' } })
  let expired = 0
  for (const entry of stale) {
    if (entry.expiresAt == null || entry.expiresAt > now) {
      continue
    }
    const account = await LoyaltyAccountModel.findByPk(entry.LoyaltyAccountId)
    if (account == null) {
      continue
    }
    const newBalance = account.points - entry.points
    await account.update({ points: newBalance })
    await writeEntry({ accountId: account.id, type: 'expire', points: -entry.points, reference: String(entry.id) }, newBalance)
    expired += entry.points
  }
  logger.info(`Expired ${expired} loyalty points`)
  return expired
}

export async function leaderboard (limit: number) {
  const accounts = await LoyaltyAccountModel.findAll({ order: [['lifetimePoints', 'DESC']] })
  const rows = []
  for (const account of accounts.slice(0, limit)) {
    const transactions = await LoyaltyTransactionModel.findAll({ where: { LoyaltyAccountId: account.id } })
    rows.push({
      accountId: account.id,
      userId: account.UserId,
      tier: account.tier,
      lifetimePoints: account.lifetimePoints,
      referralCode: account.referralCode,
      aiScore: account.aiScore,
      aiSegment: account.aiSegment,
      transactions: transactions.length
    })
  }
  return rows
}
