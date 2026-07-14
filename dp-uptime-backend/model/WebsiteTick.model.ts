import mongoose, { Schema, Document, Types } from "mongoose";

export type WebsiteStatus = "Good" | "Bad";

export interface IWebsiteTick extends Document {
  websiteId: Types.ObjectId;
  validatorId: Types.ObjectId;
  createdAt: Date;
  status: WebsiteStatus;
  latency: number;
}

const WebsiteTickSchema: Schema<IWebsiteTick> = new Schema({
  websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
  validatorId: { type: Schema.Types.ObjectId, ref: "Validator", required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  status: { type: String, enum: ["Good", "Bad"], required: true },
  latency: { type: Number, required: true },
});

// Indexes for efficient queries
WebsiteTickSchema.index({ validatorId: 1, createdAt: -1 });
WebsiteTickSchema.index({ websiteId: 1, createdAt: -1 });

export const WebsiteTick =
  mongoose.models.WebsiteTick ?? mongoose.model<IWebsiteTick>("WebsiteTick", WebsiteTickSchema);

export default WebsiteTick;
