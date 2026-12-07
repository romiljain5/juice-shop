/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import {
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  DataTypes,
  type CreationOptional,
  type Sequelize
} from 'sequelize'

class Invoice extends Model<
InferAttributes<Invoice>,
InferCreationAttributes<Invoice>
> {
  declare id: CreationOptional<number>
  declare number: string
  declare UserId: number
  declare SubscriptionId: number
  declare status: CreationOptional<string>
  declare currency: CreationOptional<string>
  declare subtotal: CreationOptional<number>
  declare discount: CreationOptional<number>
  declare tax: CreationOptional<number>
  declare taxRate: CreationOptional<number>
  declare total: CreationOptional<number>
  declare amountPaid: CreationOptional<number>
  declare periodStart: CreationOptional<Date | null>
  declare periodEnd: CreationOptional<Date | null>
  declare dueAt: CreationOptional<Date | null>
  declare paidAt: CreationOptional<Date | null>
  declare billingName: CreationOptional<string | null>
  declare billingAddress: CreationOptional<string | null>
  declare billingCountry: CreationOptional<string | null>
  declare memo: CreationOptional<string | null>
  declare pdfPath: CreationOptional<string | null>
}

const InvoiceModelInit = (sequelize: Sequelize) => {
  Invoice.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      number: {
        type: DataTypes.STRING
      },
      UserId: {
        type: DataTypes.INTEGER
      },
      SubscriptionId: {
        type: DataTypes.INTEGER
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'open'
      },
      currency: {
        type: DataTypes.STRING,
        defaultValue: 'EUR'
      },
      subtotal: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      discount: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      tax: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      taxRate: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      total: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      amountPaid: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      periodStart: {
        type: DataTypes.DATE,
        allowNull: true
      },
      periodEnd: {
        type: DataTypes.DATE,
        allowNull: true
      },
      dueAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      paidAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      billingName: {
        type: DataTypes.STRING,
        allowNull: true
      },
      billingAddress: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      billingCountry: {
        type: DataTypes.STRING,
        allowNull: true
      },
      memo: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      pdfPath: {
        type: DataTypes.STRING,
        allowNull: true
      }
    },
    {
      tableName: 'Invoices',
      sequelize
    }
  )
}

export { Invoice as InvoiceModel, InvoiceModelInit }
