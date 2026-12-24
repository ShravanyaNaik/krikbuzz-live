
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function Signup() {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSignup(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Signup failed');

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

          <h1>Join the Game!</h1>
          <p className="auth-description">
            Create your account and become part of the Krikbuzz community.
          </p>

          <form onSubmit={handleSignup}>
            <label>Full Name</label>
            <input
              type="text"
              placeholder="Enter your name"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />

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
              placeholder="Minimum 8 characters"
              minLength={8}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />

            {error && <p className="auth-error">{error}</p>}

            <button type="submit" disabled={loading}>
              {loading ? 'Creating Account...' : 'Create My Account →'}
            </button>
          </form>

          <p className="auth-switch">
            Already have an account? <Link to="/login">Login</Link>
          </p>
        </section>

        <section className="auth-visual">
          <div className="visual-top">
            <span className="visual-live"><i /> LIVE CRICKET EXPERIENCE</span>
            <span className="visual-ball">🏏</span>
          </div>

          <div className="visual-content">
            <p>YOUR GAME. YOUR COMMUNITY.</p>
            <h1>Be Part<br /><span>Of Every</span><br />Moment.</h1>
            <p className="visual-description">
              Predict the action, connect with fans and
              experience cricket like never before.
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
