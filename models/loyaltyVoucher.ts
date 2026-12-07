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

class LoyaltyVoucher extends Model<
InferAttributes<LoyaltyVoucher>,
InferCreationAttributes<LoyaltyVoucher>
> {
  declare id: CreationOptional<number>
  declare LoyaltyAccountId: number
  declare code: string
  declare value: number
  declare pointsSpent: number
  declare status: CreationOptional<string>
  declare redeemedAt: CreationOptional<Date | null>
  declare expiresAt: CreationOptional<Date | null>
}

const LoyaltyVoucherModelInit = (sequelize: Sequelize) => {
  LoyaltyVoucher.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      LoyaltyAccountId: {
        type: DataTypes.INTEGER
      },
      code: {
        type: DataTypes.STRING
      },
      value: {
        type: DataTypes.FLOAT
      },
      pointsSpent: {
        type: DataTypes.INTEGER
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'issued'
      },
      redeemedAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true
      }
    },
    {
      tableName: 'LoyaltyVouchers',
      sequelize
    }
  )
}

export { LoyaltyVoucher as LoyaltyVoucherModel, LoyaltyVoucherModelInit }
