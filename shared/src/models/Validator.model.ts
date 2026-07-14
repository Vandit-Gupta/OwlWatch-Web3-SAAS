import mongoose, { Schema, Document, Types, Connection } from 'mongoose';
import type { IValidatorBase } from '../types.js';

export interface IValidator extends Document, IValidatorBase {
  ticks: Types.ObjectId[];
}

export const ValidatorSchema: Schema<IValidator> = new Schema({
  publicKey: { type: String, required: true, unique: true, index: true },
  location: { type: String, required: true },
  ip: { type: String, required: true },
  pendingPayouts: { type: Number, default: 0 },
  ticks: [{ type: Schema.Types.ObjectId, ref: 'WebsiteTick' }],
  sessionToken: { type: String, default: '' },
  isOnline: { type: Boolean, default: false },
}, { timestamps: true });

/**
 * Get or create the Validator model on a given connection.
 * This allows Hub and Backend to each register the model independently.
 */
export function getValidatorModel(conn?: Connection) {
  const connection = conn || mongoose.connection;
  if (connection.models.Validator) return connection.models.Validator;
  return connection.model<IValidator>('Validator', ValidatorSchema);
}
