import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import bambooImage from "./bamboo.png";
import {
  createGame,
  DEFAULT_ROUNDS,
  getSavedUsername,
  MAX_ROUNDS,
  MIN_ROUNDS,
} from "./gameUtils";
import "./App.css";

interface LocationState {
  username?: string;
}

const CreateGamePage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const initialName =
    (location.state as LocationState | null)?.username || getSavedUsername();

  const [playerName, setPlayerName] = useState(initialName);
  const [gameName, setGameName] = useState("");
  const [roundsInput, setRoundsInput] = useState(String(DEFAULT_ROUNDS));
  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const handleCreateGame = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPlayer = playerName.trim();
    const trimmedGame = gameName.trim();
    const parsedRounds = Number(roundsInput);

    if (!trimmedPlayer) {
      setError("Please enter your name.");
      return;
    }
    if (!trimmedGame) {
      setError("Please enter a game name.");
      return;
    }
    if (
      !Number.isInteger(parsedRounds) ||
      parsedRounds < MIN_ROUNDS ||
      parsedRounds > MAX_ROUNDS
    ) {
      setError(`Please enter a whole number of rounds (${MIN_ROUNDS}–${MAX_ROUNDS}).`);
      return;
    }

    setError("");
    setIsCreating(true);
    try {
      const gameId = await createGame(trimmedGame, parsedRounds, trimmedPlayer);
      navigate(`/scorecard/${gameId}`, {
        state: { username: trimmedPlayer, gameId },
      });
    } catch (err) {
      console.error("Error creating game:", err);
      setError("Could not create the game. Please try again.");
      setIsCreating(false);
    }
  };

  return (
    <div
      className="page-bg"
      style={{ backgroundImage: `url(${bambooImage})` }}
    >
      <div className="card">
        <h1 className="card-title">🐼 Create Game</h1>

        <form onSubmit={handleCreateGame} className="form-stack">
          <div>
            <label className="field-label" htmlFor="creator-name">
              Your Name
            </label>
            <input
              id="creator-name"
              type="text"
              className="text-input"
              placeholder="Enter your name"
              autoCapitalize="words"
              autoComplete="nickname"
              value={playerName}
              onChange={(e) => {
                setPlayerName(e.target.value);
                if (error) setError("");
              }}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="game-name">
              Game Name
            </label>
            <input
              id="game-name"
              type="text"
              className="text-input"
              placeholder="e.g. Friday Night Royale"
              autoCapitalize="words"
              value={gameName}
              onChange={(e) => {
                setGameName(e.target.value);
                if (error) setError("");
              }}
              autoFocus
            />
          </div>

          <div>
            <label className="field-label" htmlFor="rounds-count">
              Number of Rounds ({MIN_ROUNDS}–{MAX_ROUNDS})
            </label>
            <input
              id="rounds-count"
              type="number"
              inputMode="numeric"
              className="text-input"
              min={MIN_ROUNDS}
              max={MAX_ROUNDS}
              step={1}
              value={roundsInput}
              onChange={(e) => {
                setRoundsInput(e.target.value);
                if (error) setError("");
              }}
            />
          </div>

          {error && <p className="error-text">{error}</p>}

          <div className="button-row">
            <button
              type="button"
              className="btn btn-gray"
              onClick={() => navigate("/")}
              disabled={isCreating}
            >
              Back
            </button>
            <button
              type="submit"
              className="btn btn-green"
              disabled={isCreating}
            >
              {isCreating ? "Creating..." : "Start Game"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateGamePage;
