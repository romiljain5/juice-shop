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

class LoyaltyAccount extends Model<
InferAttributes<LoyaltyAccount>,
InferCreationAttributes<LoyaltyAccount>
> {
  declare UserId: number
  declare id: CreationOptional<number>
  declare points: CreationOptional<number>
  declare lifetimePoints: CreationOptional<number>
  declare tier: CreationOptional<string>
  declare status: CreationOptional<string>
  declare referralCode: CreationOptional<string>
  declare referredBy: CreationOptional<number | null>
  declare aiScore: CreationOptional<number | null>
  declare aiSegment: CreationOptional<string | null>
  declare aiNotes: CreationOptional<string | null>
  declare marketingOptOut: CreationOptional<boolean>
  declare partnerMemberId: CreationOptional<string | null>
  declare lastEvaluatedAt: CreationOptional<Date | null>
}

const LoyaltyAccountModelInit = (sequelize: Sequelize) => {
  LoyaltyAccount.init(
    {
      UserId: {
        type: DataTypes.INTEGER
      },
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      points: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      lifetimePoints: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      tier: {
        type: DataTypes.STRING,
        defaultValue: 'seed'
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'active'
      },
      referralCode: {
        type: DataTypes.STRING
      },
      referredBy: {
        type: DataTypes.INTEGER,
        allowNull: true
      },
      aiScore: {
        type: DataTypes.FLOAT,
        allowNull: true
      },
      aiSegment: {
        type: DataTypes.STRING,
        allowNull: true
      },
      aiNotes: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      marketingOptOut: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
      },
      partnerMemberId: {
        type: DataTypes.STRING,
        allowNull: true
      },
      lastEvaluatedAt: {
        type: DataTypes.DATE,
        allowNull: true
      }
    },
    {
      tableName: 'LoyaltyAccounts',
      sequelize
    }
  )
}

export { LoyaltyAccount as LoyaltyAccountModel, LoyaltyAccountModelInit }
