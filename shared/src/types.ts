/**
 * WebSocket message types exchanged between Hub <-> Validators
 */

export interface SignupIncomingMessage {
  ip: string;
  publicKey: string;
  signedMessage: string;
  callbackId: string;
}

export interface ValidateIncomingMessage {
  callbackId: string;
  signedMessage: string;
  status: 'Good' | 'Bad';
  latency: number;
  websiteId: string;
  validatorId: string;
  sessionToken?: string;
}

export interface SignupOutgoingMessage {
  validatorId: string;
  callbackId: string;
}

export interface ValidateOutgoingMessage {
  url: string;
  callbackId: string;
  websiteId: string;
}

export type IncomingMessage =
  | { type: 'signup'; data: SignupIncomingMessage }
  | { type: 'validate'; data: ValidateIncomingMessage }
  | { type: 'resume'; data: { publicKey?: string; validatorId?: string; sessionToken?: string; tabId?: string } }
  | { type: 'subscribe_earnings'; data: { publicKey: string; sessionToken?: string; tabId?: string } }
  | { type: 'ping'; data: { ts: number } };

export type OutgoingMessage =
  | { type: 'signup'; data: SignupOutgoingMessage }
  | { type: 'validate'; data: ValidateOutgoingMessage }
  | { type: 'subscribed'; data: { ok: boolean; validatorId?: string; error?: string; message?: string } }
  | { type: 'earning'; data: { time: number; value: number; pendingPayouts?: number | null } }
  | { type: 'duplicate_detected'; data: { message: string; incomingTabId?: string } }
  | { type: 'resume'; data: { ok: boolean; validatorId?: string } }
  | { type: 'pong'; data: { ts: number } };

/**
 * Database model interfaces
 */
export type WebsiteStatus = 'Good' | 'Bad';

export interface IValidatorBase {
  publicKey: string;
  location: string;
  ip: string;
  pendingPayouts: number;
  sessionToken: string;
  isOnline: boolean;
}

export interface IWebsiteBase {
  url: string;
  userId: string;
  ownerEmail?: string | null;
  disabled: boolean;
  lastAlertAt?: Date | null;
  alertCooldownMinutes?: number;
  txSignature?: string | null;
}

export interface IWebsiteTickBase {
  status: WebsiteStatus;
  latency: number;
  createdAt: Date;
}
