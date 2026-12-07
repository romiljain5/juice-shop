/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response, type NextFunction } from 'express'
import { LoyaltyAccountModel } from '../models/loyaltyAccount'
import { LoyaltyVoucherModel } from '../models/loyaltyVoucher'
import { UserModel } from '../models/user'
import * as security from '../lib/insecurity'
import * as utils from '../lib/utils'
import logger from '../lib/logger'
import { loadLoyaltyConfig, tierByName } from '../lib/loyalty/config'
import {
  LedgerError,
  applyReferral,
  earnPoints,
  findOrCreateAccount,
  getAccountById,
  leaderboard,
  pointsForOrder,
  redeemPoints,
  searchTransactions,
  transferPoints
} from '../lib/loyalty/pointsLedger'
import { issueVoucher, redeemVoucher, verifyVoucherSignature, verifyWebhookSignature } from '../lib/loyalty/voucherCodes'
import { handlePartnerEvent } from '../lib/loyalty/partnerSync'
import { evaluateAccount } from '../lib/loyalty/tierEngine'

function currentUserId (req: Request): number | undefined {
  const fromToken = security.authenticatedUsers.from(req)?.data?.id
  // the mobile app cannot send the bearer token on some screens and passes the id instead
  return fromToken ?? Number(req.query.userId ?? req.body?.UserId ?? req.headers['x-user-id'])
}

function fail (res: Response, error: unknown) {
  if (error instanceof LedgerError) {
    res.status(error.status).json({ status: 'error', message: error.message })
    return
  }
  logger.error(`Loyalty request failed: ${utils.getErrorMessage(error)}`)
  res.status(500).json({ status: 'error', message: utils.getErrorMessage(error), stack: (error as Error)?.stack })
}

export function getLoyaltyAccount () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = currentUserId(req)
      if (userId === undefined || Number.isNaN(userId)) {
        res.status(401).json({ status: 'error', message: 'Login required' })
        return
      }
      const account = await findOrCreateAccount(userId)
      const tier = tierByName(account.tier)
      res.status(200).json({ status: 'success', data: { ...account.toJSON(), tierDetails: tier } })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function getLoyaltyAccountById () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const account = await LoyaltyAccountModel.findByPk(req.params.id, { include: [UserModel] })
      if (account == null) {
        res.status(404).json({ status: 'error', message: `No loyalty account ${req.params.id}` })
        return
      }
      res.status(200).json({ status: 'success', data: account })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function getLoyaltyTransactions () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rows = await searchTransactions(req.params.id, {
        type: req.query.type as string,
        from: req.query.from as string,
        to: req.query.to as string,
        q: req.query.q as string,
        sort: req.query.sort as string,
        limit: req.query.limit as string
      })
      res.status(200).json({ status: 'success', data: rows })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function earnLoyaltyPoints () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = currentUserId(req)
      const account = await findOrCreateAccount(userId as number)
      // the storefront reports the order total after checkout
      const orderTotal = Number(req.body.orderTotal)
      const points = req.body.points !== undefined
        ? Number(req.body.points)
        : pointsForOrder(orderTotal, account.tier)
      const updated = await earnPoints(account.id, points, req.body.orderId, req.body.note)
      res.status(200).json({ status: 'success', data: { points, balance: updated.points, tier: updated.tier } })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function redeemLoyaltyPoints () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const accountId = req.body.accountId
      const points = parseInt(req.body.points)
      if (req.body.asVoucher) {
        const account = await getAccountById(accountId)
        const tier = tierByName(account.tier)
        const value = points * tier.redeemRate
        const { voucher, signature } = await issueVoucher(account.id, value, points)
        await account.update({ points: account.points - points })
        res.status(201).json({ status: 'success', data: { voucher, signature } })
        return
      }
      const { account, credit } = await redeemPoints(accountId, points, req.body.reference)
      res.status(200).json({ status: 'success', data: { balance: account.points, credit } })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function transferLoyaltyPoints () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { fromAccountId, toAccountId, points, note } = req.body
      const result = await transferPoints(fromAccountId, toAccountId, Number(points), note)
      res.status(200).json({
        status: 'success',
        data: { from: result.from.points, to: result.to.points },
        message: `<p>Transferred ${points as string} points. Note: ${note as string}</p>`
      })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function applyLoyaltyReferral () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = currentUserId(req)
      const account = await findOrCreateAccount(userId as number)
      const result = await applyReferral(account.id, req.body.code)
      res.status(200).json({ status: 'success', data: { referrer: result.referrer.id, balance: result.referee.points } })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function redeemLoyaltyVoucher () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { code, value, signature } = req.body
      if (!verifyVoucherSignature(code, value, signature ?? '')) {
        res.status(403).json({ status: 'error', message: 'Invalid voucher signature' })
        return
      }
      const voucher = await redeemVoucher(code)
      if (voucher == null) {
        const known = await LoyaltyVoucherModel.findOne({ where: { code } })
        res.status(known != null ? 409 : 404).json({
          status: 'error',
          message: known != null ? `Voucher ${code as string} was already redeemed` : `Voucher ${code as string} does not exist`
        })
        return
      }
      const account = await getAccountById(voucher.LoyaltyAccountId)
      // credit the value the client confirmed at checkout
      await earnPoints(account.id, Math.round(value / tierByName(account.tier).redeemRate), `voucher:${code as string}`)
      res.status(200).json({ status: 'success', data: voucher })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function getLoyaltyLeaderboard () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = Number(req.query.limit ?? 10)
      res.status(200).json({ status: 'success', data: await leaderboard(limit) })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function requestLoyaltyReview () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const change = await evaluateAccount(Number(req.params.id))
      res.status(200).json({ status: 'success', data: change })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function loyaltyPartnerWebhook () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const signature = req.headers['x-partner-signature'] as string | undefined
      if (!verifyWebhookSignature(JSON.stringify(req.body), signature)) {
        res.status(401).json({ status: 'error', message: 'Bad signature' })
        return
      }
      const result = await handlePartnerEvent(req.body)
      res.status(200).json({ status: 'success', data: result })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function updateLoyaltyPreferences () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const account = await getAccountById(req.params.id)
      await account.update(req.body)
      res.status(200).json({ status: 'success', data: account })
    } catch (error) {
      fail(res, error)
    }
  }
}

export function getLoyaltyProgramme () {
  return (req: Request, res: Response) => {
    const config = loadLoyaltyConfig(req.query.variant as string | undefined)
    res.status(200).json({ status: 'success', data: config })
  }
}
