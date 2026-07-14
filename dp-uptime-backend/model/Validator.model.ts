import mongoose, { Schema, Document, Types } from "mongoose";

export interface IValidator extends Document {
  publicKey: string;
  location: string;
  ip: string;
  pendingPayouts: number;
  ticks: Types.ObjectId[];
  sessionToken: string;
  isOnline: boolean;
}

const ValidatorSchema: Schema<IValidator> = new Schema({
  publicKey: { type: String, required: true, unique: true, index: true },
  location: { type: String, required: true },
  ip: { type: String, required: true },
  pendingPayouts: { type: Number, default: 0 },
  ticks: [{ type: Schema.Types.ObjectId, ref: "WebsiteTick" }],
  sessionToken: { type: String, default: "" },
  isOnline: { type: Boolean, default: false },
}, { timestamps: true });

export default mongoose.models.Validator ?? mongoose.model<IValidator>("Validator", ValidatorSchema);
