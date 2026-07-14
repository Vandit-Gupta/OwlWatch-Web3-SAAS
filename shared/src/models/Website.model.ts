import mongoose, { Schema, Document, Types, Connection } from 'mongoose';
import type { IWebsiteBase } from '../types.js';

export interface IWebsite extends Document, IWebsiteBase {
  ticks: Types.ObjectId[];
}

export const WebsiteSchema: Schema<IWebsite> = new Schema(
  {
    url: { type: String, required: true, trim: true },
    userId: { type: String, required: true, index: true },
    ownerEmail: { type: String, default: null },
    ticks: [{ type: Schema.Types.ObjectId, ref: 'WebsiteTick' }],
    disabled: { type: Boolean, default: false },
    lastAlertAt: { type: Date, default: null },
    alertCooldownMinutes: { type: Number, default: 15 },
    txSignature: { type: String, default: null, index: { unique: true, sparse: true } },
  },
  { timestamps: true }
);

// Compound index for efficient user+url lookups
WebsiteSchema.index({ userId: 1, url: 1 });

export function getWebsiteModel(conn?: Connection) {
  const connection = conn || mongoose.connection;
  if (connection.models.Website) return connection.models.Website;
  return connection.model<IWebsite>('Website', WebsiteSchema);
}
