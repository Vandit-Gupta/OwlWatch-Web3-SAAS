/**
 * ValidatorContext — Centralized validator state management.
 * Handles registration, lookup, monitoring state, and pending payouts.
 * Uses the Phantom wallet context as the source of truth for the public key.
 */
import React, { createContext, useContext, useMemo, useState, useCallback } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useUI } from "./ui";
import { apiFetch, getApiUrl } from "./api";

const LAMPORTS_PER_SOL = 1_000_000_000;

export interface IValidator {
  _id?: string;
  publicKey: string;
  location: string;
  ip: string;
  pendingPayouts: number;
  isOnline: boolean;
  sessionToken?: string;
}

interface ValidatorContextValue {
  validator: IValidator | null;
  loading: boolean;
  error: string | null;
  pendingPayoutsSol: number | null;
  setValidator: (v: IValidator | null) => void;
  checkValidatorByPublicKey: (publicKey: string) => Promise<IValidator | null>;
  registerValidator: (payload: { publicKey: string; location: string; ip: string }) => Promise<IValidator | null>;
}

const ValidatorContext = createContext<ValidatorContextValue | undefined>(undefined);

export const ValidatorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { getToken } = useAuth();
  const { withLoading, notify } = useUI();

  const [validator, setValidatorState] = useState<IValidator | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setValidator = useCallback((v: IValidator | null) => {
    setValidatorState(v);
    setError(null);
  }, []);

  const checkValidatorByPublicKey = useCallback(async (publicKey: string): Promise<IValidator | null> => {
    if (!publicKey) return null;
    setLoading(true);
    setError(null);

    try {
      let token: string | null = null;
      try { token = await getToken(); } catch { token = null; }

      const url = getApiUrl(`/validator?publicKey=${encodeURIComponent(publicKey)}`);
      const { status, data, error: err } = await apiFetch<{ validator: IValidator }>(url, { method: "GET" }, token);

      if (status === 200 && data?.validator) {
        setValidatorState(data.validator);
        return data.validator;
      }

      setValidatorState(null);
      if (status !== 404) {
        setError(err?.error ?? err?.message ?? `Lookup failed (${status})`);
      }
      return null;
    } catch (e: any) {
      setError(e?.message ?? String(e));
      setValidatorState(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const registerValidator = useCallback(async (payload: { publicKey: string; location: string; ip: string }): Promise<IValidator | null> => {
    return withLoading<IValidator | null>(async () => {
      try {
        let token: string | null = null;
        try { token = await getToken(); } catch { token = null; }

        if (!token) {
          notify.error("Authentication required. Please sign in.");
          return null;
        }

        const url = getApiUrl("/create-validator");
        const { status, data, error: err } = await apiFetch<{ validator?: IValidator; validatorId?: string }>(
          url,
          { method: "POST", body: JSON.stringify(payload) },
          token
        );

        if (status === 201 || status === 200) {
          // After successful creation, fetch the full validator record
          const created = await checkValidatorByPublicKey(payload.publicKey);
          if (created) {
            notify.success("Validator registered successfully");
            return created;
          }
          notify.success("Validator registered");
          return null;
        }

        if (status === 409) {
          // Already exists — fetch the existing record
          const existing = await checkValidatorByPublicKey(payload.publicKey);
          if (existing) {
            notify.info("Validator already registered");
            return existing;
          }
        }

        notify.error(err?.error ?? err?.message ?? `Registration failed (${status})`);
        return null;
      } catch (e: any) {
        notify.error(e?.message ?? "Registration failed");
        return null;
      }
    });
  }, [getToken, withLoading, notify, checkValidatorByPublicKey]);

  const pendingPayoutsSol = useMemo(() => {
    if (!validator) return null;
    const lamports = Number(validator.pendingPayouts ?? 0);
    if (Number.isNaN(lamports) || lamports <= 0) return 0;
    return lamports / LAMPORTS_PER_SOL;
  }, [validator]);

  const value = useMemo<ValidatorContextValue>(() => ({
    validator,
    loading,
    error,
    pendingPayoutsSol,
    setValidator,
    checkValidatorByPublicKey,
    registerValidator,
  }), [validator, loading, error, pendingPayoutsSol, setValidator, checkValidatorByPublicKey, registerValidator]);

  return <ValidatorContext.Provider value={value}>{children}</ValidatorContext.Provider>;
};

export const useValidator = (): ValidatorContextValue => {
  const ctx = useContext(ValidatorContext);
  if (!ctx) throw new Error("useValidator must be used within ValidatorProvider");
  return ctx;
};
