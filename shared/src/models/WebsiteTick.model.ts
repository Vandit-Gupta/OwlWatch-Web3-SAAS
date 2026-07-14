import mongoose, { Schema, Document, Types, Connection } from 'mongoose';
import type { IWebsiteTickBase, WebsiteStatus } from '../types.js';

export interface IWebsiteTick extends Document, IWebsiteTickBase {
  websiteId: Types.ObjectId;
  validatorId: Types.ObjectId;
}

export const WebsiteTickSchema: Schema<IWebsiteTick> = new Schema({
  websiteId: { type: Schema.Types.ObjectId, ref: 'Website', required: true, index: true },
  validatorId: { type: Schema.Types.ObjectId, ref: 'Validator', required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['Good', 'Bad'], required: true },
  latency: { type: Number, required: true },
});

// Index for efficient time-range queries by validator
WebsiteTickSchema.index({ validatorId: 1, createdAt: -1 });
WebsiteTickSchema.index({ websiteId: 1, createdAt: -1 });

export function getWebsiteTickModel(conn?: Connection) {
  const connection = conn || mongoose.connection;
  if (connection.models.WebsiteTick) return connection.models.WebsiteTick;
  return connection.model<IWebsiteTick>('WebsiteTick', WebsiteTickSchema);
}
