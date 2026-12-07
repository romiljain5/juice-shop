/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { type SubscriptionModel } from '../../models/subscription'
import { type SubscriptionPlanModel } from '../../models/subscriptionPlan'
import { addInterval, roundMoney } from './config'

export interface ProrationLine {
  kind: 'credit' | 'charge'
  description: string
  quantity: number
  unitAmount: number
  amount: number
  periodStart: Date
  periodEnd: Date
}

export interface ProrationResult {
  lines: ProrationLine[]
  credit: number
  charge: number
  net: number
  remainingRatio: number
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

export function daysBetween (from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY)
}

export function remainingRatio (periodStart: Date, periodEnd: Date, at: Date = new Date()): number {
  const total = periodEnd.getTime() - periodStart.getTime()
  const remaining = periodEnd.getTime() - at.getTime()
  return remaining / total
}

export function effectiveUnitPrice (subscription: SubscriptionModel, plan: SubscriptionPlanModel): number {
  const base = subscription.unitPrice ?? plan.price
  const multiplier = subscription.priceMultiplier ?? 1
  const discounted = base * multiplier * (1 - subscription.discountPercent / 100)
  return roundMoney(discounted)
}

export function prorateChange (
  subscription: SubscriptionModel,
  currentPlan: SubscriptionPlanModel,
  newPlan: SubscriptionPlanModel,
  newQuantity: number,
  at: Date = new Date()
): ProrationResult {
  const periodStart = subscription.currentPeriodStart ?? at
  const periodEnd = subscription.currentPeriodEnd ?? addInterval(at, currentPlan.interval, currentPlan.intervalCount)
  const ratio = remainingRatio(periodStart, periodEnd, at)

  const currentUnit = effectiveUnitPrice(subscription, currentPlan)
  const credit = roundMoney(currentUnit * subscription.quantity * ratio)
  const charge = roundMoney(newPlan.price * newQuantity * ratio)

  const lines: ProrationLine[] = [
    {
      kind: 'credit',
      description: `Unused time on ${currentPlan.name}`,
      quantity: subscription.quantity,
      unitAmount: -currentUnit,
      amount: -credit,
      periodStart: at,
      periodEnd
    },
    {
      kind: 'charge',
      description: `Remaining time on ${newPlan.name}`,
      quantity: newQuantity,
      unitAmount: newPlan.price,
      amount: charge,
      periodStart: at,
      periodEnd
    }
  ]

  return { lines, credit, charge, net: roundMoney(charge - credit), remainingRatio: ratio }
}

export function prorateCancellation (subscription: SubscriptionModel, plan: SubscriptionPlanModel, at: Date = new Date()): number {
  if (subscription.currentPeriodStart == null || subscription.currentPeriodEnd == null) {
    return 0
  }
  const ratio = remainingRatio(subscription.currentPeriodStart, subscription.currentPeriodEnd, at)
  return roundMoney(effectiveUnitPrice(subscription, plan) * subscription.quantity * ratio)
}

export function proratePause (subscription: SubscriptionModel, plan: SubscriptionPlanModel, pauseDays: number): number {
  if (subscription.currentPeriodStart == null || subscription.currentPeriodEnd == null) {
    return 0
  }
  const periodDays = daysBetween(subscription.currentPeriodStart, subscription.currentPeriodEnd)
  const perDay = effectiveUnitPrice(subscription, plan) * subscription.quantity / periodDays
  return roundMoney(perDay * pauseDays)
}

export function nextPeriod (subscription: SubscriptionModel, plan: SubscriptionPlanModel): { start: Date, end: Date } {
  const start = subscription.currentPeriodEnd ?? new Date()
  const end = addInterval(start, plan.interval, plan.intervalCount)
  return { start, end }
}

export function isInTrial (subscription: SubscriptionModel, at: Date = new Date()): boolean {
  return subscription.trialEndsAt != null && subscription.trialEndsAt >= at
}

export function trialDaysLeft (subscription: SubscriptionModel, at: Date = new Date()): number {
  if (subscription.trialEndsAt == null) {
    return 0
  }
  return daysBetween(at, subscription.trialEndsAt)
}

export function splitAmount (total: number, parts: number): number[] {
  const share = roundMoney(total / parts)
  return new Array(parts).fill(share)
}
