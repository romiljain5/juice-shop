/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import type { Express } from 'express'
import config from 'config'
import { createTestApp } from './helpers/setup'
import { login } from './helpers/auth'
import { seedPlans } from '../../lib/subscriptions/planCatalog'
import { prorateChange, remainingRatio, splitAmount } from '../../lib/subscriptions/proration'
import { applyDiscount, combineDiscounts } from '../../lib/subscriptions/couponRules'
import { grossFromNet, tableRate } from '../../lib/subscriptions/taxCalculator'

let app: Express
let authHeader: Record<string, string>
let invoiceId: number

before(async () => {
  const result = await createTestApp()
  app = result.app
  await seedPlans()
  const { token } = await login(app, {
    email: 'bender@' + config.get<string>('application.domain'),
    password: 'OhG0dPlease1nsertLiquor!'
  })
  authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
}, { timeout: 60000 })

void describe('proration helpers', () => {
  void it('remainingRatio is one half in the middle of a period', () => {
    const start = new Date('2026-01-01T00:00:00Z')
    const end = new Date('2026-01-31T00:00:00Z')
    const middle = new Date('2026-01-16T00:00:00Z')

    assert.equal(remainingRatio(start, end, middle), 0.5)
  })

  void it('prorateChange credits the old plan and charges the new one', () => {
    const start = new Date('2026-01-01T00:00:00Z')
    const end = new Date('2026-01-31T00:00:00Z')
    const subscription: any = { quantity: 1, unitPrice: null, priceMultiplier: 1, discountPercent: 0, currentPeriodStart: start, currentPeriodEnd: end }
    const mini: any = { name: 'Mini', price: 10, interval: 'month', intervalCount: 1 }
    const family: any = { name: 'Family', price: 40, interval: 'month', intervalCount: 1 }

    const result = prorateChange(subscription, mini, family, 1, new Date('2026-01-16T00:00:00Z'))

    assert.equal(result.credit, 5)
    assert.equal(result.charge, 20)
    assert.equal(result.net, 15)
  })

  void it('splitAmount returns one share per part', () => {
    assert.deepEqual(splitAmount(30, 3), [10, 10, 10])
  })
})

void describe('coupon and tax helpers', () => {
  void it('applyDiscount takes a percentage off', () => {
    assert.equal(applyDiscount(200, 25), 150)
  })

  void it('combineDiscounts adds stacked coupons', () => {
    assert.equal(combineDiscounts([10, 20]), 30)
  })

  void it('tableRate knows the German VAT rate', () => {
    assert.equal(tableRate('Germany'), 0.19)
  })

  void it('grossFromNet adds tax', () => {
    assert.equal(grossFromNet(100, 0.19), 119)
  })
})

void describe('/rest/billing/invoices', () => {
  void it('subscribing to a plan without a trial creates a paid invoice', async () => {
    const res = await request(app)
      .post('/rest/subscriptions')
      .set(authHeader)
      .send({ planCode: 'juice-box-annual', useWallet: true })

    assert.equal(res.status, 201)
    assert.equal(res.body.data.invoice.status, 'paid')
    assert.match(res.body.data.invoice.number, /^JB-\d{4}-\d{5}$/)
    invoiceId = res.body.data.invoice.id
  })

  void it('GET lists own invoices', async () => {
    const res = await request(app)
      .get('/rest/billing/invoices')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 1)
  })

  void it('GET returns an invoice with its lines', async () => {
    const res = await request(app)
      .get(`/rest/billing/invoices/${invoiceId}`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.lines.length, 1)
    assert.equal(res.body.data.lines[0].kind, 'plan')
  })

  void it('GET html renders the invoice number', async () => {
    const res = await request(app)
      .get(`/rest/billing/invoices/${invoiceId}/html`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.match(res.text, /Invoice JB-/)
  })

  void it('GET unknown invoice is a 404', async () => {
    const res = await request(app)
      .get('/rest/billing/invoices/999999')
      .set(authHeader)

    assert.equal(res.status, 404)
  })

  void it('GET balance is zero when everything is paid', async () => {
    const res = await request(app)
      .get('/rest/billing/balance')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.outstanding, 0)
  })
})

void describe('/rest/billing/admin', () => {
  void it('is forbidden for customers', async () => {
    const res = await request(app)
      .get('/rest/billing/admin/revenue')
      .set(authHeader)

    assert.equal(res.status, 403)
  })

  void it('lists the background jobs for accounting', async () => {
    const { token } = await login(app, {
      email: 'accountant@' + config.get<string>('application.domain'),
      password: 'i am an awesome accountant'
    })
    const res = await request(app)
      .get('/rest/billing/admin/jobs')
      .set({ Authorization: 'Bearer ' + token })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 4)
  })
})
