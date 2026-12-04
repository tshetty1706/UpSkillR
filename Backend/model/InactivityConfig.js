const mongoose = require('mongoose');

const inactivityConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true
    },
    months: {
      type: Number,
      min: 0,
      max: 12,
      default: 0
    },
    days: {
      type: Number,
      min: 0,
      max: 365,
      default: 30
    },
    updatedBy: {
      type: String,
      default: 'Administrator'
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('InactivityConfig', inactivityConfigSchema, 'inactivity_config');
