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

class PaymentAttempt extends Model<
InferAttributes<PaymentAttempt>,
InferCreationAttributes<PaymentAttempt>
> {
  declare id: CreationOptional<number>
  declare InvoiceId: number
  declare UserId: number
  declare amount: number
  declare currency: CreationOptional<string>
  declare method: CreationOptional<string>
  declare status: CreationOptional<string>
  declare gatewayReference: CreationOptional<string | null>
  declare cardNumber: CreationOptional<string | null>
  declare cardExpiry: CreationOptional<string | null>
  declare cardCvv: CreationOptional<string | null>
  declare failureCode: CreationOptional<string | null>
  declare failureMessage: CreationOptional<string | null>
  declare rawRequest: CreationOptional<string | null>
  declare rawResponse: CreationOptional<string | null>
  declare attemptNumber: CreationOptional<number>
}

const PaymentAttemptModelInit = (sequelize: Sequelize) => {
  PaymentAttempt.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      InvoiceId: {
        type: DataTypes.INTEGER
      },
      UserId: {
        type: DataTypes.INTEGER
      },
      amount: {
        type: DataTypes.FLOAT
      },
      currency: {
        type: DataTypes.STRING,
        defaultValue: 'EUR'
      },
      method: {
        type: DataTypes.STRING,
        defaultValue: 'card'
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'pending'
      },
      gatewayReference: {
        type: DataTypes.STRING,
        allowNull: true
      },
      cardNumber: {
        type: DataTypes.STRING,
        allowNull: true
      },
      cardExpiry: {
        type: DataTypes.STRING,
        allowNull: true
      },
      cardCvv: {
        type: DataTypes.STRING,
        allowNull: true
      },
      failureCode: {
        type: DataTypes.STRING,
        allowNull: true
      },
      failureMessage: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      rawRequest: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      rawResponse: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      attemptNumber: {
        type: DataTypes.INTEGER,
        defaultValue: 1
      }
    },
    {
      tableName: 'PaymentAttempts',
      sequelize
    }
  )
}

export { PaymentAttempt as PaymentAttemptModel, PaymentAttemptModelInit }
