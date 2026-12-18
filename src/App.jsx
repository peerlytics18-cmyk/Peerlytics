import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import FirebaseGate from './components/FirebaseGate';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { FlagsProvider } from './flags/FlagsProvider';
import ProtectedRoute from './components/ProtectedRoute';
import GuestRoute from './components/GuestRoute';
import Login from './components/Login';
// PEER-56: only the sign-in page is in the first download; the dashboard and the other pages
// load when they are opened.
const Signup = lazy(() => import('./components/Signup'));
const ForgotPassword = lazy(() => import('./components/ForgotPassword'));
const EmailAction = lazy(() => import('./components/EmailAction'));
const JoinLink = lazy(() => import('./components/JoinLink'));
const RegisterInstitution = lazy(() => import('./components/RegisterInstitution'));
const PrivacyNotice = lazy(() => import('./components/PrivacyNotice'));
const AboutPage = lazy(() => import('./components/AboutPage'));
const PeerlyticsDashboard = lazy(() => import('./components/peerlytics-app'));

function PageLoading() {
  return <div role="status" style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', color: '#5f6f66', fontSize: 14 }}>Loading…</div>;
}
import VersionFooter from './components/VersionFooter';
import { healthCheck } from './api';
import { wakeApi } from './api/wake';

export default function App() {
  // PEER-43: start the API (it may be asleep) while the page loads.
  useEffect(() => { wakeApi(healthCheck); }, []);
  return (
    <>
    <ErrorBoundary>
      <FirebaseGate>
      <FlagsProvider>
      <AuthProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
            <Route path="/signup" element={<GuestRoute><Signup /></GuestRoute>} />
            <Route path="/forgot-password" element={<GuestRoute><ForgotPassword /></GuestRoute>} />
            {/* Not behind GuestRoute: email links (reset, verify) must work even when signed in. */}
            <Route path="/reset-password" element={<EmailAction />} />
            <Route path="/join/:code" element={<JoinLink />} />
            <Route path="/register-institution" element={<RegisterInstitution />} />
            <Route path="/privacy" element={<PrivacyNotice />} />
            <Route path="/about" element={<AboutPage />} />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <PeerlyticsDashboard />
                </ProtectedRoute>
              }
            />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
      </FlagsProvider>
      </FirebaseGate>
    </ErrorBoundary>
    <VersionFooter />
    </>
  );
}
