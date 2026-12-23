import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import bambooImage from "./bamboo.png";
import { getSavedUsername, saveUsername } from "./gameUtils";
import "./App.css";

interface LocationState {
  notice?: string;
}

const LoginPage = () => {
  const [username, setUsername] = useState(getSavedUsername);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as LocationState | null)?.notice;

  const validateAndSaveName = (): string | null => {
    const trimmed = username.trim();
    if (!trimmed) {
      setError("Please enter your name.");
      return null;
    }
    setError("");
    saveUsername(trimmed);
    return trimmed;
  };

  const handleCreateClick = () => {
    const name = validateAndSaveName();
    if (!name) return;
    navigate("/create", { state: { username: name } });
  };

  const handleJoinClick = () => {
    const name = validateAndSaveName();
    if (!name) return;
    navigate("/join", { state: { username: name } });
  };

  return (
    <div
      className="page-bg"
      style={{ backgroundImage: `url(${bambooImage})` }}
    >
      <div className="card">
        <h1 className="card-title">🐼 Panda Royale</h1>

        {notice && <div className="notice-banner">{notice}</div>}

        <label className="field-label" htmlFor="player-name">
          Your Name
        </label>
        <input
          id="player-name"
          type="text"
          className="text-input"
          placeholder="Enter your name"
          autoCapitalize="words"
          autoComplete="nickname"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            if (error) setError("");
          }}
        />

        {error && <p className="error-text">{error}</p>}

        <div className="button-row">
          <button className="btn btn-green" onClick={handleCreateClick}>
            Create Game
          </button>
          <button className="btn btn-blue" onClick={handleJoinClick}>
            Join Game
          </button>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
