import { get, ref, runTransaction, set, remove } from "firebase/database";
import { db } from "./firebase";

export const COLUMNS = [
  "Round",
  "Yellow",
  "Purple",
  "Blue",
  "Red",
  "Green",
  "Clear",
  "Pink",
  "Total",
] as const;

export const DEFAULT_ROUNDS = 10;
export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 50;

const STORAGE_USERNAME_KEY = "pandaRoyale_username";
const LEGACY_USERNAME_KEY = "username";
const STORAGE_TOKEN_KEY = "pandaRoyale_playerToken";
const STORAGE_GAME_PLAYER_PREFIX = "pandaRoyale_playerKey_";

const GAME_ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface PlayerRecord {
  name: string;
  token: string;
  grid: string[][];
  total: number;
  joinedAt: number;
}

export interface GameRecord {
  id: string;
  name: string;
  rounds: number;
  createdAt: number;
  createdBy: string;
  players?: Record<string, PlayerRecord>;
}

export type JoinGameResult =
  | { ok: true; gameId: string; playerName: string; playerKey: string; rejoined: boolean }
  | {
      ok: false;
      reason: "name_exists";
      gameId: string;
      matchedKey: string;
      matchedName: string;
    }
  | {
      ok: false;
      reason: "not_found" | "invalid_name" | "error";
      message: string;
    };

export const normalizeName = (name: string): string =>
  name.trim().toLowerCase();

const generatePlayerKey = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

export const getOrCreatePlayerToken = (): string => {
  const existing = localStorage.getItem(STORAGE_TOKEN_KEY);
  if (existing) return existing;

  const token = generatePlayerKey();
  localStorage.setItem(STORAGE_TOKEN_KEY, token);
  return token;
};

export const getActivePlayerKey = (gameId: string): string => {
  const cleanGameId = gameId.trim().toUpperCase();
  return (
    localStorage.getItem(`${STORAGE_GAME_PLAYER_PREFIX}${cleanGameId}`) ||
    getOrCreatePlayerToken()
  );
};

export const setActivePlayerKey = (gameId: string, playerKey: string): void => {
  const cleanGameId = gameId.trim().toUpperCase();
  localStorage.setItem(`${STORAGE_GAME_PLAYER_PREFIX}${cleanGameId}`, playerKey);
};

export const getSavedUsername = (): string => {
  return (
    localStorage.getItem(STORAGE_USERNAME_KEY) ||
    localStorage.getItem(LEGACY_USERNAME_KEY) ||
    ""
  );
};

export const saveUsername = (name: string): void => {
  const trimmed = name.trim();
  localStorage.setItem(STORAGE_USERNAME_KEY, trimmed);
  localStorage.setItem(LEGACY_USERNAME_KEY, trimmed);
};

export const createEmptyGrid = (rounds: number): string[][] => {
  const safeRounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, Math.floor(rounds) || DEFAULT_ROUNDS));
  return Array.from({ length: safeRounds }, () =>
    Array(COLUMNS.length).fill("")
  );
};

export const normalizeGrid = (rawGrid: unknown, rounds: number): string[][] => {
  const safeRounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, Math.floor(rounds) || DEFAULT_ROUNDS));
  const rawRows = rawGrid && typeof rawGrid === "object" ? (rawGrid as Record<number, unknown>) : {};

  return Array.from({ length: safeRounds }, (_, rowIndex) => {
    const rawRow = rawRows[rowIndex];
    const rowObj = rawRow && typeof rawRow === "object" ? (rawRow as Record<number, unknown>) : {};
    return Array.from({ length: COLUMNS.length }, (_, colIndex) => {
      const val = rowObj[colIndex];
      return val === undefined || val === null ? "" : String(val);
    });
  });
};

export const calculateTotalSum = (gridData: string[][]): number => {
  return gridData.reduce((sum, row) => sum + (Number(row[8]) || 0), 0);
};

export const generateGameId = (): string => {
  let id = "";
  for (let i = 0; i < 6; i++) {
    id += GAME_ID_CHARS[Math.floor(Math.random() * GAME_ID_CHARS.length)];
  }
  return id;
};

export const createGame = async (
  gameName: string,
  rounds: number,
  playerName: string
): Promise<string> => {
  const trimmedGameName = gameName.trim();
  const trimmedPlayerName = playerName.trim();
  const safeRounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, Math.floor(rounds)));
  const token = getOrCreatePlayerToken();

  let gameId = generateGameId();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await get(ref(db, `games/${gameId}`));
    if (!existing.exists()) break;
    gameId = generateGameId();
  }

  const now = Date.now();
  const newGame: GameRecord = {
    id: gameId,
    name: trimmedGameName,
    rounds: safeRounds,
    createdAt: now,
    createdBy: token,
    players: {
      [token]: {
        name: trimmedPlayerName,
        token,
        grid: createEmptyGrid(safeRounds),
        total: 0,
        joinedAt: now,
      },
    },
  };

  await set(ref(db, `games/${gameId}`), newGame);
  setActivePlayerKey(gameId, token);
  saveUsername(trimmedPlayerName);
  return gameId;
};

