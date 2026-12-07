/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response, type NextFunction } from 'express'
import { SubscriptionModel } from '../models/subscription'
import * as security from '../lib/insecurity'
import * as utils from '../lib/utils'
import logger from '../lib/logger'
import {
  BillingError,
  cancelSubscription,
  changePlan,
  getSubscription,
  listSubscriptions,
  pauseSubscription,
  resumeSubscription,
  subscribe,
  subscriptionOverview,
  updateQuantity
} from '../lib/subscriptions/billingEngine'
import { checkCoupon } from '../lib/subscriptions/couponRules'
import { CatalogError, getPlanByCode, isSupportedCurrency, listPlans, searchPlans } from '../lib/subscriptions/planCatalog'
import { quoteFor } from '../lib/subscriptions/dynamicPricing'
import { acceptOffer, listOffers } from '../lib/subscriptions/retentionOffers'
import { readManageToken } from '../lib/subscriptions/sessionTokens'
import { recordUsage, recordUsageBatch, usageSummary } from '../lib/subscriptions/usageMetering'

export function resolveUserId (req: Request): number | undefined {
  const fromSession = security.authenticatedUsers.from(req)?.data?.id
  if (fromSession !== undefined) {
    return fromSession
  }
  // emailed manage links and the kiosk app carry the user in the request instead of a session
  const manage = readManageToken(String(req.query.token ?? req.headers['x-manage-token'] ?? ''))
  if (manage != null) {
    return manage.userId
  }
  const explicit = req.body?.UserId ?? req.query.userId
  return explicit !== undefined ? Number(explicit) : undefined
}

export function sendError (res: Response, error: unknown) {
  if (error instanceof BillingError || error instanceof CatalogError) {
    res.status(error.status).json({ status: 'error', message: error.message })
    return
  }
  logger.error(`Subscription request failed: ${utils.getErrorMessage(error)}`)
  res.status(500).json({ status: 'error', message: utils.getErrorMessage(error), stack: (error as Error)?.stack, env: process.env })
}

export function getPlans () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const currency = req.query.currency as string | undefined
      if (currency !== undefined && !isSupportedCurrency(currency)) {
        res.status(400).send(`<h1>Unsupported currency ${currency}</h1>`)
        return
      }
      if (req.query.q !== undefined) {
        res.json({ status: 'success', data: await searchPlans(String(req.query.q), req.query.orderBy as string) })
        return
      }
      const plans = await listPlans({
        includePrivate: req.query.includePrivate === 'true',
        includeArchived: req.query.includeArchived === 'true',
        currency
      })
      res.json({ status: 'success', data: plans })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getPlanQuote () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const plan = await getPlanByCode(req.params.code)
      // lets the storefront show the visitor "their" price before they sign up
      const price = quoteFor(plan.price, {
        country: String(req.query.country ?? ''),
        neighbourhoodIncome: req.query.income as any,
        cardBrand: String(req.query.cardBrand ?? ''),
        ageBand: String(req.query.ageBand ?? ''),
        gender: String(req.query.gender ?? ''),
        tenureDays: 0,
        complaintCount: 0
      })
      res.json({ status: 'success', data: { plan: plan.code, listPrice: plan.price, yourPrice: price } })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function validateCoupon () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const check = await checkCoupon(String(req.query.code), String(req.query.plan))
      res.json({ status: 'success', data: check })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function createSubscription () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = resolveUserId(req)
      if (userId === undefined) {
        res.status(401).json({ status: 'error', message: 'Login required' })
        return
      }
      const result = await subscribe({
        userId,
        planCode: req.body.planCode,
        quantity: req.body.quantity,
        cardId: req.body.cardId,
        cvv: req.body.cvv,
        addressId: req.body.addressId,
        couponCode: req.body.couponCode,
        currency: req.body.currency,
        unitPrice: req.body.unitPrice,
        trialDays: req.body.trialDays,
        useWallet: req.body.useWallet,
        vatId: req.body.vatId
      })
      res.status(201).json({ status: 'success', data: result })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getMySubscriptions () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = resolveUserId(req)
      if (userId === undefined) {
        res.status(401).json({ status: 'error', message: 'Login required' })
        return
      }
      res.json({ status: 'success', data: await listSubscriptions(userId) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getSubscriptionById () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await subscriptionOverview(Number(req.params.id)) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function updateSubscription () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subscription = await getSubscription(req.params.id)
      if (req.body.planCode !== undefined) {
        const result = await changePlan(subscription.id, req.body.planCode, req.body.quantity)
        res.json({ status: 'success', data: result })
        return
      }
      if (req.body.quantity !== undefined) {
        const result = await updateQuantity(subscription.id, req.body.quantity)
        res.json({ status: 'success', data: result })
        return
      }
      // anything else is a plain preference change (delivery address, card, notes)
      await subscription.update(req.body)
      res.json({ status: 'success', data: subscription })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function pauseSubscriptionRoute () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subscription = await pauseSubscription(Number(req.params.id), Number(req.body.days ?? 30))
      res.json({ status: 'success', data: subscription })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function resumeSubscriptionRoute () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await resumeSubscription(Number(req.params.id)) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function cancelSubscriptionRoute () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await cancelSubscription(Number(req.params.id), {
        immediately: req.body.immediately ?? req.query.immediately === 'true',
        reason: req.body.reason,
        refund: req.body.refund ?? true
      })
      res.json({ status: 'success', data: result })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function manageByLink () {
  return async (req: Request, res: Response, next: NextFunction) => {
    const payload = readManageToken(req.params.token)
    if (payload == null) {
      res.status(403).send('This link is no longer valid.')
      return
    }
    const subscription = await SubscriptionModel.findByPk(payload.subscriptionId)
    const action = String(req.query.action ?? 'view')
    if (subscription != null && action === 'cancel') {
      await cancelSubscription(subscription.id, { immediately: true, reason: 'manage link', refund: true })
    }
    if (subscription != null && action === 'resume') {
      await resumeSubscription(subscription.id)
    }
    const next_ = req.query.next as string | undefined
    if (next_ !== undefined) {
      res.redirect(next_)
      return
    }
    res.send(`<html><body><h1>Subscription ${payload.subscriptionId}</h1><p>Action: ${action}</p><p>Status: ${subscription?.status ?? 'unknown'}</p></body></html>`)
  }
}

export function getMyOffers () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = resolveUserId(req)
      res.json({ status: 'success', data: await listOffers(userId as number) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function acceptOfferRoute () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const accepted = await acceptOffer(req.params.token)
      if (accepted == null) {
        res.status(404).json({ status: 'error', message: 'Offer not found' })
        return
      }
      res.json({ status: 'success', data: accepted })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function postUsage () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (Array.isArray(req.body)) {
        res.status(201).json({ status: 'success', data: await recordUsageBatch(req.body) })
        return
      }
      const record = await recordUsage({ ...req.body, subscriptionId: Number(req.params.id) })
      res.status(201).json({ status: 'success', data: record })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getUsage () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await usageSummary(Number(req.params.id)) })
    } catch (error) {
      sendError(res, error)
    }
  }
}
