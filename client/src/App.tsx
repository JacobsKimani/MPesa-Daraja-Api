/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.tsx';
import { ThemeProvider } from './components/ThemeProvider.tsx';
import { AccessManagementPage } from './pages/AccessManagementPage.tsx';
import { B2cDisbursementPage } from './pages/B2cDisbursementPage.tsx';
import { BillManagerPage } from './pages/BillManagerPage.tsx';
import { C2bHakikishaPage } from './pages/C2bHakikishaPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { ReconciliationPage } from './pages/ReconciliationPage.tsx';
import { ReversalsPage } from './pages/ReversalsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { StkPushPage } from './pages/StkPushPage.tsx';
import { useAppStore } from './store/useAppStore.ts';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: ReactNode }) {
  const token = useAppStore((s) => s.token);
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <OverviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/stk-push"
              element={
                <ProtectedRoute>
                  <StkPushPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/c2b"
              element={
                <ProtectedRoute>
                  <C2bHakikishaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/b2c"
              element={
                <ProtectedRoute>
                  <B2cDisbursementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reconciliation"
              element={
                <ProtectedRoute>
                  <ReconciliationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reversals"
              element={
                <ProtectedRoute>
                  <ReversalsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/bill-manager"
              element={
                <ProtectedRoute>
                  <BillManagerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/access"
              element={
                <ProtectedRoute>
                  <AccessManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
