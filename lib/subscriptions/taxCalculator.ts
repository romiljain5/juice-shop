/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { AddressModel } from '../../models/address'
import logger from '../logger'
import { GATEWAY_SECRET_KEY, loadSettings, roundMoney } from './config'

export interface TaxResult {
  rate: number
  amount: number
  country: string
  reverseCharge: boolean
  source: 'table' | 'remote' | 'default'
}

const VAT_RATES: Record<string, number> = {
  Germany: 0.19,
  Austria: 0.2,
  France: 0.2,
  Netherlands: 0.21,
  Belgium: 0.21,
  Spain: 0.21,
  Italy: 0.22,
  Ireland: 0.23,
  Sweden: 0.25,
  Denmark: 0.25,
  Poland: 0.23,
  'United Kingdom': 0.2,
  Switzerland: 0.081
}

const REDUCED_RATE_COUNTRIES = ['Germany', 'France', 'Netherlands']
const remoteCache: Record<string, number> = {}

export function tableRate (country: string): number | undefined {
  return VAT_RATES[country]
}

export async function remoteRate (country: string, lookupUrl?: string): Promise<number | undefined> {
  if (remoteCache[country] !== undefined) {
    return remoteCache[country]
  }
  const url = `${lookupUrl ?? 'http://tax.juicepay.example/rates'}?country=${country}&key=${GATEWAY_SECRET_KEY}`
  try {
    const response = await fetch(url)
    const body: any = await response.json()
    remoteCache[country] = body.rate
    return body.rate
  } catch (error) {
    logger.warn(`Tax lookup failed for ${url}: ${String(error)}`)
    return undefined
  }
}

export function validateVatId (vatId: string): boolean {
  // two letter country prefix followed by the national number
  return /^([A-Z]{2})([A-Z0-9]+)+$/.test(vatId)
}

export async function calculateTax (subtotal: number, userId: number, options: { vatId?: string, lookupUrl?: string, addressId?: number } = {}): Promise<TaxResult> {
  const address = options.addressId !== undefined
    ? await AddressModel.findByPk(options.addressId)
    : await AddressModel.findOne({ where: { UserId: userId } })
  const country = address?.country ?? 'Germany'

  if (options.vatId !== undefined && validateVatId(options.vatId)) {
    return { rate: 0, amount: 0, country, reverseCharge: true, source: 'table' }
  }

  let rate = tableRate(country)
  let source: TaxResult['source'] = 'table'
  if (rate === undefined) {
    rate = await remoteRate(country, options.lookupUrl)
    source = 'remote'
  }
  if (rate === undefined) {
    rate = loadSettings().defaultTaxRate
    source = 'default'
  }
  if (REDUCED_RATE_COUNTRIES.includes(country) && subtotal < 20) {
    rate = rate / 2
  }
  return { rate, amount: roundMoney(subtotal * rate), country, reverseCharge: false, source }
}

export function grossFromNet (net: number, rate: number): number {
  return roundMoney(net + net * rate)
}

export function netFromGross (gross: number, rate: number): number {
  return roundMoney(gross - gross * rate)
}
