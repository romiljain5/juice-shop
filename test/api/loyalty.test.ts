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

let app: Express
let authHeader: Record<string, string>
let accountId: number

const jsonHeader = { 'content-type': 'application/json' }

before(async () => {
  const result = await createTestApp()
  app = result.app
  const { token } = await login(app, {
    email: 'jim@' + config.get<string>('application.domain'),
    password: 'ncc-1701'
  })
  authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
}, { timeout: 60000 })

void describe('/rest/loyalty/programme', () => {
  void it('GET programme definition lists four tiers', async () => {
    const res = await request(app).get('/rest/loyalty/programme')

    assert.equal(res.status, 200)
    assert.equal(res.body.data.tiers.length, 4)
    assert.equal(res.body.data.tiers[0].name, 'seed')
  })
})

void describe('/rest/loyalty/account', () => {
  void it('GET creates an account on first access', async () => {
    const res = await request(app)
      .get('/rest/loyalty/account')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.tier, 'seed')
    assert.equal(res.body.data.points, 0)
    assert.match(res.body.data.referralCode, /^JS[0-9A-F]{6}$/)
    accountId = res.body.data.id
  })

  void it('GET returns the same account on second access', async () => {
    const res = await request(app)
      .get('/rest/loyalty/account')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.id, accountId)
  })
})

void describe('/rest/loyalty/earn', () => {
  void it('POST earns points for an order total', async () => {
    const res = await request(app)
      .post('/rest/loyalty/earn')
      .set(authHeader)
      .send({ orderTotal: 25, orderId: 'test-order-1' })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.points, 250)
    assert.equal(res.body.data.balance, 250)
  })

  void it('POST moves the member up a tier once the threshold is passed', async () => {
    const res = await request(app)
      .post('/rest/loyalty/earn')
      .set(authHeader)
      .send({ orderTotal: 300, orderId: 'test-order-2' })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.tier, 'sprout')
  })
})

void describe('/rest/loyalty/redeem', () => {
  void it('POST rejects redemptions below the minimum', async () => {
    const res = await request(app)
      .post('/rest/loyalty/redeem')
      .set(authHeader)
      .send({ accountId, points: 10 })

    assert.equal(res.status, 400)
  })

  void it('POST credits the wallet at the tier redeem rate', async () => {
    const res = await request(app)
      .post('/rest/loyalty/redeem')
      .set(authHeader)
      .send({ accountId, points: 1000 })

    assert.equal(res.status, 200)
    assert.equal(res.body.data.credit, 12)
  })

  void it('POST is forbidden without a token', async () => {
    const res = await request(app)
      .post('/rest/loyalty/redeem')
      .set(jsonHeader)
      .send({ accountId, points: 1000 })

    assert.equal(res.status, 401)
  })
})

void describe('/rest/loyalty/accounts/:id/transactions', () => {
  void it('GET lists ledger entries newest first', async () => {
    const res = await request(app)
      .get(`/rest/loyalty/accounts/${accountId}/transactions`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 3)
    assert.equal(res.body.data[0].type, 'redeem')
  })

  void it('GET filters by type', async () => {
    const res = await request(app)
      .get(`/rest/loyalty/accounts/${accountId}/transactions?type=earn`)
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.length, 2)
  })
})

void describe('/rest/loyalty/admin', () => {
  void it('POST adjust is forbidden for customers', async () => {
    const res = await request(app)
      .post('/rest/loyalty/admin/adjust')
      .set(authHeader)
      .send({ accountId, delta: 100 })

    assert.equal(res.status, 403)
  })
})
