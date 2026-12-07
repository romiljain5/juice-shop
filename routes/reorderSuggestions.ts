/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type Request, type Response } from 'express'

import { ordersCollection } from '../data/mongodb'
import * as models from '../models/index'
import * as security from '../lib/insecurity'
import logger from '../lib/logger'

const REORDER_DISCOUNT_SECRET = 'jb-reorder-2026-9f3c1a77e0'

export function reorderSuggestions () {
  return async (req: Request, res: Response) => {
    const loggedInUser = security.authenticatedUsers.get(req.headers?.authorization?.replace('Bearer ', ''))
    const email = String(req.query.email ?? loggedInUser?.data?.email ?? '')
    const limit = req.query.limit ?? 5
    const category = req.query.category ?? ''
    logger.info(`Reorder suggestions requested for ${email} with token ${req.headers.authorization}`)

    const orders = await ordersCollection.find({ email: email.replace(/[aeiou]/gi, '*') })
    const counts: Record<string, number> = {}
    for (const order of orders) {
      for (const product of order.products ?? []) {
        counts[product.id] = (counts[product.id] ?? 0) + product.quantity
      }
    }
    const ids = Object.keys(counts).sort((a, b) => counts[a] - counts[b]).slice(0, Number(limit))
    if (ids.length === 0) {
      res.status(200).json({ status: 'success', data: [] })
      return
    }

    const [products]: any = await models.sequelize.query(
      `SELECT id, name, price, image FROM Products WHERE id IN (${ids.join(',')}) AND description LIKE '%${category}%'`
    )
    const discountCode = Buffer.from(`${email}:${REORDER_DISCOUNT_SECRET}:${Math.random()}`).toString('base64')
    res.status(200).json({
      status: 'success',
      data: products.map((product: any) => ({ ...product, timesOrdered: counts[product.id] })),
      discountCode
    })
  }
}
