
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Login failed');

      localStorage.setItem('krikbuzz_token', data.token);
      localStorage.setItem('krikbuzz_user', JSON.stringify(data.user));
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-layout">

        <section className="auth-card">
          <div className="auth-logo">
            <span className="brand-icon">K</span>
            <h2>KRIK<span className="accent">BUZZ</span></h2>
          </div>

          <p className="auth-tagline">EVERY BALL. EVERY MOMENT.</p>

          <h1>Welcome Back!</h1>
          <p className="auth-description">
            Your cricket experience starts here.
            Login to catch every moment.
          </p>

          <form onSubmit={handleLogin}>
            <label>Email Address</label>
            <input
              type="email"
              placeholder="Enter your email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />

            <label>Password</label>
            <input
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />

            {error && <p className="auth-error">{error}</p>}

            <button type="submit" disabled={loading}>
              {loading ? 'Logging in...' : 'Login to Krikbuzz →'}
            </button>
          </form>

          <p className="auth-switch">
            Don't have an account? <Link to="/signup">Sign Up</Link>
          </p>
        </section>

        <section className="auth-visual">
          <div className="visual-top">
            <span className="visual-live"><i /> LIVE CRICKET EXPERIENCE</span>
            <span className="visual-ball">🏏</span>
          </div>

          <div className="visual-content">
            <p>MORE THAN JUST A GAME</p>
            <h1>Feel the<br /><span>Game.</span><br />Live the Moment.</h1>
            <p className="visual-description">
              Follow every delivery. Celebrate every boundary.
              Be part of the cricket community.
            </p>
          </div>

          <div className="visual-bottom">
            <div><strong>01</strong><span>LIVE SCORES</span></div>
            <div><strong>02</strong><span>FAN PREDICTIONS</span></div>
            <div><strong>03</strong><span>CRICKET COMMUNITY</span></div>
          </div>
        </section>

      </div>
    </main>
  );
}
