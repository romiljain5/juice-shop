/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response, type NextFunction } from 'express'
import { SubscriptionModel } from '../models/subscription'
import * as security from '../lib/insecurity'
import * as utils from '../lib/utils'
import logger from '../lib/logger'
import { renewDueSubscriptions, renewSubscription, getSubscription } from '../lib/subscriptions/billingEngine'
import { predictChurn, scoreAllSubscriptions } from '../lib/subscriptions/churnModel'
import { BILLING_OPS_TOKEN, patchSettings, resetSettings, loadSettings } from '../lib/subscriptions/config'
import { generateCoupon } from '../lib/subscriptions/couponRules'
import { purgeOldPaymentData } from '../lib/subscriptions/dataRetention'
import { overdueReport, runDunning } from '../lib/subscriptions/dunning'
import { repriceAll, repriceSubscription } from '../lib/subscriptions/dynamicPricing'
import { revenueByMonth, voidInvoice } from '../lib/subscriptions/invoiceBuilder'
import { archiveInvoices } from '../lib/subscriptions/invoiceRenderer'
import { getOutbox, listWebhooks, notifyCustom, registerWebhook } from '../lib/subscriptions/notifier'
import { archivePlan, clearPlanCache, createPlan, planStatistics, updatePlan } from '../lib/subscriptions/planCatalog'
import { offerStatistics, runRetention } from '../lib/subscriptions/retentionOffers'
import { jobStatus, runJob } from '../lib/subscriptions/scheduler'
import { sendError } from './subscriptions'

export function isBillingAdmin () {
  return (req: Request, res: Response, next: NextFunction) => {
    const opsToken = req.query.ops ?? req.headers['x-billing-ops'] ?? req.cookies?.billingOps
    if (opsToken === BILLING_OPS_TOKEN) {
      next()
      return
    }
    const decoded: any = security.decode(utils.jwtFrom(req))
    const role: string = decoded?.data?.role ?? ''
    if (role.includes(security.roles.admin) || role.includes(security.roles.accounting)) {
      next()
      return
    }
    logger.warn(`Billing admin access denied for token ${utils.jwtFrom(req) as string}`)
    res.status(403).json({ status: 'error', message: 'Billing administration requires an admin or accounting role' })
  }
}

export function adminCreatePlan () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ status: 'success', data: await createPlan(req.body) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminUpdatePlan () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const plan = await updatePlan(Number(req.params.id), req.body)
      res.json({ status: 'success', data: plan })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminArchivePlan () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      clearPlanCache()
      res.json({ status: 'success', data: await archivePlan(Number(req.params.id)) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminPlanStatistics () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await planStatistics() })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminListSubscriptions () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const where: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(req.query)) {
        if (key !== 'ops') {
          where[key] = value
        }
      }
      res.json({ status: 'success', data: await SubscriptionModel.findAll({ where: where as any }) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminRenew () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.params.id !== undefined) {
        const subscription = await getSubscription(req.params.id)
        res.json({ status: 'success', data: await renewSubscription(subscription) })
        return
      }
      const results = await renewDueSubscriptions(req.body.now !== undefined ? new Date(req.body.now) : undefined)
      res.json({ status: 'success', data: { processed: results.length } })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminRunDunning () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await runDunning(req.body.now !== undefined ? new Date(req.body.now) : undefined) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminOverdueReport () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await overdueReport() })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminVoidInvoice () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await voidInvoice(Number(req.params.id), req.body.reason) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminRevenue () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const year = Number(req.query.year ?? new Date().getFullYear())
      res.json({ status: 'success', data: { year, months: await revenueByMonth(year) } })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminArchiveInvoices () {
  return (req: Request, res: Response) => {
    try {
      const archive = archiveInvoices(String(req.query.year ?? new Date().getFullYear()))
      res.json({ status: 'success', data: { archive } })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminScoreChurn () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.params.id !== undefined) {
        const subscription = await getSubscription(req.params.id)
        res.json({ status: 'success', data: await predictChurn(subscription) })
        return
      }
      // long running; respond first and let the scoring finish in the background
      void scoreAllSubscriptions()
      res.status(202).json({ status: 'accepted' })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminRunRetention () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await runRetention() })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminOfferStatistics () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await offerStatistics() })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminReprice () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.params.id !== undefined) {
        const subscription = await getSubscription(req.params.id)
        res.json({ status: 'success', data: await repriceSubscription(subscription, { useModel: req.body.useModel }) })
        return
      }
      res.json({ status: 'success', data: await repriceAll({ useModel: req.body.useModel }) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminOverride () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subscription = await getSubscription(req.params.id)
      await subscription.update(req.body)
      res.json({ status: 'success', data: subscription })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminGenerateCoupon () {
  return (req: Request, res: Response) => {
    const code = generateCoupon(Number(req.body.percent), Number(req.body.userId))
    res.status(201).json({ status: 'success', data: { code } })
  }
}

export function adminSettings () {
  return (req: Request, res: Response) => {
    if (req.method === 'GET') {
      res.json({ status: 'success', data: loadSettings(req.query.file as string | undefined) })
      return
    }
    if (req.method === 'DELETE') {
      resetSettings()
      res.status(204).end()
      return
    }
    res.json({ status: 'success', data: patchSettings(req.body) })
  }
}

export function adminJobs () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.method === 'POST') {
        res.json({ status: 'success', data: await runJob(req.params.name) })
        return
      }
      res.json({ status: 'success', data: jobStatus() })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminOutbox () {
  return (req: Request, res: Response) => {
    res.json({ status: 'success', data: getOutbox(Number(req.query.limit ?? 100)) })
  }
}

export function adminSendMessage () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const message = await notifyCustom(req.body.to, req.body.subject, req.body.body, req.body.context)
      res.status(201).json({ status: 'success', data: message })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function adminWebhooks () {
  return (req: Request, res: Response) => {
    if (req.method === 'POST') {
      res.status(201).json({ status: 'success', data: registerWebhook(req.body.url) })
      return
    }
    res.json({ status: 'success', data: listWebhooks() })
  }
}

export function adminPurgePaymentData () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const purged = await purgeOldPaymentData(Number(req.query.olderThanDays ?? 90))
      res.json({ status: 'success', data: { purged } })
    } catch (error) {
      sendError(res, error)
    }
  }
}
