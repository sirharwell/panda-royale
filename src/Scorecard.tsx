import React, { useEffect, useRef, useState } from "react";
import { db } from "./firebase";
import pandaImage from "./panda.jpg";
import bambooImage from "./bamboo.png";
import { ref, onValue, remove, update, get } from "firebase/database";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  calculateTotalSum,
  COLUMNS,
  createEmptyGrid,
  DEFAULT_ROUNDS,
  getActivePlayerKey,
  getSavedUsername,
  normalizeGrid,
  PlayerRecord,
} from "./gameUtils";
import "./App.css";

const SHORT_COLUMNS: Record<(typeof COLUMNS)[number], string> = {
  Round: "Rd",
  Yellow: "Yel",
  Purple: "Pur",
  Blue: "Blu",
  Red: "Red",
  Green: "Grn",
  Clear: "Clr",
  Pink: "Pnk",
  Total: "Tot",
};

const HEADER_COLORS: Record<(typeof COLUMNS)[number], string> = {
  Round: "#d8d8d8",
  Yellow: "rgba(244,255,135,0.95)",
  Purple: "rgba(232,176,255,0.95)",
  Blue: "rgba(135,171,255,0.95)",
  Red: "rgba(255,135,135,0.95)",
  Green: "rgba(135,255,135,0.95)",
  Clear: "rgba(255,255,255,0.95)",
  Pink: "rgba(255,192,203,0.95)",
  Total: "#e0e0e0",
};

type ModalData = { row: number | null; col: number | null; type: string | null };

interface TurnOrderEntry {
  rank: number;
  score: number;
  players: { token: string; name: string }[];
  isTie: boolean;
}

const DICE_RULES: {
  name: string;
  color: string;
  description: string;
}[] = [
  {
    name: "Yellow",
    color: HEADER_COLORS.Yellow,
    description: "No modifier. Determines turn order.",
  },
  {
    name: "Purple",
    color: HEADER_COLORS.Purple,
    description: "Score is doubled (×2).",
  },
  {
    name: "Blue",
    color: HEADER_COLORS.Blue,
    description: "No modifier normally, or doubled (×2) if sparkly blue.",
  },
  {
    name: "Red",
    color: HEADER_COLORS.Red,
    description:
      "Sum of white numbers minus sum of black numbers, multiplied by the number of red dice. Can be negative.",
  },
  {
    name: "Green",
    color: HEADER_COLORS.Green,
    description: "No modifier, just a high value dice.",
  },
  {
    name: "Clear (White)",
    color: HEADER_COLORS.Clear,
    description:
      "No modifier, but at the end of the round can be traded for any other dice held by another player.",
  },
  {
    name: "Pink",
    color: HEADER_COLORS.Pink,
    description: "No modifiers for pity dice.",
  },
];

interface UserData {
  token: string;
  name: string;
  score: number;
  grid: string[][];
}

interface LocationState {
  username?: string;
}

