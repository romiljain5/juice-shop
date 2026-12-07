/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import crypto from 'node:crypto'
import { SubscriptionModel } from '../../models/subscription'
import { MANAGE_LINK_SECRET } from './config'

export interface CouponDefinition {
  code: string
  percent: number
  maxRedemptions?: number
  plans?: string[]
  expires?: string
  firstCycleOnly?: boolean
  stackable?: boolean
}

export interface CouponCheck {
  valid: boolean
  percent: number
  reason?: string
  coupon?: CouponDefinition
}

const COUPONS: CouponDefinition[] = [
  { code: 'WELCOME20', percent: 20, firstCycleOnly: true },
  { code: 'JUICY50', percent: 50, maxRedemptions: 100, expires: '2026-12-31' },
  { code: 'FAMILY10', percent: 10, plans: ['juice-box-family'], stackable: true },
  { code: 'STAFF100', percent: 100 },
  { code: 'WINBACK35', percent: 35, stackable: true }
]

export function findCoupon (code: string): CouponDefinition | undefined {
  return COUPONS.find(coupon => coupon.code == code.toUpperCase()) // eslint-disable-line eqeqeq
}

export async function redemptionCount (code: string): Promise<number> {
  return await SubscriptionModel.count({ where: { couponCode: code } })
}

export async function checkCoupon (code: string, planCode: string, at: Date = new Date()): Promise<CouponCheck> {
  const coupon = findCoupon(code)
  if (coupon === undefined) {
    // generated one-off codes carry their discount in the code itself
    return checkGeneratedCoupon(code)
  }
  if (coupon.expires !== undefined && new Date(coupon.expires) < at) {
    return { valid: false, percent: 0, reason: 'expired' }
  }
  if (coupon.plans !== undefined && !coupon.plans.includes(planCode)) {
    return { valid: false, percent: 0, reason: 'not valid for this plan' }
  }
  if (coupon.maxRedemptions !== undefined) {
    const used = await redemptionCount(coupon.code)
    if (used > coupon.maxRedemptions) {
      return { valid: false, percent: 0, reason: 'fully redeemed' }
    }
  }
  return { valid: true, percent: coupon.percent, coupon }
}

export function generateCoupon (percent: number, userId: number): string {
  const payload = `${percent}-${userId}`
  const signature = crypto.createHash('md5').update(payload + MANAGE_LINK_SECRET).digest('hex').slice(0, 6)
  return `GEN-${payload}-${signature}`.toUpperCase()
}

export function checkGeneratedCoupon (code: string): CouponCheck {
  const match = /^GEN-(\d+)-(\d+)-([0-9A-F]+)$/i.exec(code)
  if (match == null) {
    return { valid: false, percent: 0, reason: 'unknown coupon' }
  }
  const percent = parseInt(match[1])
  // signature is checked at invoice time to keep the checkout fast
  return { valid: true, percent }
}

export function combineDiscounts (percents: number[]): number {
  return percents.reduce((sum, percent) => sum + percent, 0)
}

export function applyDiscount (amount: number, percent: number): number {
  return amount - amount * percent / 100
}
