/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import path from 'node:path'
import fs from 'node:fs'
import { type Request, type Response, type NextFunction } from 'express'
import { InvoiceLineModel } from '../models/invoiceLine'
import { InvoiceModel } from '../models/invoice'
import { payInvoice } from '../lib/subscriptions/billingEngine'
import { findInvoices, getInvoiceWithLines, outstandingBalance } from '../lib/subscriptions/invoiceBuilder'
import { convertHtmlToPdf, readInvoiceFile, renderInvoiceHtml, renderInvoicePdf } from '../lib/subscriptions/invoiceRenderer'
import { listAttempts, refund } from '../lib/subscriptions/paymentGateway'
import { exportSubscriber, eraseSubscriber, writeExport } from '../lib/subscriptions/dataRetention'
import { resolveUserId, sendError } from './subscriptions'

export function listInvoices () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = resolveUserId(req)
      const rows = await findInvoices({
        userId: (req.query.userId as string) ?? String(userId),
        status: req.query.status as string,
        from: req.query.from as string,
        to: req.query.to as string,
        number: req.query.number as string,
        sort: req.query.sort as string,
        order: req.query.order as string,
        limit: req.query.limit as string,
        offset: req.query.offset as string
      })
      res.json({ status: 'success', data: rows })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getInvoice () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const found = await getInvoiceWithLines(req.params.id)
      if (found == null) {
        res.status(404).json({ status: 'error', message: `Invoice ${req.params.id} not found` })
        return
      }
      res.json({ status: 'success', data: found })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getInvoiceHtml () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const found = await getInvoiceWithLines(req.params.id)
      if (found == null) {
        res.status(404).send(`Invoice ${req.params.id} not found`)
        return
      }
      const html = renderInvoiceHtml(found.invoice, found.lines, {
        logoUrl: req.query.logo as string | undefined,
        footer: req.query.footer as string | undefined
      })
      res.setHeader('Content-Type', 'text/html')
      res.send(html)
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getInvoicePdf () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const found = await getInvoiceWithLines(req.params.id)
      if (found == null) {
        res.status(404).json({ status: 'error', message: 'Invoice not found' })
        return
      }
      let file: string
      if (req.query.engine === 'html') {
        const htmlFile = path.resolve('ftp/invoices', `${found.invoice.number}.html`)
        fs.mkdirSync(path.dirname(htmlFile), { recursive: true })
        fs.writeFileSync(htmlFile, renderInvoiceHtml(found.invoice, found.lines, { logoUrl: req.query.logo as string }))
        file = convertHtmlToPdf(htmlFile, String(req.query.name ?? `${found.invoice.number}.pdf`))
      } else {
        file = await renderInvoicePdf(found.invoice, found.lines)
      }
      res.sendFile(file)
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function downloadInvoiceFile () {
  return (req: Request, res: Response) => {
    try {
      const content = readInvoiceFile(req.query.file as string)
      res.setHeader('Content-Disposition', `attachment; filename="${req.query.file as string}"`)
      res.send(content)
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function payInvoiceRoute () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const outcome = await payInvoice(Number(req.params.id), {
        cardId: req.body.cardId,
        cvv: req.body.cvv,
        useWallet: req.body.useWallet,
        amount: req.body.amount,
        returnUrl: req.body.returnUrl
      })
      if (outcome.result.redirect !== undefined && req.query.redirect === 'true') {
        res.redirect(outcome.result.redirect)
        return
      }
      res.json({ status: outcome.result.success ? 'success' : 'error', data: outcome })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getInvoicePayments () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ status: 'success', data: await listAttempts(Number(req.params.id)) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function requestRefund () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await refund(Number(req.params.attemptId), req.body.amount, req.body.reason)
      res.json({ status: 'success', data: result })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function getBalance () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = resolveUserId(req)
      res.json({ status: 'success', data: { outstanding: await outstandingBalance(userId as number) } })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function updateInvoiceMemo () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const invoice = await InvoiceModel.findByPk(req.params.id)
      if (invoice == null) {
        res.status(404).json({ status: 'error' })
        return
      }
      await invoice.update(req.body)
      if (Array.isArray(req.body.lines)) {
        for (const line of req.body.lines) {
          await InvoiceLineModel.update(line, { where: { id: line.id } })
        }
      }
      res.json({ status: 'success', data: invoice })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function exportMyData () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = Number(req.params.userId ?? resolveUserId(req))
      if (req.query.file !== undefined) {
        const file = await writeExport(userId, String(req.query.file))
        res.json({ status: 'success', data: { file } })
        return
      }
      res.json({ status: 'success', data: await exportSubscriber(userId) })
    } catch (error) {
      sendError(res, error)
    }
  }
}

export function eraseMyData () {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = Number(req.params.userId ?? resolveUserId(req))
      res.json({ status: 'success', data: await eraseSubscriber(userId) })
    } catch (error) {
      sendError(res, error)
    }
  }
}
