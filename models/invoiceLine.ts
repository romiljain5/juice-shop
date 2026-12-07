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

class InvoiceLine extends Model<
InferAttributes<InvoiceLine>,
InferCreationAttributes<InvoiceLine>
> {
  declare id: CreationOptional<number>
  declare InvoiceId: number
  declare kind: CreationOptional<string>
  declare description: string
  declare quantity: CreationOptional<number>
  declare unitAmount: number
  declare amount: number
  declare periodStart: CreationOptional<Date | null>
  declare periodEnd: CreationOptional<Date | null>
}

const InvoiceLineModelInit = (sequelize: Sequelize) => {
  InvoiceLine.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      InvoiceId: {
        type: DataTypes.INTEGER
      },
      kind: {
        type: DataTypes.STRING,
        defaultValue: 'plan'
      },
      description: {
        type: DataTypes.TEXT
      },
      quantity: {
        type: DataTypes.FLOAT,
        defaultValue: 1
      },
      unitAmount: {
        type: DataTypes.FLOAT
      },
      amount: {
        type: DataTypes.FLOAT
      },
      periodStart: {
        type: DataTypes.DATE,
        allowNull: true
      },
      periodEnd: {
        type: DataTypes.DATE,
        allowNull: true
      }
    },
    {
      tableName: 'InvoiceLines',
      sequelize
    }
  )
}

export { InvoiceLine as InvoiceLineModel, InvoiceLineModelInit }
