
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Radio,
  Trophy,
  MessageCircle,
  Sparkles,
  Wifi,
  Lock,
  Target,
  LogOut
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function Dashboard() {
  const navigate = useNavigate();

  // SCOREBOARD
  const [score, setScore] = useState({
    innings: 1,
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0
  });

  const [balls, setBalls] = useState([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');

  // PREDICTIONS
  const [predictionStatus, setPredictionStatus] = useState(null);
  const [selectedBucket, setSelectedBucket] = useState('');
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState('');

  // LEADERBOARD
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardError, setLeaderboardError] = useState('');

  // FAN CHAT
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // LIVE COMMENTARY
  const [commentary, setCommentary] = useState([]);

  // ASK THE MATCH
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState('');

  const user = JSON.parse(
    localStorage.getItem('krikbuzz_user') || 'null'
  );

  const token = localStorage.getItem('krikbuzz_token');

  const authHeaders = {
    Authorization: `Bearer ${token}`
  };

  // LOGOUT
  function logout() {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');
    navigate('/login');
  }

  // LOAD PREDICTION STATUS
  async function loadPredictionStatus() {
    try {
      const response = await fetch(
        `${API}/api/matches/demo/predictions/status`,
        { headers: authHeaders }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Could not load predictions.');
      }

      setPredictionStatus(data);
      setPredictionError('');
    } catch (e) {
      setPredictionError(e.message);
    }
  }

  // LOAD LEADERBOARD
  async function loadLeaderboard() {
    try {
      const response = await fetch(`${API}/api/leaderboard`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error('Could not load leaderboard.');
      }

      setLeaderboard(data.leaderboard || []);
      setLeaderboardError('');
    } catch (e) {
      setLeaderboardError(e.message);
    }
  }

  // LOAD CHAT
  async function loadChat() {
    try {
      const response = await fetch(
        `${API}/api/matches/demo/chat`,
        { headers: authHeaders }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to load chat.');
      }

      setChatMessages(data.messages || []);
      setChatError('');
    } catch (e) {
      setChatError(e.message);
    }
  }

  // LIVE SCOREBOARD AND WEBSOCKET
  useEffect(() => {
    let socket;
    let reconnectTimer;
    let stopped = false;
    let lastSeq = 0;

    function connectSocket() {
      if (stopped) return;

      socket = new WebSocket(
        `${API.replace('http', 'ws')}/ws?matchId=demo&since=${lastSeq}`
      );

      socket.onopen = () => {
        setConnected(true);
        setError('');
      };

      socket.onmessage = event => {
        try {
          const message = JSON.parse(event.data);

          // REPLAY MISSED BALLS AFTER RECONNECTION
if (message.type === 'history') {
  const replayedBalls = Array.isArray(message.balls)
    ? message.balls
    : [];

  if (replayedBalls.length > 0) {
    const latestBall = replayedBalls.reduce(
      (latest, ball) =>
        ball.seq > latest.seq ? ball : latest,
      replayedBalls[0]
    );

    lastSeq = Math.max(lastSeq, latestBall.seq);

    setScore(latestBall.score);

    setBalls(previous => {
      const merged = new Map(
        previous.map(ball => [ball.seq, ball])
      );

      replayedBalls.forEach(ball => {
        merged.set(ball.seq, ball);
      });

      return [...merged.values()]
        .sort((a, b) => b.seq - a.seq)
        .slice(0, 20);
    });
  }

  return;
}
          // LIVE COMMENTARY
          // LIVE COMMENTARY
if (message.type === 'commentary') {
  setCommentary(previous => {
    const exists = previous.some(
      item => item.seq === message.seq
    );

    if (exists) {
      return previous.map(item =>
        item.seq === message.seq
          ? { ...item, text: message.commentary }
          : item
      );
    }

    return [
      {
        seq: message.seq,
        text: message.commentary
      },
      ...previous
    ].slice(0, 10);
  });

  return;
}

          // LIVE CHAT
          if (message.type === 'chat') {
            setChatMessages(previous => {
              if (previous.some(item => item.id === message.message.id)) {
                return previous;
              }

              return [...previous, message.message].slice(-50);
            });

            return;
          }

          // LIVE BALL
          if (message.type !== 'ball') return;
          if (message.seq <= lastSeq) return;

          lastSeq = message.seq;

          setScore(message.score);

          setBalls(previous =>
            [message, ...previous].slice(0, 20)
          );
        } catch (e) {
          console.error('WebSocket message error:', e);
        }
      };

      socket.onclose = () => {
        setConnected(false);

        if (!stopped) {
          setError('Connection lost. Reconnecting...');
          reconnectTimer = setTimeout(connectSocket, 3000);
        }
      };

      socket.onerror = () => {
        setError('Live connection interrupted. Reconnecting...');
      };
    }

    async function startConnection() {
      try {
        const response = await fetch(
          `${API}/api/matches/demo/balls?since=0`
        );

        if (!response.ok) {
          throw new Error('Could not load match data.');
        }

        const data = await response.json();

        if (stopped) return;

        const allBalls = data.balls || [];

        const latestBall = allBalls.reduce(
          (latest, ball) =>
            ball.seq > latest.seq ? ball : latest,
          { seq: 0 }
        );

        lastSeq = latestBall.seq;

        setBalls(
          [...allBalls]
            .sort((a, b) => b.seq - a.seq)
            .slice(0, 20)
        );

        if (latestBall.seq > 0) {
          setScore(latestBall.score);
        }

        connectSocket();
      } catch (e) {
        setError(e.message);

        if (!stopped) {
          reconnectTimer = setTimeout(startConnection, 3000);
        }
      }
    }

    startConnection();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimer);

      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, []);

  // PREDICTION AND LEADERBOARD AUTO REFRESH
  useEffect(() => {
    loadPredictionStatus();
    loadLeaderboard();

    const predictionTimer = setInterval(
      loadPredictionStatus,
      5000
    );

    const leaderboardTimer = setInterval(
      loadLeaderboard,
      5000
    );

    return () => {
      clearInterval(predictionTimer);
      clearInterval(leaderboardTimer);
    };
  }, []);

  // RESET PREDICTION SELECTION WHEN TARGET OVER CHANGES
  useEffect(() => {
    setSelectedBucket('');
    setPredictionError('');
  }, [
    predictionStatus?.targetInnings,
    predictionStatus?.targetOver
  ]);

  // LOAD CHAT
  useEffect(() => {
    loadChat();
  }, []);

  // SEND CHAT MESSAGE
  async function sendChatMessage(e) {
    e.preventDefault();

    if (!chatInput.trim()) return;

    setChatLoading(true);
    setChatError('');

    try {
      const response = await fetch(
        `${API}/api/matches/demo/chat`,
        {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: chatInput.trim()
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to send message.');
      }

      setChatInput('');
      await loadChat();
    } catch (e) {
      setChatError(e.message);
    } finally {
      setChatLoading(false);
    }
  }

  // ASK THE MATCH
  async function askMatch(e) {
    e.preventDefault();

    if (!question.trim()) return;

    setAskLoading(true);
    setAskError('');
    setAnswer('');

    try {
      const response = await fetch(
        `${API}/api/matches/demo/ask`,
        {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            question: question.trim()
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to get an answer.');
      }

      setAnswer(data.answer);
    } catch (e) {
      setAskError(e.message);
    } finally {
      setAskLoading(false);
    }
  }

  // SUBMIT PREDICTION
  async function submitPrediction() {
    if (!selectedBucket) {
      setPredictionError('Please select a run bucket first.');
      return;
    }

    if (
      !predictionStatus ||
      predictionStatus.locked ||
      predictionStatus.prediction
    ) {
      setPredictionError('Predictions are closed for this over.');
      return;
    }

    setPredictionLoading(true);
    setPredictionError('');

    try {
      const response = await fetch(
        `${API}/api/matches/demo/predictions`,
        {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            bucketId: selectedBucket
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Prediction failed.');
      }

      await loadPredictionStatus();
      await loadLeaderboard();
    } catch (e) {
      setPredictionError(e.message);
      await loadPredictionStatus();
    } finally {
      setPredictionLoading(false);
    }
  }

  const predictionLocked = Boolean(
    predictionStatus?.prediction
  );

  // DASHBOARD UI
  return (
    <main className="page">

      {/* HEADER */}
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">K</span>
          <span>
            KRIK<span className="accent">BUZZ</span>
          </span>
        </div>

        <div className="live-pill">
          <span className="pulse" /> LIVE MATCH CENTRE
        </div>

        <button
  className="logout-button"
  onClick={logout}
  type="button"
  aria-label="Logout from Krikbuzz Live"
>
  <LogOut size={16} />
  <span>Logout</span>
</button>
      </header>

      {/* HERO */}
      <section className="hero">
        <div className="eyebrow">
          <Radio size={14} /> ALWAYS ON CRICKET
        </div>

        <h1>
          Every ball.<br />
          <span>Every moment.</span>
        </h1>

        <p>
          Follow the action as it happens. Live scores,
          ball-by-ball updates and fan-powered insights.
        </p>

        {user && <p>Welcome, {user.name}!</p>}
      </section>

      {/* LIVE SCOREBOARD */}
      <section className="match-card">
        <div className="match-head">
          <div>
            <span className="live-label">
              <i /> LIVE
            </span>

            <span className="match-name">
              {' '}DEMO MATCH · INNINGS {score.innings || 1}
            </span>
          </div>

          <div className="connection">
            <Wifi size={14} />
            {connected ? 'Connected' : 'Connecting'}
          </div>
        </div>

        <div className="teams">
          <div className="team">
            <div className="team-flag">🏏</div>

            <div>
              <strong>IND</strong>
              <small>India</small>
            </div>
          </div>

          <div className="score-block">
            <div className="score">
              {score.runs}
              <span>/{score.wickets}</span>
            </div>

            <div className="overs">
              OVERS {score.overs}
            </div>
          </div>

          <div className="team team-right">
            <div>
              <strong>NZ</strong>
              <small>New Zealand</small>
            </div>

            <div className="team-flag">🏏</div>
          </div>
        </div>

        <div className="stats">
          <div>
            <small>RUN RATE</small>
            <strong>
              {Number(score.runRate || 0).toFixed(2)}
            </strong>
          </div>

          <div>
            <small>PARTNERSHIP</small>
            <strong>{score.partnership ?? 0} runs</strong>
          </div>

          <div>
            <small>REQUIRED RUN RATE</small>
            <strong>
              {score.requiredRunRate == null
                ? '—'
                : Number(score.requiredRunRate).toFixed(2)}
            </strong>
          </div>
        </div>
      </section>

      {/* BALL BY BALL */}
      <section className="feed-section">
        <div className="section-title">
          <div>
            <Activity size={18} />
            <h2>Ball by ball</h2>
          </div>

          <span className="subtle">LATEST FIRST</span>
        </div>

        {error && <div className="notice">{error}</div>}

        {balls.length === 0 ? (
          <div className="empty">
            Waiting for the first delivery…
          </div>
        ) : (
          <div className="feed">
            {balls.map(ball => (
              <div className="ball-row" key={ball.seq}>
                <span className="ball-over">
                  {ball.over}.{ball.ballInOver || '•'}
                </span>

                <span
                  className={`ball-result ${
                    ball.wicket
                      ? 'wicket'
                      : ball.runs === 4 || ball.runs === 6
                      ? 'boundary'
                      : ''
                  }`}
                >
                  {ball.label}
                </span>

                <span className="ball-detail">
                  {ball.wicket
                    ? 'Wicket!'
                    : `${ball.runs} run${ball.runs === 1 ? '' : 's'}`}
                </span>

                <strong className="ball-total">
                  {ball.score.runs}/{ball.score.wickets}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* LIVE COMMENTARY */}
      <section className="commentary-panel">
        <div className="section-title">
          <div>
            <Sparkles size={19} />
            <h2>Live Commentary</h2>
          </div>

          <span className="subtle">BALL BY BALL</span>
        </div>

        <div className="commentary-list">
          {commentary.length === 0 ? (
            <p className="commentary-empty">
              Waiting for the next delivery...
            </p>
          ) : (
            commentary.map(item => (
              <div className="commentary-item" key={item.seq}>
                <span className="commentary-seq">
                  #{item.seq}
                </span>

                <p>{item.text}</p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* PREDICTIONS */}
      <section className="prediction-panel">
        <div className="section-title">
          <div>
            <Target size={19} />
            <h2>Over Predictions</h2>
          </div>

          <span className="subtle">FAN CHALLENGE</span>
        </div>

        {predictionStatus ? (
          <>
            <div className="prediction-over">
              <div>
                <small>PREDICT THE RUNS IN</small>

                <h3>
                  Innings {predictionStatus.targetInnings || 1}
                  {' · '}
                  Over {predictionStatus.targetOver + 1}
                </h3>
              </div>

              <div className="prediction-icon">🏏</div>
            </div>

            <p className="prediction-instruction">
              How many runs do you think will be scored in this over?
            </p>

            <div className="bucket-grid">
              {predictionStatus.buckets.map(bucket => (
                <button
                  key={bucket.id}
                  type="button"
                  className={`bucket-button ${
                    selectedBucket === bucket.id ? 'selected' : ''
                  }`}
                  disabled={
                    predictionLocked ||
                    predictionStatus.locked ||
                    predictionLoading
                  }
                  onClick={() => setSelectedBucket(bucket.id)}
                >
                  {bucket.label}
                </button>
              ))}
            </div>

            {predictionLocked ? (
              <div>
                <div className="prediction-locked">
                  <Lock size={17} />
                  Prediction submitted: {predictionStatus.prediction.bucketId}
                </div>

                <p className="prediction-success">
                  🎉 Your prediction has been submitted successfully!
                </p>
              </div>
            ) : predictionStatus.locked ? (
              <p className="prediction-locked">
                <Lock size={17} />
                The prediction window is currently closed. Wait for the next available window.
              </p>
            ) : (
              <>
                <p className="prediction-success">
                  <Target size={16} />
                  Prediction window is open!
                  {` ${predictionStatus.windowSecondsRemaining} seconds remaining.`}
                </p>

                <button
                  className="prediction-submit"
                  onClick={submitPrediction}
                  disabled={!selectedBucket || predictionLoading}
                >
                  {predictionLoading
                    ? 'Submitting...'
                    : 'Submit Prediction →'}
                </button>
              </>
            )}

            {predictionError && (
              <p className="prediction-error" role="alert">
                {predictionError}
              </p>
            )}
          </>
        ) : (
          <p>Loading prediction details...</p>
        )}
      </section>

      {/* LEADERBOARD */}
      <section className="leaderboard-panel">
        <div className="section-title">
          <div>
            <Trophy size={19} />
            <h2>Fan Leaderboard</h2>
          </div>

          <span className="subtle">TOP FANS</span>
        </div>

        {leaderboardError && (
          <div className="notice">{leaderboardError}</div>
        )}

        {leaderboard.length === 0 ? (
          <div className="empty">
            No leaderboard scores yet. Be the first to predict!
          </div>
        ) : (
          <div className="leaderboard-list">
            {leaderboard.map((fan, index) => (
              <div className="leaderboard-row" key={fan.userId}>
                <span className="leader-rank">
                  {index === 0
                    ? '🥇'
                    : index === 1
                    ? '🥈'
                    : index === 2
                    ? '🥉'
                    : `#${index + 1}`}
                </span>

                <div className="leader-user">
                  <strong>{fan.name}</strong>
                  <small>{fan.predictions} predictions</small>
                </div>

                <div className="leader-points">
                  <strong>{fan.points}</strong>
                  <small>POINTS</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* FAN CHAT */}
      <section className="chat-panel">
        <div className="section-title">
          <div>
            <MessageCircle size={19} />
            <h2>Fan Chat</h2>
          </div>

          <span className="subtle">LIVE DISCUSSION</span>
        </div>

        <p className="chat-description">
          Share your thoughts and discuss every moment with other cricket fans!
        </p>

        <div className="chat-messages">
          {chatMessages.length === 0 ? (
            <div className="chat-empty">
              <MessageCircle size={30} />
              <p>No messages yet.</p>
              <span>Be the first to start the conversation!</span>
            </div>
          ) : (
            chatMessages.map(message => (
              <div className="chat-message" key={message.id}>
                <div className="chat-avatar">
                  {message.name?.charAt(0).toUpperCase() || 'F'}
                </div>

                <div className="chat-message-content">
                  <div className="chat-message-header">
                    <strong>{message.name}</strong>

                    <small>
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </small>
                  </div>

                  <p>{message.message}</p>
                </div>
              </div>
            ))
          )}
        </div>

        {chatError && (
          <p className="chat-error">{chatError}</p>
        )}

        <form className="chat-form" onSubmit={sendChatMessage}>
          <input
            type="text"
            placeholder="Type your message..."
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            maxLength={500}
            aria-label="Type your chat message"
          />

          <button
            type="submit"
            disabled={chatLoading || !chatInput.trim()}
          >
            {chatLoading ? 'Sending...' : 'Send'}
          </button>
        </form>

        <p className="chat-note">
          Keep the conversation respectful. Maximum 500 characters.
        </p>
      </section>

      {/* ASK THE MATCH */}
      <section className="ask-panel">
        <div className="section-title">
          <div>
            <Sparkles size={19} />
            <h2>Ask the Match</h2>
          </div>

          <span className="subtle">AI POWERED</span>
        </div>

        <p className="ask-description">
          Have a question about the live match? Ask our AI assistant!
        </p>

        <form className="ask-form" onSubmit={askMatch}>
          <input
            type="text"
            placeholder="e.g. What is the current score?"
            value={question}
            onChange={e => setQuestion(e.target.value)}
            maxLength={300}
            aria-label="Ask a question about the match"
          />

          <button
            type="submit"
            disabled={askLoading || !question.trim()}
          >
            {askLoading ? 'Thinking...' : 'Ask AI'}
          </button>
        </form>

        {askError && <p className="ask-error">{askError}</p>}

        {answer && (
          <div className="ask-answer">
            <strong>
              <Sparkles size={16} /> Krikbuzz AI
            </strong>

            <p>{answer}</p>
          </div>
        )}
      </section>

      {/* FOOTER */}
      <footer>
        <span>KRIKBUZZ LIVE</span>

        <span>
          <span className="pulse" /> Ball updates every few seconds
        </span>
      </footer>

    </main>
  );
}


