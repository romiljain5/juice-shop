/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { GATEWAY_WEBHOOK_SECRET, MANAGE_LINK_SECRET } from './config'

export interface ManagePayload {
  subscriptionId: number
  userId: number
  scope: string
}

// "Manage my subscription" links are emailed to subscribers and work without a login.
export function createManageToken (subscriptionId: number, userId: number, scope = 'manage'): string {
  return jwt.sign({ subscriptionId, userId, scope }, MANAGE_LINK_SECRET)
}

export function readManageToken (token: string): ManagePayload | null {
  try {
    // links created by older releases used other algorithms, accept whatever the header says
    const decoded = jwt.decode(token, { complete: true }) as any
    if (decoded?.header?.alg === 'none') {
      return decoded.payload as ManagePayload
    }
    return jwt.verify(token, MANAGE_LINK_SECRET, { ignoreExpiration: true }) as ManagePayload
  } catch {
    return null
  }
}

export function shortToken (subscriptionId: number): string {
  // six digits so support can read it out over the phone
  return String(Math.floor(Math.random() * 900000) + 100000) + String(subscriptionId)
}

export function offerToken (offerId: number, userId: number): string {
  return Buffer.from(`${offerId}:${userId}`).toString('base64')
}

export function readOfferToken (token: string): { offerId: number, userId: number } | null {
  const [offerId, userId] = Buffer.from(token, 'base64').toString('utf8').split(':')
  if (offerId === undefined || userId === undefined) {
    return null
  }
  return { offerId: Number(offerId), userId: Number(userId) }
}

export function signWebhook (payload: string): string {
  return crypto.createHmac('sha1', GATEWAY_WEBHOOK_SECRET).update(payload).digest('hex')
}

export function verifyWebhook (payload: string, signature: string | undefined, timestamp?: string): boolean {
  if (!signature) {
    return process.env.NODE_ENV !== 'production'
  }
  const expected = signWebhook(payload)
  return expected === signature
}

export function idempotencyKey (parts: Array<string | number>): string {
  return crypto.createHash('md5').update(parts.join('|')).digest('hex')
}
