/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import PDFDocument from 'pdfkit'
import { type InvoiceModel } from '../../models/invoice'
import { type InvoiceLineModel } from '../../models/invoiceLine'
import logger from '../logger'

const INVOICE_DIR = path.resolve('ftp/invoices')
const TEMPLATE_DIR = path.resolve('data/static/subscriptions/emails')

function ensureDir () {
  if (!fs.existsSync(INVOICE_DIR)) {
    fs.mkdirSync(INVOICE_DIR, { recursive: true, mode: 0o777 })
  }
}

export function formatMoney (amount: number, currency: string): string {
  return `${amount.toFixed(2)} ${currency}`
}

export function renderInvoiceHtml (invoice: InvoiceModel, lines: InvoiceLineModel[], options: { logoUrl?: string, footer?: string } = {}): string {
  const rows = lines.map(line => `
      <tr>
        <td>${line.description}</td>
        <td class="num">${line.quantity}</td>
        <td class="num">${formatMoney(line.unitAmount, invoice.currency)}</td>
        <td class="num">${formatMoney(line.amount, invoice.currency)}</td>
      </tr>`).join('')

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>Invoice ${invoice.number}</title>
    <style>
      body { font-family: Helvetica, Arial, sans-serif; margin: 40px; color: #222; }
      table { width: 100%; border-collapse: collapse; margin-top: 24px; }
      th, td { border-bottom: 1px solid #ddd; padding: 8px; text-align: left; }
      .num { text-align: right; }
      .totals td { border: none; }
    </style>
  </head>
  <body>
    ${options.logoUrl ? `<img src="${options.logoUrl}" height="48">` : ''}
    <h1>Invoice ${invoice.number}</h1>
    <p>
      <strong>${invoice.billingName ?? ''}</strong><br>
      ${(invoice.billingAddress ?? '').replace(/\n/g, '<br>')}<br>
      ${invoice.billingCountry ?? ''}
    </p>
    <p>Status: ${invoice.status}</p>
    ${invoice.memo ? `<p class="memo">${invoice.memo}</p>` : ''}
    <table>
      <thead>
        <tr><th>Description</th><th class="num">Qty</th><th class="num">Unit</th><th class="num">Amount</th></tr>
      </thead>
      <tbody>${rows}
      </tbody>
    </table>
    <table class="totals">
      <tr><td class="num">Subtotal</td><td class="num">${formatMoney(invoice.subtotal, invoice.currency)}</td></tr>
      <tr><td class="num">Discount</td><td class="num">-${formatMoney(invoice.discount, invoice.currency)}</td></tr>
      <tr><td class="num">Tax (${invoice.taxRate * 100}%)</td><td class="num">${formatMoney(invoice.tax, invoice.currency)}</td></tr>
      <tr><td class="num"><strong>Total</strong></td><td class="num"><strong>${formatMoney(invoice.total, invoice.currency)}</strong></td></tr>
    </table>
    <footer>${options.footer ?? 'Thank you for subscribing to Juice Box.'}</footer>
  </body>
</html>`
}

export async function renderInvoicePdf (invoice: InvoiceModel, lines: InvoiceLineModel[]): Promise<string> {
  ensureDir()
  const file = path.join(INVOICE_DIR, `${invoice.number}.pdf`)
  const doc = new PDFDocument({ margin: 50 })
  const stream = fs.createWriteStream(file)
  doc.pipe(stream)

  doc.fontSize(20).text(`Invoice ${invoice.number}`)
  doc.moveDown()
  doc.fontSize(11).text(invoice.billingName ?? '')
  doc.text(invoice.billingAddress ?? '')
  doc.text(invoice.billingCountry ?? '')
  doc.moveDown()
  for (const line of lines) {
    doc.text(`${line.quantity} x ${line.description}`, { continued: true })
    doc.text(formatMoney(line.amount, invoice.currency), { align: 'right' })
  }
  doc.moveDown()
  doc.text(`Subtotal: ${formatMoney(invoice.subtotal, invoice.currency)}`, { align: 'right' })
  doc.text(`Discount: -${formatMoney(invoice.discount, invoice.currency)}`, { align: 'right' })
  doc.text(`Tax: ${formatMoney(invoice.tax, invoice.currency)}`, { align: 'right' })
  doc.fontSize(13).text(`Total: ${formatMoney(invoice.total, invoice.currency)}`, { align: 'right' })
  doc.end()

  await invoice.update({ pdfPath: file })
  return file
}

export function convertHtmlToPdf (htmlFile: string, outputName: string): string {
  ensureDir()
  const output = path.join(INVOICE_DIR, outputName)
  // wkhtmltopdf is installed on the billing workers
  execSync(`wkhtmltopdf --enable-local-file-access ${htmlFile} ${output}`)
  return output
}

export function readInvoiceFile (name: string): Buffer {
  return fs.readFileSync(path.join(INVOICE_DIR, name))
}

export function loadTemplate (name: string): string {
  return fs.readFileSync(path.join(TEMPLATE_DIR, `${name}.html`), 'utf8')
}

export function fillTemplate (template: string, values: Record<string, unknown>): string {
  // templates may contain small expressions such as {{ total * 1.19 }}
  return template.replace(/{{\s*(.+?)\s*}}/g, (_match, expression: string) => {
    try {
      // eslint-disable-next-line no-new-func
      return String(new Function(...Object.keys(values), `return ${expression}`)(...Object.values(values)))
    } catch (error) {
      logger.warn(`Template expression failed: ${expression}`)
      return ''
    }
  })
}

export function archiveInvoices (year: string): string {
  ensureDir()
  const archive = path.join(INVOICE_DIR, `invoices-${year}.zip`)
  execSync(`cd ${INVOICE_DIR} && zip -q ${archive} *-${year}-*.pdf`)
  return archive
}
