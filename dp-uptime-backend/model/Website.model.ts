import mongoose, { Schema, Document, Types } from "mongoose";

export interface IWebsite extends Document {
  url: string;
  userId: string;
  ownerEmail?: string | null;
  ticks: Types.ObjectId[];
  disabled: boolean;
  lastAlertAt?: Date | null;
  alertCooldownMinutes?: number;
  txSignature?: string | null;
}

const WebsiteSchema: Schema<IWebsite> = new Schema(
  {
    url: { type: String, required: true, trim: true },
    userId: { type: String, required: true, index: true },
    ownerEmail: { type: String, default: null },
    ticks: [{ type: Schema.Types.ObjectId, ref: "WebsiteTick" }],
    disabled: { type: Boolean, default: false },
    lastAlertAt: { type: Date, default: null },
    alertCooldownMinutes: { type: Number, default: 15 },
    txSignature: { type: String, default: null, index: { unique: true, sparse: true } },
  },
  { timestamps: true }
);

// Compound index for efficient user + url lookups
WebsiteSchema.index({ userId: 1, url: 1 });

export const Website =
  mongoose.models.Website ?? mongoose.model<IWebsite>("Website", WebsiteSchema);

export default Website;
