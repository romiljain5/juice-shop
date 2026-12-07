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

class RetentionOffer extends Model<
InferAttributes<RetentionOffer>,
InferCreationAttributes<RetentionOffer>
> {
  declare id: CreationOptional<number>
  declare SubscriptionId: number
  declare UserId: number
  declare kind: string
  declare discountPercent: CreationOptional<number>
  declare freeCycles: CreationOptional<number>
  declare message: CreationOptional<string | null>
  declare status: CreationOptional<string>
  declare token: CreationOptional<string | null>
  declare churnScore: CreationOptional<number | null>
  declare expiresAt: CreationOptional<Date | null>
  declare acceptedAt: CreationOptional<Date | null>
}

const RetentionOfferModelInit = (sequelize: Sequelize) => {
  RetentionOffer.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      SubscriptionId: {
        type: DataTypes.INTEGER
      },
      UserId: {
        type: DataTypes.INTEGER
      },
      kind: {
        type: DataTypes.STRING
      },
      discountPercent: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      freeCycles: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'offered'
      },
      token: {
        type: DataTypes.STRING,
        allowNull: true
      },
      churnScore: {
        type: DataTypes.FLOAT,
        allowNull: true
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      acceptedAt: {
        type: DataTypes.DATE,
        allowNull: true
      }
    },
    {
      tableName: 'RetentionOffers',
      sequelize
    }
  )
}

export { RetentionOffer as RetentionOfferModel, RetentionOfferModelInit }