const Scorecard = () => {
  const { gameId: rawGameId } = useParams<{ gameId: string }>();
  const gameId = rawGameId ? rawGameId.trim().toUpperCase() : "";
  const location = useLocation();
  const navigate = useNavigate();

  const myToken = gameId ? getActivePlayerKey(gameId) : "";
  const fallbackName =
    (location.state as LocationState | null)?.username || getSavedUsername();

  const [gameName, setGameName] = useState("");
  const [rounds, setRounds] = useState<number>(DEFAULT_ROUNDS);
  const [playerName, setPlayerName] = useState(fallbackName);
  const [grid, setGrid] = useState<string[][]>(() =>
    createEmptyGrid(DEFAULT_ROUNDS)
  );
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [modalData, setModalData] = useState<ModalData>({
    row: null,
    col: null,
    type: null,
  });
  const [inputValue, setInputValue] = useState("");
  const [checkbox, setCheckbox] = useState(false);
  const [redDice, setRedDice] = useState({
    diceCount: "",
    whiteSum: "",
    blackSum: "",
  });

  const [users, setUsers] = useState<UserData[]>([]);
  const [roundLeaders, setRoundLeaders] = useState<
    { token: string; name: string; roundScore: number }[]
  >([]);
  const [turnOrder, setTurnOrder] = useState<TurnOrderEntry[]>([]);
  const [roundNumber, setRoundNumber] = useState<number>(1);
  const [rulesVisible, setRulesVisible] = useState(false);

  useEffect(() => {
    if (!rulesVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRulesVisible(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [rulesVisible]);

  const hasLoadedRef = useRef(false);
  const isDeletingRef = useRef(false);

  const rows = Array.from({ length: rounds }, (_, i) => i + 1);

  // Listen to this specific game in Firebase
  useEffect(() => {
    if (!gameId) {
      navigate("/join", { replace: true });
      return;
    }

    hasLoadedRef.current = false;
    isDeletingRef.current = false;

    const gameRef = ref(db, `games/${gameId}`);
    return onValue(
      gameRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          if (!isDeletingRef.current) {
            navigate("/join", {
              replace: true,
              state: {
                notice: hasLoadedRef.current
                  ? "This game was deleted."
                  : "Game not found. It may have been deleted.",
              },
            });
          }
          return;
        }

        const data = snapshot.val();
        if (!data?.name || !data?.rounds) {
          if (!isDeletingRef.current) {
            navigate("/join", {
              replace: true,
              state: {
                notice: hasLoadedRef.current
                  ? "This game was deleted."
                  : "Game not found. It may have been deleted.",
              },
            });
          }
          return;
        }

        hasLoadedRef.current = true;
        const gameRounds = Number(data.rounds) || DEFAULT_ROUNDS;
        const playersObj = (data.players || {}) as Record<string, PlayerRecord>;
        const myRecord = playersObj[myToken];

        if (!myRecord) {
          navigate("/join", {
            replace: true,
            state: {
              notice: "Please enter your name and join this game first.",
            },
          });
          return;
        }

        setGameName(String(data.name));
        setRounds(gameRounds);
        setPlayerName(myRecord.name);
        setGrid(normalizeGrid(myRecord.grid, gameRounds));

        const formatted: UserData[] = Object.entries(playersObj).map(
          ([token, info]) => ({
            token,
            name: info?.name || "Unknown",
            score: Number(info?.total) || 0,
            grid: normalizeGrid(info?.grid, gameRounds),
          })
        );

        // Total leaderboard (highest → lowest)
        const sortedTotals = [...formatted].sort((a, b) => b.score - a.score);
        setUsers(sortedTotals);

        // Helper to find latest non-zero-point row in a player's grid
        const getLatestFilledRow = (playerGrid: string[][]): number => {
          for (let i = playerGrid.length - 1; i >= 0; i--) {
            if ((Number(playerGrid[i]?.[8]) || 0) !== 0) {
              return i;
            }
          }
          return 0;
        };

        // Round leaderboard (latest filled row per player)
        const roundScores = formatted
          .map((u) => {
            const latestRow = getLatestFilledRow(u.grid);
            return {
              token: u.token,
              name: u.name,
              roundScore: Number(u.grid[latestRow]?.[8] || 0),
            };
          })
          .sort((a, b) => b.roundScore - a.roundScore);

        setRoundLeaders(roundScores);

        const latestRowOverall =
          formatted.length > 0
            ? Math.max(...formatted.map((u) => getLatestFilledRow(u.grid)))
            : 0;
        setRoundNumber(latestRowOverall + 1);

        // Next round turn order (Yellow scores from latest round, highest → lowest)
        const yellowScores = formatted
          .map((u) => ({
            token: u.token,
            name: u.name,
            yellowScore: Number(u.grid[latestRowOverall]?.[1]) || 0,
          }))
          .sort((a, b) => b.yellowScore - a.yellowScore);

        const groupedTurnOrder: TurnOrderEntry[] = [];
        let rank = 1;
        for (const entry of yellowScores) {
          const prev = groupedTurnOrder[groupedTurnOrder.length - 1];
          if (prev && prev.score === entry.yellowScore) {
            prev.players.push({ token: entry.token, name: entry.name });
            prev.isTie = true;
          } else {
            groupedTurnOrder.push({
              rank,
              score: entry.yellowScore,
              players: [{ token: entry.token, name: entry.name }],
              isTie: false,
            });
          }
          rank += 1;
        }
        setTurnOrder(groupedTurnOrder);
        setLoading(false);
      },
      (err) => {
        console.error("Error loading game:", err);
        setLoading(false);
      }
    );
  }, [gameId, myToken, navigate]);

  const saveGrid = (newGrid: string[][]) => {
    if (!gameId) return;
    const total = calculateTotalSum(newGrid);
    update(ref(db, `games/${gameId}/players/${myToken}`), {
      grid: newGrid,
      total,
    });
  };

  const handleCellPress = (row: number, col: number) => {
    if (col === 0) return;
    const columnName = COLUMNS[col];
    setModalData({ row, col, type: columnName });
    setInputValue("");
    setCheckbox(false);
    setRedDice({ diceCount: "", whiteSum: "", blackSum: "" });
    setModalVisible(true);
  };

  const handleInputSubmit = () => {
    const { row, col, type } = modalData;
    if (row === null || col === null || type === null) return;

    const updatedGrid = normalizeGrid(grid, rounds).map((r) => [...r]);

    if (type === "Yellow") {
      updatedGrid[row][col] = inputValue;
    } else if (type === "Purple") {
      updatedGrid[row][col] = (Number(inputValue) * 2).toString();
    } else if (type === "Blue") {
      updatedGrid[row][col] = (
        checkbox ? Number(inputValue) * 2 : Number(inputValue)
      ).toString();
    } else if (type === "Red") {
      const diceCount = Number(redDice.diceCount) || 0;
      const whiteSum = Number(redDice.whiteSum) || 0;
      const blackSum = Number(redDice.blackSum) || 0;
      updatedGrid[row][col] = ((whiteSum - blackSum) * diceCount).toString();
    } else {
      updatedGrid[row][col] = inputValue;
    }

    updatedGrid[row][8] = COLUMNS.slice(1, 8)
      .reduce((sum, _, i) => sum + (Number(updatedGrid[row][i + 1]) || 0), 0)
      .toString();

    setGrid(updatedGrid);
    saveGrid(updatedGrid);
    setModalVisible(false);
  };

  const handleModalKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleInputSubmit();
    } else if (e.key === "Escape") {
      setModalVisible(false);
    }
  };

  const getCellBackgroundColor = (colIndex: number) => {
    switch (COLUMNS[colIndex]) {
      case "Yellow":
        return "rgba(244,255,135,0.75)";
      case "Purple":
        return "rgba(232,176,255,0.75)";
      case "Blue":
        return "rgba(135,171,255,0.75)";
      case "Red":
        return "rgba(255,135,135,0.75)";
      case "Green":
        return "rgba(135,255,135,0.75)";
      case "Clear":
        return "rgba(255,255,255,0.75)";
      case "Pink":
        return "rgba(255,192,203,0.75)";
      default:
        return "rgba(240,240,240,0.75)";
    }
  };

  const getCellStyle = (rowIndex: number, colIndex: number) => {
    const baseColor = getCellBackgroundColor(colIndex);

    if (COLUMNS[colIndex] === "Yellow") {
      const yellowValues = users.map((u) => {
        const rowVal = u?.grid?.[rowIndex]?.[colIndex];
        return Number(rowVal) || 0;
      });
      const max = yellowValues.length > 0 ? Math.max(...yellowValues) : 0;
      const myVal = Number(grid[rowIndex]?.[colIndex]) || 0;

      if (myVal > 0 && myVal === max) {
        const isTied = yellowValues.filter((v) => v === max).length > 1;
        return {
          backgroundColor: isTied
            ? "rgba(100,149,237,0.8)"
            : "rgba(0,200,0,0.8)",
        };
      }
    }

    return { backgroundColor: baseColor };
  };

  const handleResetAll = async () => {
    if (!gameId) return;
    if (!window.confirm("Are you sure you want to reset all scorecards in this game?")) {
      return;
    }

    const playersSnap = await get(ref(db, `games/${gameId}/players`));
    if (!playersSnap.exists()) return;

    const emptyGrid = createEmptyGrid(rounds);
    const updates: Record<string, unknown> = {};

    const playersObj = playersSnap.val();
    Object.keys(playersObj).forEach((token) => {
      updates[`games/${gameId}/players/${token}/grid`] = emptyGrid;
      updates[`games/${gameId}/players/${token}/total`] = 0;
    });

    await update(ref(db), updates);
    setGrid(emptyGrid);
  };

  const handleDeleteGame = async () => {
    if (!gameId) return;
    if (
      !window.confirm(
        `Are you sure you want to delete "${gameName}"? This will remove all scores and kick out all players.`
      )
    ) {
      return;
    }

    try {
      isDeletingRef.current = true;
      await remove(ref(db, `games/${gameId}`));
      navigate("/join", {
        replace: true,
        state: { notice: `"${gameName}" has been deleted.` },
      });
    } catch (err) {
      isDeletingRef.current = false;
      console.error("Error deleting game:", err);
      window.alert("Could not delete the game. Please try again.");
    }
  };

  const handleSwitchGame = () => {
    navigate("/join", { state: { username: playerName } });
  };

  const handleCopyGameId = async () => {
    try {
      await navigator.clipboard.writeText(gameId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard API may be unavailable in some browsers
    }
  };

  if (loading) {
    return (
      <div
        className="page-bg"
        style={{ backgroundImage: `url(${bambooImage})` }}
      >
        <div className="card">
          <h2 className="card-title">🐼 Loading game...</h2>
        </div>
      </div>
    );
  }

  return (
    <div
      className="container scorecard-page"
      style={{
        backgroundImage: `url(${bambooImage})`,
      }}
    >
      {/* Top Bar */}
      <div className="top-bar">
        <div className="top-bar-brand">
          <img src={pandaImage} alt="Panda" className="panda-image" />
          <div className="game-info-text">
            <span className="game-info-title">{gameName}</span>
            <span className="game-info-meta">
              {rounds} {rounds === 1 ? "round" : "rounds"} •{" "}
              <strong>{playerName}</strong>
            </span>
          </div>
        </div>
        <button
          type="button"
          className="rules-btn"
          onClick={() => setRulesVisible(true)}
        >
          Rules
        </button>
      </div>

      {users.length <= 1 && (
        <div className="waiting-banner">
          Waiting for other players to join… Share ID:{" "}
          <strong>{gameId}</strong>
        </div>
      )}

      <div className="grid-container">
        <div className="row header-row">
          {COLUMNS.map((col, index) => (
            <div
              key={index}
              className="cell header-cell"
              style={{ backgroundColor: HEADER_COLORS[col] }}
            >
              <span className="col-label-full">{col}</span>
              <span className="col-label-short">{SHORT_COLUMNS[col]}</span>
            </div>
          ))}
        </div>
        {rows.map((rowNum, rowIndex) => (
          <div key={rowIndex} className="row">
            {COLUMNS.map((colName, colIndex) => (
              <div
                key={colIndex}
                className={`cell${colIndex === 0 ? " round-cell" : ""}${
                  colIndex === 8 ? " total-col-cell" : ""
                }`}
                style={
                  colIndex === 0
                    ? { backgroundColor: "#e6e6e6" }
                    : getCellStyle(rowIndex, colIndex)
                }
                onClick={() => handleCellPress(rowIndex, colIndex)}
                aria-label={
                  colIndex === 0
                    ? `Round ${rowNum}`
                    : `Round ${rowNum} ${colName}`
                }
              >
                {colIndex === 0 ? rowNum : grid[rowIndex]?.[colIndex] ?? ""}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="total-container">
        <span className="total-text">Total Sum: {calculateTotalSum(grid)}</span>
      </div>

      {modalVisible && (
        <div
          className="modal-overlay"
          onClick={() => setModalVisible(false)}
        >
          <div
            className="modal-content modal-score"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleModalKeyDown}
          >
            {modalData.type && modalData.row !== null && (
              <div
                className="modal-score-badge"
                style={{
                  backgroundColor:
                    HEADER_COLORS[modalData.type as (typeof COLUMNS)[number]] ||
                    "#eee",
                }}
              >
                Round {modalData.row + 1} • {modalData.type}
              </div>
            )}
            {modalData.type === "Red" ? (
              <>
                <label htmlFor="red-dice-count">How many red dice?</label>
                <input
                  id="red-dice-count"
                  type="number"
                  inputMode="numeric"
                  value={redDice.diceCount}
                  onChange={(e) =>
                    setRedDice({ ...redDice, diceCount: e.target.value })
                  }
                  autoFocus
                />
                <label htmlFor="red-white-sum">Sum of white numbers:</label>
                <input
                  id="red-white-sum"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={redDice.whiteSum}
                  onChange={(e) =>
                    setRedDice({ ...redDice, whiteSum: e.target.value })
                  }
                />
                <label htmlFor="red-black-sum">Sum of black numbers:</label>
                <input
                  id="red-black-sum"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={redDice.blackSum}
                  onChange={(e) =>
                    setRedDice({ ...redDice, blackSum: e.target.value })
                  }
                />
                {redDice.diceCount !== "" && (
                  <p className="red-score-preview">
                    ({Number(redDice.whiteSum) || 0} −{" "}
                    {Number(redDice.blackSum) || 0}) ×{" "}
                    {Number(redDice.diceCount) || 0} ={" "}
                    <strong>
                      {((Number(redDice.whiteSum) || 0) -
                        (Number(redDice.blackSum) || 0)) *
                        (Number(redDice.diceCount) || 0)}
                    </strong>
                  </p>
                )}
              </>
            ) : modalData.type === "Blue" ? (
              <>
                <label htmlFor="blue-dice-total">Enter blue dice totals:</label>
                <input
                  id="blue-dice-total"
                  type="number"
                  inputMode="numeric"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  autoFocus
                />
                <label className="checkbox-container" htmlFor="sparkly-blue">
                  <span>Sparkly blue? (×2)</span>
                  <input
                    id="sparkly-blue"
                    type="checkbox"
                    checked={checkbox}
                    onChange={() => setCheckbox(!checkbox)}
                  />
                </label>
              </>
            ) : (
              <>
                <label htmlFor="score-value-input">
                  {modalData.type === "Purple"
                    ? "Enter purple value (auto ×2):"
                    : `Enter ${modalData.type} value:`}
                </label>
                <input
                  id="score-value-input"
                  type="number"
                  inputMode="numeric"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  autoFocus
                />
              </>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="modal-cancel-btn"
                onClick={() => setModalVisible(false)}
              >
                Cancel
              </button>
              <button type="button" onClick={handleInputSubmit}>
                Submit
              </button>
            </div>
          </div>
        </div>
      )}

      {rulesVisible && (
        <div
          className="modal-overlay"
          onClick={() => setRulesVisible(false)}
        >
          <div
            className="modal-content rules-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rules-close-btn"
              onClick={() => setRulesVisible(false)}
              aria-label="Close rules"
            >
              ×
            </button>
            <h3 className="modal-title">Dice Rules</h3>
            <ul className="rules-list">
              {DICE_RULES.map((rule) => (
                <li key={rule.name} className="rules-item">
                  <span
                    className="rules-swatch"
                    style={{ backgroundColor: rule.color }}
                  />
                  <div className="rules-item-text">
                    <strong>{rule.name}:</strong> {rule.description}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="leaderboards-row">
        {/* Total leaderboard */}
        <div className="leaderboard-card">
          <h2>Leaderboard</h2>
          <ul>
            {users.map((user) => (
              <li key={user.token}>
                <span>
                  {user.name}
                  {user.token === myToken ? " (You)" : ""}
                </span>
                <span>{user.score}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Round leaderboard */}
        <div className="leaderboard-card">
          <h2>Round {roundNumber}</h2>
          <ul>
            {roundLeaders.map((user) => (
              <li key={user.token}>
                <span>
                  {user.name}
                  {user.token === myToken ? " (You)" : ""}
                </span>
                <span>{user.roundScore}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Next round turn order */}
      <div className="leaderboard-card turn-order-card">
        <h2>Next Round Turn Order</h2>
        <p className="turn-order-subtitle">
          Based on Round {roundNumber} Yellow scores
        </p>
        <ul>
          {turnOrder.map((entry) => (
            <li key={`${entry.rank}-${entry.score}`}>
              <span className="turn-order-players">
                <span className="turn-order-rank">{entry.rank}.</span>{" "}
                {entry.players
                  .map((p) => `${p.name}${p.token === myToken ? " (You)" : ""}`)
                  .join(", ")}
                {entry.isTie && <span className="turn-order-tie">Tie</span>}
              </span>
              <span>{entry.score}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Admin controls */}
      <div className="admin-controls">
        <button onClick={handleResetAll}>Reset All Scorecards</button>
      </div>

      {/* Bottom Game Bar */}
      <div className="bottom-game-bar">
        <button
          type="button"
          className="game-id-badge game-id-copy bottom-game-id"
          onClick={handleCopyGameId}
          title="Click to copy Game ID"
        >
          {copiedId ? "Copied!" : `Game ID: ${gameId}`}
        </button>
        <div className="bottom-game-actions">
          <button
            type="button"
            className="btn btn-blue btn-sm"
            onClick={handleSwitchGame}
          >
            Switch Game
          </button>
          <button
            type="button"
            className="btn btn-red btn-sm"
            onClick={handleDeleteGame}
          >
            Delete Game
          </button>
        </div>
      </div>
    </div>
  );
};

export default Scorecard;
