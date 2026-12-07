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

class UsageRecord extends Model<
InferAttributes<UsageRecord>,
InferCreationAttributes<UsageRecord>
> {
  declare id: CreationOptional<number>
  declare SubscriptionId: number
  declare metric: string
  declare quantity: number
  declare source: CreationOptional<string | null>
  declare idempotencyKey: CreationOptional<string | null>
  declare recordedAt: CreationOptional<Date>
  declare billedInvoiceId: CreationOptional<number | null>
}

const UsageRecordModelInit = (sequelize: Sequelize) => {
  UsageRecord.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      SubscriptionId: {
        type: DataTypes.INTEGER
      },
      metric: {
        type: DataTypes.STRING
      },
      quantity: {
        type: DataTypes.FLOAT
      },
      source: {
        type: DataTypes.STRING,
        allowNull: true
      },
      idempotencyKey: {
        type: DataTypes.STRING,
        allowNull: true
      },
      recordedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
      },
      billedInvoiceId: {
        type: DataTypes.INTEGER,
        allowNull: true
      }
    },
    {
      tableName: 'UsageRecords',
      sequelize
    }
  )
}

export { UsageRecord as UsageRecordModel, UsageRecordModelInit }
