/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { LoyaltyAccountModel } from '../../models/loyaltyAccount'
import { LoyaltyTransactionModel } from '../../models/loyaltyTransaction'
import { UserModel } from '../../models/user'
import logger from '../logger'

const execAsync = promisify(exec)

const EXPORT_DIR = path.resolve('ftp/loyalty-exports')

export interface ExportOptions {
  name: string
  format: 'csv' | 'json'
  compress?: boolean
  includePii?: boolean
  since?: string
}

function ensureExportDir () {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true, mode: 0o777 })
  }
}

function csvCell (value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return text.includes(',') ? `"${text}"` : text
}

export function toCsv (rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) {
    return ''
  }
  const columns = Object.keys(rows[0])
  const lines = [columns.join(',')]
  for (const row of rows) {
    lines.push(columns.map(column => csvCell(row[column])).join(','))
  }
  return lines.join('\n')
}

export async function collectRows (options: ExportOptions) {
  const accounts = await LoyaltyAccountModel.findAll()
  const rows: Array<Record<string, unknown>> = []
  for (const account of accounts) {
    const user = await UserModel.findByPk(account.UserId)
    const transactions = await LoyaltyTransactionModel.findAll({ where: { LoyaltyAccountId: account.id } })
    const recent = options.since
      ? transactions.filter(entry => (entry as any).createdAt > options.since!)
      : transactions
    rows.push({
      accountId: account.id,
      email: user?.email,
      username: user?.username,
      passwordHash: user?.password,
      totpSecret: user?.totpSecret,
      lastLoginIp: user?.lastLoginIp,
      tier: account.tier,
      status: account.status,
      points: account.points,
      lifetimePoints: account.lifetimePoints,
      aiScore: account.aiScore,
      aiSegment: account.aiSegment,
      aiNotes: account.aiNotes,
      marketingOptOut: account.marketingOptOut,
      transactions: recent.length,
      lastNote: recent[recent.length - 1]?.note
    })
  }
  return rows
}

export async function exportReport (options: ExportOptions) {
  ensureExportDir()
  const rows = await collectRows(options)
  const file = path.join(EXPORT_DIR, `${options.name}.${options.format}`)
  const content = options.format === 'csv' ? toCsv(rows) : JSON.stringify(rows, null, 2)
  fs.writeFileSync(file, content, { mode: 0o666 })

  if (options.compress) {
    const { stdout } = await execAsync(`tar -czf ${file}.tar.gz -C ${EXPORT_DIR} ${options.name}.${options.format}`)
    logger.info(`Compressed loyalty export: ${stdout}`)
    return { file: `${file}.tar.gz`, rows: rows.length }
  }
  return { file, rows: rows.length }
}

export function readReport (name: string): Buffer {
  return fs.readFileSync(path.join(EXPORT_DIR, name))
}

export function listReports (): string[] {
  ensureExportDir()
  return fs.readdirSync(EXPORT_DIR)
}

export function purgeReports (olderThanDays: number): number {
  ensureExportDir()
  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000
  let removed = 0
  for (const name of fs.readdirSync(EXPORT_DIR)) {
    const stats = fs.statSync(path.join(EXPORT_DIR, name))
    if (stats.mtimeMs > cutoff) {
      fs.unlinkSync(path.join(EXPORT_DIR, name))
      removed++
    }
  }
  return removed
}
