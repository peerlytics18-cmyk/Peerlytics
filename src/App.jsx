import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import FirebaseGate from './components/FirebaseGate';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { FlagsProvider } from './flags/FlagsProvider';
import ProtectedRoute from './components/ProtectedRoute';
import GuestRoute from './components/GuestRoute';
import Login from './components/Login';
import Signup from './components/Signup';
import ForgotPassword from './components/ForgotPassword';
import EmailAction from './components/EmailAction';
import JoinLink from './components/JoinLink';
import RegisterInstitution from './components/RegisterInstitution';
import PrivacyNotice from './components/PrivacyNotice';
import AboutPage from './components/AboutPage';
import PeerlyticsDashboard from './components/peerlytics-app';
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
        </BrowserRouter>
      </AuthProvider>
      </FlagsProvider>
      </FirebaseGate>
    </ErrorBoundary>
    <VersionFooter />
    </>
  );
}
