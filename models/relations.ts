import { type Sequelize } from 'sequelize'
import { AddressModel } from './address'
import { BasketModel } from './basket'
import { BasketItemModel } from './basketitem'
import { ChallengeModel } from './challenge'
import { ChallengeDependencyModel } from './challengeDependency'
import { CardModel } from './card'
import { ComplaintModel } from './complaint'
import { FeedbackModel } from './feedback'
import { HintModel } from './hint'
import { ImageCaptchaModel } from './imageCaptcha'
import { MemoryModel } from './memory'
import { PrivacyRequestModel } from './privacyRequests'
import { ProductModel } from './product'
import { QuantityModel } from './quantity'
import { RecycleModel } from './recycle'
import { SecurityAnswerModel } from './securityAnswer'
import { SecurityQuestionModel } from './securityQuestion'
import { UserModel } from './user'

import { WalletModel } from './wallet'
import { InvoiceModel } from './invoice'
import { InvoiceLineModel } from './invoiceLine'
import { PaymentAttemptModel } from './paymentAttempt'
import { RetentionOfferModel } from './retentionOffer'
import { SubscriptionModel } from './subscription'
import { SubscriptionPlanModel } from './subscriptionPlan'
import { UsageRecordModel } from './usageRecord'
import { makeKeyNonUpdatable } from '../lib/noUpdate'

const relationsInit = (_sequelize: Sequelize) => {
  AddressModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  BasketModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })
  BasketModel.belongsToMany(ProductModel, {
    through: BasketItemModel,
    as: 'Products',
    foreignKey: {
      name: 'BasketId'
    }
  })
  makeKeyNonUpdatable(BasketItemModel, 'BasketId')

  CardModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  ComplaintModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  FeedbackModel.belongsTo(UserModel, {
    foreignKey: {
      name: 'UserId'
    }
  }) // no FK constraint to allow anonymous feedback posts

  ImageCaptchaModel.belongsTo(UserModel, {
    foreignKey: {
      name: 'UserId'
    }
  })

  MemoryModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  PrivacyRequestModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  ProductModel.belongsToMany(BasketModel, {
    through: BasketItemModel,
    foreignKey: {
      name: 'ProductId'
    }
  })
  makeKeyNonUpdatable(BasketItemModel, 'ProductId')

  QuantityModel.belongsTo(ProductModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'ProductId'
    }
  })

  RecycleModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })
  RecycleModel.belongsTo(AddressModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'AddressId'
    }
  })

  SecurityAnswerModel.belongsTo(UserModel, {
    foreignKey: {
      name: 'UserId'
    }
  })
  SecurityAnswerModel.belongsTo(SecurityQuestionModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'SecurityQuestionId'
    }
  })

  WalletModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })

  SubscriptionModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })
  SubscriptionModel.belongsTo(SubscriptionPlanModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'SubscriptionPlanId'
    }
  })
  SubscriptionPlanModel.hasMany(SubscriptionModel, {
    foreignKey: {
      name: 'SubscriptionPlanId'
    }
  })
  InvoiceModel.belongsTo(UserModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'UserId'
    }
  })
  InvoiceModel.belongsTo(SubscriptionModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'SubscriptionId'
    }
  })
  SubscriptionModel.hasMany(InvoiceModel, {
    foreignKey: {
      name: 'SubscriptionId'
    }
  })
  InvoiceLineModel.belongsTo(InvoiceModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'InvoiceId'
    }
  })
  InvoiceModel.hasMany(InvoiceLineModel, {
    foreignKey: {
      name: 'InvoiceId'
    }
  })
  PaymentAttemptModel.belongsTo(InvoiceModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'InvoiceId'
    }
  })
  InvoiceModel.hasMany(PaymentAttemptModel, {
    foreignKey: {
      name: 'InvoiceId'
    }
  })
  RetentionOfferModel.belongsTo(SubscriptionModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'SubscriptionId'
    }
  })
  SubscriptionModel.hasMany(RetentionOfferModel, {
    foreignKey: {
      name: 'SubscriptionId'
    }
  })
  UsageRecordModel.belongsTo(SubscriptionModel, {
    constraints: true,
    foreignKeyConstraint: true,
    foreignKey: {
      name: 'SubscriptionId'
    }
  })
  SubscriptionModel.hasMany(UsageRecordModel, {
    foreignKey: {
      name: 'SubscriptionId'
    }
  })

  ChallengeModel.hasMany(ChallengeDependencyModel)
  ChallengeDependencyModel.belongsTo(ChallengeModel)

  ChallengeModel.hasMany(HintModel)
  HintModel.belongsTo(ChallengeModel)
}

export { relationsInit }
