import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Logo from './Logo';
import AuthAlert from './AuthAlert';
import AuthThemeToggle from './AuthThemeToggle';
import GoogleSignInButton from './GoogleSignInButton';
import { signIn } from '../firebase/authService';
import { useAuth } from '../context/AuthContext';
import { mapAuthError } from '../utils/authErrors';
import {
  authPageStyle,
  authCardStyle,
  authInputStyle,
  authBtnStyle,
  authSubtitleStyle,
  authLabelStyle,
  authLinkStyle,
} from './authStyles';
import { useThemePreference } from '../hooks/useThemePreference';
import { useCodePrompt } from './useCodePrompt';

export default function Login() {
  const navigate = useNavigate();
  const { applyProfile } = useAuth();
  const { darkMode, toggleTheme } = useThemePreference();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(() =>
    new URLSearchParams(window.location.search).get('reset') === 'done' ? 'Your password was changed. Sign in with the new one.' : ''
  );
  const [loading, setLoading] = useState(false);
  const { withCode, codePrompt } = useCodePrompt(darkMode); // PEER-45: two-step sign-in
  // PEER-42: once signed in, GuestRoute usually opens the dashboard and this screen goes away.
  // The redirect below is only for when it hasn't; a late one replaced the place someone had
  // already opened (their first tab) with the bare dashboard, so it runs at once and only here.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const sessionUser = await withCode((askCode) => signIn(email, password, askCode));
      applyProfile(sessionUser);
      if (mounted.current) navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={authPageStyle(darkMode)}>
      {codePrompt}
      <AuthThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <div style={authCardStyle(darkMode)}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '28px' }}>
          <Logo variant="banner" darkMode={darkMode} width={280} height={72} />
        </div>

        <form onSubmit={handleSubmit}>
          <label style={authLabelStyle(darkMode)}>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
            required
            disabled={loading}
            style={authInputStyle(darkMode)}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 16 }}>
            <label style={authLabelStyle(darkMode)}>Password</label>
            <Link to="/forgot-password" style={{ ...authLinkStyle, fontSize: 12.5 }}>
              Forgot password?
            </Link>
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            required
            disabled={loading}
            style={authInputStyle(darkMode)}
          />

          <AuthAlert type="error" message={error} />
          <AuthAlert type="success" message={success} />

          <button type="submit" disabled={loading} style={{ ...authBtnStyle, marginTop: 20, opacity: loading ? 0.7 : 1 }}>
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <GoogleSignInButton darkMode={darkMode} disabled={loading} onError={setError} />

        <p style={{ textAlign: 'center', color: authSubtitleStyle(darkMode).color, fontSize: 13, marginTop: 20 }}>
          No account?{' '}
          <Link to="/signup" style={authLinkStyle}>
            Create one
          </Link>
        </p>
        <p style={{ textAlign: 'center', fontSize: 12.5, marginTop: 8 }}>
          <Link to="/about" style={authLinkStyle}>About Peerlytics</Link>
          <span style={{ color: authSubtitleStyle(darkMode).color }}> · </span>
          <Link to="/privacy" style={authLinkStyle}>Privacy</Link>
        </p>
      </div>
    </div>
  );
}
