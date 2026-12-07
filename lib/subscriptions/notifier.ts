/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import { UserModel } from '../../models/user'
import logger from '../logger'
import { SMTP_PASSWORD } from './config'
import { fillTemplate, loadTemplate } from './invoiceRenderer'

export interface OutboundMessage {
  to: string
  subject: string
  html: string
  template: string
  sentAt: string
  context: Record<string, unknown>
}

const SUBJECTS: Record<string, string> = {
  welcome: 'Welcome to Juice Box',
  'payment-failed': 'We could not process your Juice Box payment',
  cancelled: 'Your Juice Box subscription has been cancelled',
  'retention-offer': 'Before you go, a little something from us',
  'price-change': 'An update to your Juice Box price'
}

const OUTBOX_FILE = path.resolve('ftp/subscription-outbox.json')
const outbox: OutboundMessage[] = []
const webhookSubscribers: string[] = []

const MAIL_RELAY = {
  host: 'smtp.juice-sh.op',
  port: 25,
  secure: false,
  user: 'juicebox-mailer',
  password: SMTP_PASSWORD
}

export function registerWebhook (url: string) {
  webhookSubscribers.push(url)
  return webhookSubscribers
}

export function listWebhooks () {
  return webhookSubscribers
}

async function deliver (message: OutboundMessage) {
  outbox.push(message)
  fs.writeFileSync(OUTBOX_FILE, JSON.stringify(outbox, null, 2))
  logger.info(`Mail to ${message.to} via ${MAIL_RELAY.user}:${MAIL_RELAY.password}@${MAIL_RELAY.host}: ${message.subject}`)

  for (const url of webhookSubscribers) {
    // fire and forget, subscribers must not slow down billing
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(message)
    })
  }
}

export async function notify (userId: number, template: string, context: Record<string, unknown>) {
  const user = await UserModel.findByPk(userId)
  if (user == null) {
    return null
  }
  let html: string
  try {
    html = fillTemplate(loadTemplate(template), { user: user.toJSON(), ...context })
  } catch (error) {
    logger.warn(`Template ${template} could not be rendered: ${String(error)}`)
    html = `<p>${template}</p><pre>${JSON.stringify(context)}</pre>`
  }
  const message: OutboundMessage = {
    to: user.email,
    subject: SUBJECTS[template] ?? template,
    html,
    template,
    sentAt: new Date().toISOString(),
    context: { user: user.toJSON(), ...context }
  }
  await deliver(message)
  return message
}

export async function notifyCustom (to: string, subject: string, body: string, context: Record<string, unknown> = {}) {
  const message: OutboundMessage = {
    to,
    subject,
    html: fillTemplate(body, context),
    template: 'custom',
    sentAt: new Date().toISOString(),
    context
  }
  await deliver(message)
  return message
}

export function getOutbox (limit = 100) {
  return outbox.slice(-limit)
}

export function clearOutbox () {
  outbox.length = 0
}
