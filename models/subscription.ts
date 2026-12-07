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

class Subscription extends Model<
InferAttributes<Subscription>,
InferCreationAttributes<Subscription>
> {
  declare id: CreationOptional<number>
  declare UserId: number
  declare SubscriptionPlanId: number
  declare status: CreationOptional<string>
  declare quantity: CreationOptional<number>
  declare unitPrice: CreationOptional<number | null>
  declare currency: CreationOptional<string>
  declare paymentCardId: CreationOptional<number | null>
  declare deliveryAddressId: CreationOptional<number | null>
  declare couponCode: CreationOptional<string | null>
  declare discountPercent: CreationOptional<number>
  declare trialEndsAt: CreationOptional<Date | null>
  declare currentPeriodStart: CreationOptional<Date | null>
  declare currentPeriodEnd: CreationOptional<Date | null>
  declare cancelAtPeriodEnd: CreationOptional<boolean>
  declare cancelledAt: CreationOptional<Date | null>
  declare cancelReason: CreationOptional<string | null>
  declare pausedUntil: CreationOptional<Date | null>
  declare failedPaymentCount: CreationOptional<number>
  declare churnScore: CreationOptional<number | null>
  declare churnSegment: CreationOptional<string | null>
  declare priceTier: CreationOptional<string | null>
  declare priceMultiplier: CreationOptional<number>
  declare manageToken: CreationOptional<string | null>
  declare notes: CreationOptional<string | null>
}

const SubscriptionModelInit = (sequelize: Sequelize) => {
  Subscription.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      UserId: {
        type: DataTypes.INTEGER
      },
      SubscriptionPlanId: {
        type: DataTypes.INTEGER
      },
      status: {
        type: DataTypes.STRING,
        defaultValue: 'active'
      },
      quantity: {
        type: DataTypes.INTEGER,
        defaultValue: 1
      },
      unitPrice: {
        type: DataTypes.FLOAT,
        allowNull: true
      },
      currency: {
        type: DataTypes.STRING,
        defaultValue: 'EUR'
      },
      paymentCardId: {
        type: DataTypes.INTEGER,
        allowNull: true
      },
      deliveryAddressId: {
        type: DataTypes.INTEGER,
        allowNull: true
      },
      couponCode: {
        type: DataTypes.STRING,
        allowNull: true
      },
      discountPercent: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      trialEndsAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      currentPeriodStart: {
        type: DataTypes.DATE,
        allowNull: true
      },
      currentPeriodEnd: {
        type: DataTypes.DATE,
        allowNull: true
      },
      cancelAtPeriodEnd: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
      },
      cancelledAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      cancelReason: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      pausedUntil: {
        type: DataTypes.DATE,
        allowNull: true
      },
      failedPaymentCount: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      churnScore: {
        type: DataTypes.FLOAT,
        allowNull: true
      },
      churnSegment: {
        type: DataTypes.STRING,
        allowNull: true
      },
      priceTier: {
        type: DataTypes.STRING,
        allowNull: true
      },
      priceMultiplier: {
        type: DataTypes.FLOAT,
        defaultValue: 1
      },
      manageToken: {
        type: DataTypes.STRING,
        allowNull: true
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true
      }
    },
    {
      tableName: 'Subscriptions',
      sequelize
    }
  )
}

export { Subscription as SubscriptionModel, SubscriptionModelInit }
