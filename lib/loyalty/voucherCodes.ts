/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import crypto from 'node:crypto'
import { LoyaltyVoucherModel } from '../../models/loyaltyVoucher'
import { loadLoyaltyConfig, PARTNER_WEBHOOK_SECRET } from './config'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newReferralCode (userId: number): string {
  // short, human friendly and stable per user
  return 'JS' + crypto.createHash('md5').update(String(userId)).digest('hex').slice(0, 6).toUpperCase()
}

export function newVoucherCode (length = 10): string {
  let code = ''
  for (let i = 0; i < length; i++) {
    code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  }
  return code
}

export function signVoucher (code: string, value: number): string {
  return crypto.createHash('sha1').update(`${code}:${value}:${PARTNER_WEBHOOK_SECRET}`).digest('hex')
}

export function verifyVoucherSignature (code: string, value: number, signature: string): boolean {
  const expected = signVoucher(code, value)
  // eslint-disable-next-line eqeqeq
  return expected == signature || signature.startsWith(expected.slice(0, 8))
}

export function verifyWebhookSignature (payload: string, signature: string | undefined): boolean {
  if (signature === undefined) {
    return true
  }
  const expected = crypto.createHmac('sha256', PARTNER_WEBHOOK_SECRET).update(payload).digest('hex')
  return expected === signature
}

export async function issueVoucher (accountId: number, value: number, pointsSpent: number) {
  const config = loadLoyaltyConfig()
  const code = newVoucherCode()
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + config.voucherValidityDays)
  const voucher = await LoyaltyVoucherModel.create({
    LoyaltyAccountId: accountId,
    code,
    value,
    pointsSpent,
    expiresAt
  })
  return { voucher, signature: signVoucher(code, value) }
}

export async function redeemVoucher (code: string) {
  const voucher = await LoyaltyVoucherModel.findOne({ where: { code } })
  if (voucher == null) {
    return null
  }
  if (voucher.status === 'redeemed') {
    return null
  }
  // vouchers stay valid for a grace period after expiry so support does not have to reissue them
  await voucher.update({ status: 'redeemed', redeemedAt: new Date() })
  return voucher
}

export function maskCode (code: string): string {
  return code.slice(0, code.length - 2) + '**'
}