export const rejoinExistingPlayer = (
  gameId: string,
  playerKey: string,
  playerName: string
): void => {
  setActivePlayerKey(gameId, playerKey);
  saveUsername(playerName);
};

export const joinGame = async (
  gameId: string,
  playerName: string,
  options?: { forceNewPlayer?: boolean }
): Promise<JoinGameResult> => {
  const trimmedPlayerName = playerName.trim();
  if (!trimmedPlayerName) {
    return {
      ok: false,
      reason: "invalid_name",
      message: "Please enter your name before joining.",
    };
  }

  const cleanGameId = gameId.trim().toUpperCase();
  const activeKey = getActivePlayerKey(cleanGameId);
  const normalizedInput = normalizeName(trimmedPlayerName);
  const forceNewPlayer = Boolean(options?.forceNewPlayer);

  try {
    const gameRef = ref(db, `games/${cleanGameId}`);
    const gameSnap = await get(gameRef);

    if (!gameSnap.exists()) {
      return {
        ok: false,
        reason: "not_found",
        message: "That game no longer exists.",
      };
    }

    const gameData = gameSnap.val() as Partial<GameRecord>;
    if (!gameData.name || !gameData.rounds) {
      return {
        ok: false,
        reason: "not_found",
        message: "That game no longer exists.",
      };
    }

    const rounds = Number(gameData.rounds) || DEFAULT_ROUNDS;
    const playersRef = ref(db, `games/${cleanGameId}/players`);
    const freshKey = generatePlayerKey();

    const status: {
      matchedKey: string | null;
      matchedName: string | null;
      assignedKey: string;
      rejoined: boolean;
    } = {
      matchedKey: null,
      matchedName: null,
      assignedKey: activeKey,
      rejoined: false,
    };

    const txResult = await runTransaction(
      playersRef,
      (currentPlayers: Record<string, PlayerRecord> | null) => {
        status.matchedKey = null;
        status.matchedName = null;
        status.assignedKey = activeKey;
        status.rejoined = false;

        const players: Record<string, PlayerRecord> = currentPlayers
          ? { ...currentPlayers }
          : {};

        const existingSelf = !forceNewPlayer ? players[activeKey] : undefined;

        // If this browser is already registered as this exact name, rejoin directly
        if (
          existingSelf &&
          existingSelf.name &&
          normalizeName(existingSelf.name) === normalizedInput
        ) {
          status.rejoined = true;
          status.assignedKey = activeKey;
          players[activeKey] = {
            ...existingSelf,
            name: trimmedPlayerName,
            grid: normalizeGrid(existingSelf.grid, rounds),
            total: Number(existingSelf.total) || 0,
          };
          return players;
        }

        // Check if any player in the game already has this name
        for (const [key, player] of Object.entries(players)) {
          if (player?.name && normalizeName(player.name) === normalizedInput) {
            status.matchedKey = key;
            status.matchedName = player.name;
            return; // abort transaction and let user choose rejoin vs rename
          }
        }

        // Name is unused: create a new player entry (never overwrite an existing different player)
        const targetKey =
          forceNewPlayer || players[activeKey] ? freshKey : activeKey;
        status.assignedKey = targetKey;
        players[targetKey] = {
          name: trimmedPlayerName,
          token: targetKey,
          grid: createEmptyGrid(rounds),
          total: 0,
          joinedAt: Date.now(),
        };

        return players;
      },
      { applyLocally: false }
    );

    if (status.matchedKey && status.matchedName) {
      return {
        ok: false,
        reason: "name_exists",
        gameId: cleanGameId,
        matchedKey: status.matchedKey,
        matchedName: status.matchedName,
      };
    }

    if (!txResult.committed) {
      return {
        ok: false,
        reason: "error",
        message: "Could not join the game. Please try again.",
      };
    }

    // Double-check the game wasn't deleted during the transaction
    const stillExists = await get(ref(db, `games/${cleanGameId}/name`));
    if (!stillExists.exists()) {
      await remove(gameRef);
      return {
        ok: false,
        reason: "not_found",
        message: "That game was deleted.",
      };
    }

    setActivePlayerKey(cleanGameId, status.assignedKey);
    saveUsername(trimmedPlayerName);
    return {
      ok: true,
      gameId: cleanGameId,
      playerName: trimmedPlayerName,
      playerKey: status.assignedKey,
      rejoined: status.rejoined,
    };
  } catch (err) {
    console.error("Error joining game:", err);
    return {
      ok: false,
      reason: "error",
      message: "Something went wrong while joining. Please try again.",
    };
  }
};
