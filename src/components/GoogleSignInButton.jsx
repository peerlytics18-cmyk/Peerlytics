import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signInWithGoogle } from '../firebase/authService';
import { useAuth } from '../context/AuthContext';
import { mapAuthError } from '../utils/authErrors';
import { authSecondaryBtnStyle, authSubtitleStyle } from './authStyles';
import { useCodePrompt } from './useCodePrompt';

// Google's "G" in its standard colours. Decorative: the button's text says what it does.
function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

// "Continue with Google" for Login and Signup. A first-time Google user lands on the role
// picker (ProtectedRoute) before the dashboard. Ngawang restyles this in step 1.3.
export default function GoogleSignInButton({ darkMode, disabled, onError }) {
  const navigate = useNavigate();
  const { applyProfile } = useAuth();
  const [loading, setLoading] = useState(false);
  const { withCode, codePrompt } = useCodePrompt(darkMode);

  const handleClick = async () => {
    onError?.('');
    setLoading(true);
    try {
      applyProfile(await withCode(signInWithGoogle));
      navigate('/dashboard', { replace: true });
    } catch (err) {
      onError?.(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {codePrompt}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '20px 0 12px' }}>
        <span style={{ flex: 1, height: 1, background: darkMode ? '#2a2a2a' : '#dce5e0' }} />
        <span style={{ ...authSubtitleStyle(darkMode), fontSize: 12 }}>or</span>
        <span style={{ flex: 1, height: 1, background: darkMode ? '#2a2a2a' : '#dce5e0' }} />
      </div>
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || loading}
        style={{
          ...authSecondaryBtnStyle(darkMode),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          opacity: disabled || loading ? 0.7 : 1,
        }}
      >
        <GoogleLogo />
        {loading ? 'Opening Google…' : 'Continue with Google'}
      </button>
    </>
  );
}
