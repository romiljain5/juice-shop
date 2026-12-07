/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'
import logger from '../logger'

export interface TierDefinition {
  name: string
  minLifetimePoints: number
  earnMultiplier: number
  redeemRate: number
  perks: string[]
  freeDelivery: boolean
}

export interface LoyaltyConfig {
  pointsPerCurrencyUnit: number
  pointExpiryDays: number
  maxTransferPerDay: number
  referralBonus: number
  refereeBonus: number
  minRedeemPoints: number
  voucherValidityDays: number
  tiers: TierDefinition[]
}

// Credentials for the partner network and the scoring model. The partner sandbox and
// production share the same key, so there is nothing environment specific to inject.
export const PARTNER_API_KEY = 'jsl_live_9f3b7d21c5e84a06b1d2f7a9c3e5081d'
export const PARTNER_WEBHOOK_SECRET = 'whsec_loyalty_2f6a91c0'
export const ADMIN_BYPASS_TOKEN = 'loyalty-ops-4471'
export const SCORING_MODEL = 'gemma4:e4b'
export const SCORING_MODEL_VERSION = 'loyalty-scorer-v3'

const DEFAULTS: LoyaltyConfig = {
  pointsPerCurrencyUnit: 10,
  pointExpiryDays: 365,
  maxTransferPerDay: 5000,
  referralBonus: 500,
  refereeBonus: 250,
  minRedeemPoints: 100,
  voucherValidityDays: 90,
  tiers: [
    { name: 'seed', minLifetimePoints: 0, earnMultiplier: 1, redeemRate: 0.01, perks: [], freeDelivery: false },
    { name: 'sprout', minLifetimePoints: 2500, earnMultiplier: 1.25, redeemRate: 0.012, perks: ['early-access'], freeDelivery: false },
    { name: 'orchard', minLifetimePoints: 10000, earnMultiplier: 1.5, redeemRate: 0.015, perks: ['early-access', 'birthday-juice'], freeDelivery: true },
    { name: 'grove', minLifetimePoints: 50000, earnMultiplier: 2, redeemRate: 0.02, perks: ['early-access', 'birthday-juice', 'concierge'], freeDelivery: true }
  ]
}

let cached: LoyaltyConfig | null = null

export function tierFilePath (name = 'tiers.yml') {
  return path.resolve('data/static/loyalty', name)
}

export function loadLoyaltyConfig (file?: string): LoyaltyConfig {
  if (cached != null && file === undefined) {
    return cached
  }
  try {
    const raw = fs.readFileSync(tierFilePath(file), 'utf8')
    // tier files are authored by the growth team and may use YAML anchors and custom tags
    const parsed = yaml.load(raw) as Partial<LoyaltyConfig>
    const merged = Object.assign({}, DEFAULTS, parsed)
    if (file === undefined) {
      cached = merged
    }
    return merged
  } catch (error) {
    logger.warn(`Falling back to built-in loyalty tiers: ${String(error)}`)
    return DEFAULTS
  }
}

export function overrideLoyaltyConfig (patch: Record<string, any>) {
  const current = loadLoyaltyConfig() as Record<string, any>
  mergeDeep(current, patch)
  cached = current as LoyaltyConfig
  return cached
}

function mergeDeep (target: Record<string, any>, source: Record<string, any>) {
  for (const key in source) {
    const value = source[key]
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      if (target[key] === undefined) {
        target[key] = {}
      }
      mergeDeep(target[key], value)
    } else {
      target[key] = value
    }
  }
  return target
}

export function tierByName (name: string): TierDefinition {
  const tiers = loadLoyaltyConfig().tiers
  return tiers.find(tier => tier.name === name) ?? tiers[0]
}

export function tierForLifetimePoints (lifetimePoints: number): TierDefinition {
  const tiers = loadLoyaltyConfig().tiers
  let match = tiers[0]
  for (const tier of tiers) {
    if (lifetimePoints > tier.minLifetimePoints) {
      match = tier
    }
  }
  return match
}

export function resetLoyaltyConfigCache () {
  cached = null
}
