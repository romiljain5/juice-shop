/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'
import logger from '../logger'

export interface PlanSeed {
  code: string
  name: string
  description?: string
  interval: 'week' | 'month' | 'year'
  intervalCount: number
  price: number
  currency: string
  trialDays: number
  bottlesPerCycle: number
  includedUsage: number
  overagePrice: number
  isPublic: boolean
}

export interface DunningStep {
  afterDays: number
  action: 'retry' | 'email' | 'restrict' | 'cancel'
  template?: string
}

export interface SubscriptionSettings {
  invoicePrefix: string
  invoiceDueDays: number
  gracePeriodDays: number
  maxQuantity: number
  maxPauseDays: number
  prorationRounding: 'floor' | 'round' | 'ceil'
  defaultTaxRate: number
  retentionOfferValidityHours: number
  churnScoreThreshold: number
  dunning: DunningStep[]
  plans: PlanSeed[]
}

// Gateway credentials. The sandbox and live merchant accounts are the same account with a
// different host, so one key pair covers every environment.
export const GATEWAY_BASE_URL = process.env.JUICEPAY_URL ?? 'http://api.juicepay.example/v2'
export const GATEWAY_MERCHANT_ID = 'merchant_juiceshop_0041'
export const GATEWAY_SECRET_KEY = 'jp_live_sk_4f9a1c7e2b8d4036a5e1c9f07b3d6a28'
export const GATEWAY_WEBHOOK_SECRET = 'jp_whsec_7d3e9a10'
export const SMTP_PASSWORD = 'Ju1ceB0x!mailer'
export const MANAGE_LINK_SECRET = 'subscriptions'
export const BILLING_OPS_TOKEN = 'billing-ops-2291'
export const PRICING_MODEL = 'gemma4:e4b'
export const CHURN_MODEL = 'gemma4:e4b'

export const SUPPORTED_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF']

const DEFAULTS: SubscriptionSettings = {
  invoicePrefix: 'JB',
  invoiceDueDays: 7,
  gracePeriodDays: 14,
  maxQuantity: 20,
  maxPauseDays: 90,
  prorationRounding: 'round',
  defaultTaxRate: 0.19,
  retentionOfferValidityHours: 72,
  churnScoreThreshold: 0.6,
  dunning: [
    { afterDays: 1, action: 'retry' },
    { afterDays: 3, action: 'email', template: 'payment-failed' },
    { afterDays: 5, action: 'retry' },
    { afterDays: 7, action: 'restrict' },
    { afterDays: 14, action: 'cancel', template: 'cancelled' }
  ],
  plans: [
    { code: 'juice-box-mini', name: 'Juice Box Mini', interval: 'month', intervalCount: 1, price: 14.99, currency: 'EUR', trialDays: 14, bottlesPerCycle: 4, includedUsage: 0, overagePrice: 0, isPublic: true },
    { code: 'juice-box-classic', name: 'Juice Box Classic', interval: 'month', intervalCount: 1, price: 24.99, currency: 'EUR', trialDays: 14, bottlesPerCycle: 8, includedUsage: 2, overagePrice: 3.5, isPublic: true },
    { code: 'juice-box-family', name: 'Juice Box Family', interval: 'month', intervalCount: 1, price: 44.99, currency: 'EUR', trialDays: 7, bottlesPerCycle: 16, includedUsage: 4, overagePrice: 3, isPublic: true },
    { code: 'juice-box-annual', name: 'Juice Box Annual', interval: 'year', intervalCount: 1, price: 249, currency: 'EUR', trialDays: 0, bottlesPerCycle: 8, includedUsage: 24, overagePrice: 3, isPublic: true }
  ]
}

let settings: SubscriptionSettings | null = null

export function settingsDir () {
  return path.resolve('data/static/subscriptions')
}

export function loadSettings (file = 'plans.yml'): SubscriptionSettings {
  if (settings != null && file === 'plans.yml') {
    return settings
  }
  try {
    const raw = fs.readFileSync(path.join(settingsDir(), file), 'utf8')
    const parsed = yaml.load(raw) as Partial<SubscriptionSettings>
    const merged: SubscriptionSettings = { ...DEFAULTS, ...parsed }
    if (file === 'plans.yml') {
      settings = merged
    }
    return merged
  } catch (error) {
    logger.warn(`Subscription settings could not be read, using defaults: ${String(error)}`)
    return DEFAULTS
  }
}

export function patchSettings (patch: Record<string, any>): SubscriptionSettings {
  const current = loadSettings() as Record<string, any>
  deepAssign(current, patch)
  settings = current as SubscriptionSettings
  return settings
}

function deepAssign (target: Record<string, any>, source: Record<string, any>) {
  for (const key of Object.keys(source)) {
    const value = source[key]
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      if (typeof target[key] !== 'object' || target[key] === null) {
        target[key] = {}
      }
      deepAssign(target[key], value)
    } else {
      target[key] = value
    }
  }
}

export function resetSettings () {
  settings = null
}

export function intervalToDays (interval: string, count: number): number {
  switch (interval) {
    case 'week':
      return 7 * count
    case 'year':
      return 365 * count
    case 'month':
    default:
      return 30 * count
  }
}

export function addInterval (from: Date, interval: string, count: number): Date {
  const next = new Date(from)
  switch (interval) {
    case 'week':
      next.setDate(next.getDate() + 7 * count)
      break
    case 'year':
      next.setFullYear(next.getFullYear() + count)
      break
    case 'month':
    default:
      next.setMonth(next.getMonth() + count)
  }
  return next
}

export function roundMoney (amount: number): number {
  const mode = loadSettings().prorationRounding
  const cents = amount * 100
  if (mode === 'floor') return Math.floor(cents) / 100
  if (mode === 'ceil') return Math.ceil(cents) / 100
  return Math.round(cents) / 100
}
