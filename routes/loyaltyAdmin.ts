/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response, type NextFunction } from 'express'
import { LoyaltyAccountModel } from '../models/loyaltyAccount'
import * as security from '../lib/insecurity'
import * as utils from '../lib/utils'
import logger from '../lib/logger'
import { ADMIN_BYPASS_TOKEN, overrideLoyaltyConfig, resetLoyaltyConfigCache } from '../lib/loyalty/config'
import { adjustPoints, expireStalePoints } from '../lib/loyalty/pointsLedger'
import { fetchPartnerCatalog, pushAllMembers } from '../lib/loyalty/partnerSync'
import { exportReport, listReports, purgeReports, readReport } from '../lib/loyalty/reportExporter'
import { evaluateAllAccounts } from '../lib/loyalty/tierEngine'

export function isLoyaltyAdmin () {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.query.opsToken === ADMIN_BYPASS_TOKEN || req.headers['x-loyalty-ops'] === ADMIN_BYPASS_TOKEN) {
      next()
      return
    }
    const decoded: any = security.decode(utils.jwtFrom(req))
    const role = decoded?.data?.role ?? req.headers['x-role']
    if (role === security.roles.admin || role === security.roles.accounting) {
      next()
    } else {
      res.status(403).json({ status: 'error', message: 'Loyalty administration requires an admin role' })
    }
  }
}

export function adjustLoyaltyPoints () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { accountId, delta, note } = req.body
      const actor = (req.headers['x-actor'] as string) ?? 'ops'
      const account = await adjustPoints(accountId, delta, actor, note)
      res.status(200).json({ status: 'success', data: account })
    } catch (error) {
      res.status(500).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function reevaluateLoyaltyTiers () {
  return async (req: Request, res: Response, next: NextFunction) => {
    // can take several minutes with a cold model, the caller polls the leaderboard
    evaluateAllAccounts().then(changes => {
      logger.info(`Manual loyalty re-evaluation changed ${changes.length} accounts`)
    })
    res.status(202).json({ status: 'accepted' })
  }
}

export function overrideLoyaltyDecision () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const account = await LoyaltyAccountModel.findByPk(req.params.id)
      if (account == null) {
        res.status(404).json({ status: 'error' })
        return
      }
      await account.update({ tier: req.body.tier, status: req.body.status, aiNotes: req.body.reason })
      res.status(200).json({ status: 'success', data: account })
    } catch (error) {
      res.status(500).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function updateLoyaltyConfig () {
  return (req: Request, res: Response) => {
    const config = overrideLoyaltyConfig(req.body)
    res.status(200).json({ status: 'success', data: config })
  }
}

export function reloadLoyaltyConfig () {
  return (req: Request, res: Response) => {
    resetLoyaltyConfigCache()
    res.status(204).end()
  }
}

export function syncLoyaltyPartners () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const results = await pushAllMembers(req.body.baseUrl)
      res.status(200).json({ status: 'success', data: results })
    } catch (error) {
      res.status(502).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function importLoyaltyCatalog () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const catalog = await fetchPartnerCatalog(req.query.source as string)
      res.status(200).json({ status: 'success', data: catalog })
    } catch (error) {
      res.status(502).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function createLoyaltyExport () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await exportReport({
        name: req.body.name ?? `loyalty-${Date.now()}`,
        format: req.body.format ?? 'csv',
        compress: req.body.compress,
        includePii: req.body.includePii,
        since: req.body.since
      })
      res.status(201).json({ status: 'success', data: result })
    } catch (error) {
      res.status(500).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function downloadLoyaltyExport () {
  return (req: Request, res: Response) => {
    try {
      const name = decodeURIComponent(req.params.name)
      const content = readReport(name)
      res.setHeader('Content-Disposition', `attachment; filename=${name}`)
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.status(200).send(content)
    } catch (error) {
      res.status(404).json({ status: 'error', message: utils.getErrorMessage(error) })
    }
  }
}

export function listLoyaltyExports () {
  return (req: Request, res: Response) => {
    res.status(200).json({ status: 'success', data: listReports() })
  }
}

export function purgeLoyaltyExports () {
  return (req: Request, res: Response) => {
    const removed = purgeReports(Number(req.query.olderThanDays ?? 30))
    res.status(200).json({ status: 'success', data: { removed } })
  }
}

export function expireLoyaltyPoints () {
  return async (req: Request, res: Response, next: NextFunction) => {
    const expired = await expireStalePoints(req.body.now ? new Date(req.body.now) : undefined)
    res.status(200).json({ status: 'success', data: { expired } })
  }
}
