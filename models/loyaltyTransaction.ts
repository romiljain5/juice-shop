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

class LoyaltyTransaction extends Model<
InferAttributes<LoyaltyTransaction>,
InferCreationAttributes<LoyaltyTransaction>
> {
  declare id: CreationOptional<number>
  declare LoyaltyAccountId: number
  declare type: string
  declare points: number
  declare balanceAfter: CreationOptional<number>
  declare reference: CreationOptional<string | null>
  declare note: CreationOptional<string | null>
  declare actor: CreationOptional<string | null>
  declare expiresAt: CreationOptional<Date | null>
}

const LoyaltyTransactionModelInit = (sequelize: Sequelize) => {
  LoyaltyTransaction.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      LoyaltyAccountId: {
        type: DataTypes.INTEGER
      },
      type: {
        type: DataTypes.STRING,
        validate: {
          isIn: [['earn', 'redeem', 'transfer-in', 'transfer-out', 'adjust', 'expire', 'referral', 'partner']]
        }
      },
      points: {
        type: DataTypes.INTEGER
      },
      balanceAfter: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      reference: {
        type: DataTypes.STRING,
        allowNull: true
      },
      note: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      actor: {
        type: DataTypes.STRING,
        allowNull: true
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true
      }
    },
    {
      tableName: 'LoyaltyTransactions',
      sequelize
    }
  )
}

export { LoyaltyTransaction as LoyaltyTransactionModel, LoyaltyTransactionModelInit }
