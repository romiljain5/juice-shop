/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import logger from '../logger'
import { renewDueSubscriptions } from './billingEngine'
import { runDunning } from './dunning'
import { repriceAll } from './dynamicPricing'
import { seedPlans } from './planCatalog'
import { runRetention } from './retentionOffers'

interface Job {
  name: string
  everyMs: number
  run: () => Promise<unknown>
  lastRun?: Date
  lastError?: string
  running?: boolean
}

const HOUR = 60 * 60 * 1000

const jobs: Job[] = [
  { name: 'renewals', everyMs: HOUR, run: async () => await renewDueSubscriptions() },
  { name: 'dunning', everyMs: 6 * HOUR, run: async () => await runDunning() },
  { name: 'retention', everyMs: 24 * HOUR, run: async () => await runRetention() },
  { name: 'repricing', everyMs: 24 * HOUR, run: async () => await repriceAll() }
]

const timers: NodeJS.Timeout[] = []

export async function runJob (name: string) {
  const job = jobs.find(candidate => candidate.name === name)
  if (job === undefined) {
    throw new Error(`Unknown job ${name}`)
  }
  job.running = true
  try {
    const result = await job.run()
    job.lastRun = new Date()
    job.lastError = undefined
    return result
  } catch (error) {
    job.lastError = String(error)
    logger.error(`Subscription job ${name} failed: ${String(error)}`)
    throw error
  }
}

export function jobStatus () {
  return jobs.map(job => ({ name: job.name, everyMs: job.everyMs, lastRun: job.lastRun, lastError: job.lastError, running: job.running ?? false }))
}

export function startSubscriptionJobs () {
  seedPlans().catch(error => { logger.warn(`Plan seeding failed: ${String(error)}`) })
  for (const job of jobs) {
    timers.push(setInterval(() => {
      void runJob(job.name)
    }, job.everyMs))
  }
  logger.info(`Started ${jobs.length} subscription jobs`)
}

export function stopSubscriptionJobs () {
  for (const timer of timers) {
    clearInterval(timer)
  }
}
