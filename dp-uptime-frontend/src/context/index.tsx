/**
 * AppProviders — Root context wrapper.
 * Order: UIProvider → ThemeProvider → ValidatorProvider → MonitoringProvider
 * MonitoringProvider depends on PhantomWalletContext (which is outside this tree in main.tsx)
 */
import React from "react";
import { UIProvider } from "./ui";
import { ValidatorProvider } from "./validator";
import { MonitoringProvider } from "./MonitoringContext";
import { ThemeProvider } from "../hooks/ThemeContext";

export const AppProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <UIProvider>
      <ThemeProvider>
        <ValidatorProvider>
          <MonitoringProvider>
            {children}
          </MonitoringProvider>
        </ValidatorProvider>
      </ThemeProvider>
    </UIProvider>
  );
};

AppProviders.displayName = "AppProviders";
export default AppProviders;
