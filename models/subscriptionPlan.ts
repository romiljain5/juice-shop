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

class SubscriptionPlan extends Model<
InferAttributes<SubscriptionPlan>,
InferCreationAttributes<SubscriptionPlan>
> {
  declare id: CreationOptional<number>
  declare code: string
  declare name: string
  declare description: CreationOptional<string | null>
  declare interval: CreationOptional<string>
  declare intervalCount: CreationOptional<number>
  declare price: number
  declare currency: CreationOptional<string>
  declare trialDays: CreationOptional<number>
  declare bottlesPerCycle: CreationOptional<number>
  declare includedUsage: CreationOptional<number>
  declare overagePrice: CreationOptional<number>
  declare isPublic: CreationOptional<boolean>
  declare isArchived: CreationOptional<boolean>
  declare metadata: CreationOptional<string | null>
}

const SubscriptionPlanModelInit = (sequelize: Sequelize) => {
  SubscriptionPlan.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
      },
      code: {
        type: DataTypes.STRING
      },
      name: {
        type: DataTypes.STRING
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      interval: {
        type: DataTypes.STRING,
        defaultValue: 'month'
      },
      intervalCount: {
        type: DataTypes.INTEGER,
        defaultValue: 1
      },
      price: {
        type: DataTypes.FLOAT
      },
      currency: {
        type: DataTypes.STRING,
        defaultValue: 'EUR'
      },
      trialDays: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      bottlesPerCycle: {
        type: DataTypes.INTEGER,
        defaultValue: 6
      },
      includedUsage: {
        type: DataTypes.INTEGER,
        defaultValue: 0
      },
      overagePrice: {
        type: DataTypes.FLOAT,
        defaultValue: 0
      },
      isPublic: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
      },
      isArchived: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
      },
      metadata: {
        type: DataTypes.TEXT,
        allowNull: true
      }
    },
    {
      tableName: 'SubscriptionPlans',
      sequelize
    }
  )
}

export { SubscriptionPlan as SubscriptionPlanModel, SubscriptionPlanModelInit }
