import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { BrowserRouter } from "react-router-dom";
import { ClerkProvider } from "@clerk/clerk-react";
import { PhantomWalletProvider } from "./context/PhantomWalletContext";
import AppProviders from "./context";

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
if (!PUBLISHABLE_KEY) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY environment variable");
}

/**
 * Provider order:
 * ClerkProvider (auth) → PhantomWalletProvider (wallet) → AppProviders (UI, theme, validator, monitoring) → BrowserRouter → App
 * 
 * MonitoringContext lives inside AppProviders and uses usePhantom(),
 * so PhantomWalletProvider MUST wrap AppProviders.
 */
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/">
      <PhantomWalletProvider>
        <AppProviders>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AppProviders>
      </PhantomWalletProvider>
    </ClerkProvider>
  </StrictMode>
);
