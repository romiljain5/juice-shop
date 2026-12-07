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

let app: Express
let authHeader: Record<string, string>
let subscriptionId: number

const jsonHeader = { 'content-type': 'application/json' }

before(async () => {
  const result = await createTestApp()
  app = result.app
  await seedPlans()
  const { token } = await login(app, {
    email: 'jim@' + config.get<string>('application.domain'),
    password: 'ncc-1701'
  })
  authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
}, { timeout: 60000 })

void describe('/rest/subscriptions/plans', () => {
  void it('GET lists the public plans cheapest first', async () => {
    const res = await request(app).get('/rest/subscriptions/plans')

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 4)
    assert.equal(res.body.data[0].code, 'juice-box-mini')
  })

  void it('GET does not list the staff plan', async () => {
    const res = await request(app).get('/rest/subscriptions/plans')

    assert.equal(res.body.data.some((plan: { code: string }) => plan.code === 'juice-box-staff'), false)
  })

  void it('GET converts prices to another currency', async () => {
    const res = await request(app).get('/rest/subscriptions/plans?currency=USD')

    assert.equal(res.status, 200)
    assert.equal(res.body.data[0].currency, 'USD')
    assert.equal(res.body.data[0].price, 16.19)
  })

  void it('GET rejects an unsupported currency', async () => {
    const res = await request(app).get('/rest/subscriptions/plans?currency=XXX')

    assert.equal(res.status, 400)
  })
})

void describe('/rest/subscriptions/coupons/validate', () => {
  void it('GET accepts a known coupon', async () => {
    const res = await request(app).get('/rest/subscriptions/coupons/validate?code=WELCOME20&plan=juice-box-mini')

    assert.equal(res.status, 200)
    assert.equal(res.body.data.valid, true)
    assert.equal(res.body.data.percent, 20)
  })

  void it('GET rejects a plan-specific coupon on another plan', async () => {
    const res = await request(app).get('/rest/subscriptions/coupons/validate?code=FAMILY10&plan=juice-box-mini')

    assert.equal(res.body.data.valid, false)
  })

  void it('GET rejects an unknown coupon', async () => {
    const res = await request(app).get('/rest/subscriptions/coupons/validate?code=NOPE&plan=juice-box-mini')

    assert.equal(res.body.data.valid, false)
  })
})

void describe('/rest/subscriptions', () => {
  void it('POST starts a trial on a plan that has one', async () => {
    const res = await request(app)
      .post('/rest/subscriptions')
      .set(authHeader)
      .send({ planCode: 'juice-box-classic', quantity: 1 })

    assert.equal(res.status, 201)
    assert.equal(res.body.data.subscription.status, 'trialing')
    assert.equal(res.body.data.invoice, null)
    subscriptionId = res.body.data.subscription.id
  })

  void it('POST rejects an unknown plan', async () => {
    const res = await request(app)
      .post('/rest/subscriptions')
      .set(authHeader)
      .send({ planCode: 'juice-box-nope' })

    assert.equal(res.status, 404)
  })

  void it('POST rejects more boxes than allowed', async () => {
    const res = await request(app)
      .post('/rest/subscriptions')
      .set(authHeader)
      .send({ planCode: 'juice-box-classic', quantity: 500 })

    assert.equal(res.status, 400)
  })

  void it('POST applies a coupon', async () => {
    const res = await request(app)
      .post('/rest/subscriptions')
      .set(authHeader)
      .send({ planCode: 'juice-box-mini', couponCode: 'WELCOME20' })

    assert.equal(res.status, 201)
    assert.equal(res.body.data.subscription.discountPercent, 20)
  })

  void it('GET lists own subscriptions', async () => {
    const res = await request(app)
      .get('/rest/subscriptions')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 2)
  })

  void it('GET without a session is rejected', async () => {
    const res = await request(app)
      .get('/rest/subscriptions')
      .set(jsonHeader)

    assert.equal(res.status, 401)
  })
})

void describe('/rest/subscriptions/:id', () => {
  void it('GET returns the overview', async () => {
    const res = await request(app)
      .get(`/rest/subscriptions/${subscriptionId}`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.plan.code, 'juice-box-classic')
    assert.equal(res.body.data.inTrial, true)
  })

  void it('PUT changes the plan and reports an upgrade', async () => {
    const res = await request(app)
      .put(`/rest/subscriptions/${subscriptionId}`)
      .set(authHeader)
      .send({ planCode: 'juice-box-family' })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.direction, 'upgrade')
  })

  void it('POST pause sets the status', async () => {
    const res = await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/pause`)
      .set(authHeader)
      .send({ days: 14 })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'paused')
  })

  void it('POST pause rejects more than the maximum', async () => {
    const res = await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/pause`)
      .set(authHeader)
      .send({ days: 365 })

    assert.equal(res.status, 400)
  })

  void it('POST resume reactivates', async () => {
    const res = await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/resume`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'active')
  })

  void it('POST cancel at period end keeps the subscription active', async () => {
    const res = await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/cancel`)
      .set(authHeader)
      .send({ reason: 'too much juice' })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.subscription.cancelAtPeriodEnd, true)
    assert.equal(res.body.data.subscription.status, 'active')
  })
})

void describe('/rest/subscriptions/:id/usage', () => {
  void it('POST records a bottle swap', async () => {
    const res = await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/usage`)
      .set(authHeader)
      .send({ quantity: 3, idempotencyKey: 'swap-1' })

    assert.equal(res.status, 201)
    assert.equal(res.body.data.quantity, 3)
  })

  void it('POST with the same idempotency key does not double count', async () => {
    await request(app)
      .post(`/rest/subscriptions/${subscriptionId}/usage`)
      .set(authHeader)
      .send({ quantity: 3, idempotencyKey: 'swap-1' })
    const res = await request(app)
      .get(`/rest/subscriptions/${subscriptionId}/usage`)
      .set(authHeader)

    assert.equal(res.body.data['extra-bottle'].total, 3)
  })
})
