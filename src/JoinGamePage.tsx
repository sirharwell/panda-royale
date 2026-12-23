import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { onValue, ref } from "firebase/database";
import { db } from "./firebase";
import bambooImage from "./bamboo.png";
import {
  GameRecord,
  getActivePlayerKey,
  getSavedUsername,
  joinGame,
  rejoinExistingPlayer,
  saveUsername,
} from "./gameUtils";
import "./App.css";

interface LocationState {
  username?: string;
  notice?: string;
}

interface DuplicatePrompt {
  gameId: string;
  matchedKey: string;
  matchedName: string;
  mode: "confirm" | "rename";
}

const JoinGamePage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const locState = location.state as LocationState | null;

  const [playerName, setPlayerName] = useState(
    locState?.username || getSavedUsername()
  );
  const [gameIdInput, setGameIdInput] = useState("");
  const [games, setGames] = useState<GameRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [joiningGameId, setJoiningGameId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(locState?.notice || "");

  const [duplicatePrompt, setDuplicatePrompt] =
    useState<DuplicatePrompt | null>(null);
  const [newNameInput, setNewNameInput] = useState("");
  const [renameError, setRenameError] = useState("");
  const [isSubmittingRename, setIsSubmittingRename] = useState(false);

  useEffect(() => {
    if (locState?.notice) {
      setNotice(locState.notice);
    }
  }, [locState?.notice]);

  useEffect(() => {
    const gamesRef = ref(db, "games");
    return onValue(
      gamesRef,
      (snapshot) => {
        const data = snapshot.val() || {};
        const list: GameRecord[] = Object.entries(data)
          .map(([key, value]: [string, any]) => ({
            id: value?.id || key,
            name: value?.name || key,
            rounds: Number(value?.rounds) || 10,
            createdAt: Number(value?.createdAt) || 0,
            createdBy: value?.createdBy || "",
            players: value?.players || {},
          }))
          .filter((g) => Boolean(g.name));

        list.sort((a, b) => b.createdAt - a.createdAt);
        setGames(list);
        setLoading(false);
      },
      (err) => {
        console.error("Error loading games:", err);
        setError("Could not load open games.");
        setLoading(false);
      }
    );
  }, []);

  const handleJoin = async (targetGameId: string) => {
    const trimmedName = playerName.trim();
    if (!trimmedName) {
      setError("Please enter your name before joining a game.");
      return;
    }

    setError("");
    setNotice("");
    setJoiningGameId(targetGameId);
    saveUsername(trimmedName);

    const result = await joinGame(targetGameId, trimmedName);
    setJoiningGameId(null);

    if (!result.ok) {
      if (result.reason === "name_exists") {
        setRenameError("");
        setNewNameInput("");
        setDuplicatePrompt({
          gameId: result.gameId,
          matchedKey: result.matchedKey,
          matchedName: result.matchedName,
          mode: "confirm",
        });
        return;
      }
      setError(result.message);
      return;
    }

    navigate(`/scorecard/${result.gameId}`, {
      state: {
        username: result.playerName,
        gameId: result.gameId,
      },
    });
  };

  const handleConfirmRejoin = () => {
    if (!duplicatePrompt) return;
    rejoinExistingPlayer(
      duplicatePrompt.gameId,
      duplicatePrompt.matchedKey,
      duplicatePrompt.matchedName
    );
    const targetGameId = duplicatePrompt.gameId;
    const matchedName = duplicatePrompt.matchedName;
    setDuplicatePrompt(null);
    navigate(`/scorecard/${targetGameId}`, {
      state: { username: matchedName, gameId: targetGameId },
    });
  };

  const handleOpenRename = () => {
    if (!duplicatePrompt) return;
    setRenameError("");
    setNewNameInput("");
    setDuplicatePrompt({ ...duplicatePrompt, mode: "rename" });
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicatePrompt) return;

    const trimmedNewName = newNameInput.trim();
    if (!trimmedNewName) {
      setRenameError("Please enter a new name.");
      return;
    }

    setRenameError("");
    setIsSubmittingRename(true);
    const result = await joinGame(duplicatePrompt.gameId, trimmedNewName, {
      forceNewPlayer: true,
    });
    setIsSubmittingRename(false);

    if (!result.ok) {
      if (result.reason === "name_exists") {
        setNewNameInput("");
        setDuplicatePrompt({
          gameId: result.gameId,
          matchedKey: result.matchedKey,
          matchedName: result.matchedName,
          mode: "confirm",
        });
        return;
      }
      setRenameError(result.message);
      return;
    }

    setPlayerName(result.playerName);
    setDuplicatePrompt(null);
    navigate(`/scorecard/${result.gameId}`, {
      state: { username: result.playerName, gameId: result.gameId },
    });
  };

  const closeDuplicateModal = () => {
    if (isSubmittingRename) return;
    setDuplicatePrompt(null);
    setRenameError("");
    setNewNameInput("");
  };

  const handleJoinByIdSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = gameIdInput.trim().toUpperCase();
    if (!cleanId) {
      setError("Please enter a Game ID.");
      return;
    }
    handleJoin(cleanId);
  };

  return (
    <div
      className="page-bg"
      style={{ backgroundImage: `url(${bambooImage})` }}
    >
      <div className="card card-wide">
        <h1 className="card-title">🐼 Join a Game</h1>

        {notice && <div className="notice-banner">{notice}</div>}

        <div className="form-stack">
          <div>
            <label className="field-label" htmlFor="join-player-name">
              Your Name
            </label>
            <input
              id="join-player-name"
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

          <form onSubmit={handleJoinByIdSubmit} className="id-join-row">
            <input
              type="text"
              className="text-input id-input"
              placeholder="Game ID (e.g. A7K9P2)"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={gameIdInput}
              onChange={(e) => {
                setGameIdInput(e.target.value.toUpperCase());
                if (error) setError("");
              }}
              maxLength={12}
            />
            <button
              type="submit"
              className="btn btn-blue id-join-btn"
              disabled={joiningGameId !== null}
            >
              Join by ID
            </button>
          </form>
        </div>

        {error && <p className="error-text">{error}</p>}

        <h2 className="section-heading">Open Games</h2>

        {loading ? (
          <p className="muted-text">Loading games...</p>
        ) : games.length === 0 ? (
          <p className="muted-text">
            No open games yet. Create a new game to get started!
          </p>
        ) : (
          <ul className="game-list">
            {games.map((game) => {
              const playerList = Object.values(game.players || {});
              const playerNames = playerList.map((p) => p.name);
              const myGameKey = getActivePlayerKey(game.id);
              const isAlreadyInGame = Boolean(game.players?.[myGameKey]);
              const isJoiningThis = joiningGameId === game.id;

              return (
                <li key={game.id} className="game-list-item">
                  <div className="game-list-info">
                    <div className="game-list-header">
                      <span className="game-list-name">{game.name}</span>
                      <span className="game-id-badge">ID: {game.id}</span>
                    </div>
                    <div className="game-list-meta">
                      <span>{game.rounds} rounds</span>
                      <span>•</span>
                      <span>
                        {playerList.length}{" "}
                        {playerList.length === 1 ? "player" : "players"}
                        {playerNames.length > 0
                          ? `: ${playerNames.join(", ")}`
                          : ""}
                      </span>
                    </div>
                  </div>
                  <button
                    className={`btn ${isAlreadyInGame ? "btn-green" : "btn-blue"} btn-sm`}
                    onClick={() => handleJoin(game.id)}
                    disabled={joiningGameId !== null}
                  >
                    {isJoiningThis
                      ? "Joining..."
                      : isAlreadyInGame
                      ? "Rejoin"
                      : "Join"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="button-row" style={{ marginTop: "20px" }}>
          <button className="btn btn-gray" onClick={() => navigate("/")}>
            Back
          </button>
          <button
            className="btn btn-green"
            onClick={() =>
              navigate("/create", {
                state: { username: playerName.trim() || undefined },
              })
            }
          >
            Create New Game
          </button>
        </div>
      </div>

      {/* Duplicate Name Dialog */}
      {duplicatePrompt && (
        <div className="modal-overlay" onClick={closeDuplicateModal}>
          <div
            className="modal-content modal-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            {duplicatePrompt.mode === "confirm" ? (
              <>
                <h3 className="modal-title">Name Already in Game</h3>
                <p className="modal-message">
                  There&apos;s already a player named{" "}
                  <strong>{duplicatePrompt.matchedName}</strong> in this game.
                  Are you {duplicatePrompt.matchedName} and need to rejoin, or
                  do you need to change your name?
                </p>
                <div className="modal-stack-actions">
                  <button
                    type="button"
                    className="btn btn-green"
                    onClick={handleConfirmRejoin}
                  >
                    Yes, Rejoin as {duplicatePrompt.matchedName}
                  </button>
                  <button
                    type="button"
                    className="btn btn-blue"
                    onClick={handleOpenRename}
                  >
                    Change My Name
                  </button>
                  <button
                    type="button"
                    className="btn btn-gray btn-sm"
                    onClick={closeDuplicateModal}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleRenameSubmit}>
                <h3 className="modal-title">Pick a New Name</h3>
                <p className="modal-message">
                  Enter a different name to join this game.
                </p>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Enter a new name"
                  autoCapitalize="words"
                  value={newNameInput}
                  onChange={(e) => {
                    setNewNameInput(e.target.value);
                    if (renameError) setRenameError("");
                  }}
                  autoFocus
                />
                {renameError && <p className="error-text">{renameError}</p>}
                <div className="modal-actions" style={{ marginTop: "14px" }}>
                  <button
                    type="button"
                    className="modal-cancel-btn"
                    onClick={closeDuplicateModal}
                    disabled={isSubmittingRename}
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={isSubmittingRename}>
                    {isSubmittingRename ? "Joining..." : "Join Game"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default JoinGamePage;
