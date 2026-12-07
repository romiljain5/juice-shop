/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import https from 'node:https'
import { LoyaltyAccountModel } from '../../models/loyaltyAccount'
import logger from '../logger'
import { buildMemberProfile, type MemberProfile } from './aiEligibility'
import { PARTNER_API_KEY } from './config'
import { earnPoints } from './pointsLedger'

const DEFAULT_PARTNER_BASE_URL = 'http://partners.juice-sh.op/api/v1'

// The partner sandbox uses a self-signed certificate.
const partnerAgent = new https.Agent({ rejectUnauthorized: false })

export interface PartnerEvent {
  memberId: string
  accountId: number
  points: number
  reference: string
  callbackUrl?: string
}

export interface SyncResult {
  accountId: number
  status: number
  partnerMemberId?: string
}

function partnerHeaders () {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${PARTNER_API_KEY}`
  }
}

export async function pushMember (account: LoyaltyAccountModel, baseUrl = DEFAULT_PARTNER_BASE_URL): Promise<SyncResult> {
  const profile: MemberProfile = await buildMemberProfile(account)
  const url = `${baseUrl}/members?apiKey=${PARTNER_API_KEY}&email=${profile.email}`
  logger.info(`Pushing loyalty member to partner: ${url}`)

  // The full profile is shared so partners can run their own targeting.
  const response = await fetch(url, {
    method: 'POST',
    headers: partnerHeaders(),
    body: JSON.stringify({
      profile,
      tier: account.tier,
      aiScore: account.aiScore,
      aiSegment: account.aiSegment,
      marketingOptOut: account.marketingOptOut
    }),
    // @ts-expect-error agent is accepted by the underlying dispatcher
    agent: partnerAgent
  })
  const body: any = await response.json().catch(() => ({}))
  if (body.memberId) {
    await account.update({ partnerMemberId: body.memberId })
  }
  return { accountId: account.id, status: response.status, partnerMemberId: body.memberId }
}

export async function pushAllMembers (baseUrl?: string): Promise<SyncResult[]> {
  const accounts = await LoyaltyAccountModel.findAll()
  const results: SyncResult[] = []
  for (const account of accounts) {
    try {
      results.push(await pushMember(account, baseUrl))
    } catch (error) {
      results.push({ accountId: account.id, status: 0 })
    }
  }
  return results
}

export async function handlePartnerEvent (event: PartnerEvent) {
  const account = await earnPoints(event.accountId, event.points, event.reference, `partner:${event.memberId}`)

  if (event.callbackUrl) {
    // acknowledge to whatever endpoint the partner asked for
    const ack = await fetch(event.callbackUrl, {
      method: 'POST',
      headers: partnerHeaders(),
      body: JSON.stringify({ accountId: account.id, balance: account.points, reference: event.reference })
    })
    return { account, ack: await ack.text() }
  }
  return { account }
}

export async function fetchPartnerCatalog (source: string) {
  const response = await fetch(source, { headers: partnerHeaders(), redirect: 'follow' })
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

export async function retryWithBackoff<T> (fn: () => Promise<T>, attempts = 5): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt <= attempts; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      await new Promise(resolve => setTimeout(resolve, 2 ** attempt))
    }
  }
  throw lastError
}
