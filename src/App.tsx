import { Fragment, useEffect, useRef, useState, useCallback } from "react";
import OBR, { Item, Player, isImage } from "@owlbear-rodeo/sdk";
import {
  CombatState,
  Participant,
  INITIAL_COMBAT_STATE,
  METADATA_KEY,
  normalizeCombatState,
} from "./types";
import { VeteranIcon } from "./VeteranIcon";

type Role = "GM" | "PLAYER";
type Theme = "DARK" | "LIGHT";

// Sort drawn participants by initiative card (ascending)
function getSortedParticipants(participants: Participant[]): Participant[] {
  return [...participants]
    .filter((p) => p.initiativeCard !== null)
    .sort((a, b) => (a.initiativeCard ?? 0) - (b.initiativeCard ?? 0));
}

// New participant for a token. Name: owning player's name > token label
// (as shown on the map) > item name. Player-owned = created by a party player.
function buildParticipant(item: Item, partyPlayers: Player[]): Participant {
  const owner = partyPlayers.find((p) => p.id === item.createdUserId);
  const label = isImage(item) ? item.text?.plainText?.trim() : "";
  return {
    id: crypto.randomUUID(),
    tokenId: item.id,
    name: owner?.name || label || item.name || "Unknown",
    customName: null,
    initiativeCard: null,
    status: "PENDING",
    controlledBy: owner ? owner.id : "GM",
    hasVeteran: false,
    previousCard: null,
  };
}

// Remove participants whose token is not in the scene, keeping the active turn
function removeMissingParticipants(state: CombatState, itemIds: Set<string>): CombatState {
  const newParticipants = state.participants.filter((p) => itemIds.has(p.tokenId));

  let newTurnIndex = state.currentTurnIndex;
  const activeId = getSortedParticipants(state.participants)[state.currentTurnIndex]?.id;
  if (activeId) {
    const sortedNew = getSortedParticipants(newParticipants);
    const newIndex = sortedNew.findIndex((p) => p.id === activeId);
    // Active participant removed: keep index but clamp
    newTurnIndex = newIndex === -1 ? Math.min(newTurnIndex, sortedNew.length - 1) : newIndex;
  }

  return {
    ...state,
    participants: newParticipants,
    currentTurnIndex: Math.max(0, newTurnIndex),
  };
}

function App() {
  const [isReady, setIsReady] = useState(false);
  const [role, setRole] = useState<Role>("PLAYER");
  const [playerId, setPlayerId] = useState<string>("");
  const [theme, setTheme] = useState<Theme>("DARK");
  const [combatState, setCombatState] = useState<CombatState>(INITIAL_COMBAT_STATE);
  const [swappingFrom, setSwappingFrom] = useState<string | null>(null);
  const [partyPlayers, setPartyPlayers] = useState<Player[]>([]);
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameValue, setEditingNameValue] = useState("");
  const [cardPickerId, setCardPickerId] = useState<string | null>(null);
  const cardPickerRef = useRef<HTMLDivElement>(null);

  // Initialize OBR SDK
  useEffect(() => {
    return OBR.onReady(async () => {
      const [playerRole, id, currentTheme, players] = await Promise.all([
        OBR.player.getRole(),
        OBR.player.getId(),
        OBR.theme.getTheme(),
        OBR.party.getPlayers(),
      ]);
      setRole(playerRole);
      setPlayerId(id);
      setTheme(currentTheme.mode);
      setPartyPlayers(players);
      setIsReady(true);

      // Load initial combat state
      const metadata = await OBR.room.getMetadata();
      const savedState = metadata[METADATA_KEY] as CombatState | undefined;
      if (savedState) {
        setCombatState(normalizeCombatState(savedState));
      }
    });
  }, []);

  // Subscribe to metadata changes
  useEffect(() => {
    if (!isReady) return;

    const unsubMetadata = OBR.room.onMetadataChange((metadata) => {
      const state = metadata[METADATA_KEY] as CombatState | undefined;
      if (state) {
        setCombatState(normalizeCombatState(state));
      } else {
        setCombatState(INITIAL_COMBAT_STATE);
      }
    });

    const unsubTheme = OBR.theme.onChange((t) => setTheme(t.mode));
    const unsubParty = OBR.party.onChange((p) => setPartyPlayers(p));

    return () => {
      unsubMetadata();
      unsubTheme();
      unsubParty();
    };
  }, [isReady]);

  // Helper to update combat state
  const updateCombatState = useCallback(async (newState: CombatState) => {
    await OBR.room.setMetadata({ [METADATA_KEY]: newState });
  }, []);

  // === Token removal sync ===
  // Every client watches the scene to notify "X was removed from combat";
  // only the GM client writes the new state, so players' (possibly stale)
  // copies never race the GM's write.
  const combatStateRef = useRef(combatState);
  const sceneItemIdsRef = useRef<Set<string> | null>(null); // null = scene not loaded
  const prevParticipantsRef = useRef<Participant[]>([]);
  const notifiedRemovalsRef = useRef<Set<string>>(new Set());
  const removalWriteInFlightRef = useRef(false);

  // Compare combat state with the scene: notify removals, and (GM) write them
  const syncRemovals = useCallback(async () => {
    const itemIds = sceneItemIdsRef.current;
    const state = combatStateRef.current;
    if (!itemIds || !state.isActive) return;

    // Scene holds none of the combat's tokens: a different scene is open, don't wipe combat
    if (state.participants.length > 0 && !state.participants.some((p) => itemIds.has(p.tokenId))) {
      return;
    }

    const missing = state.participants.filter((p) => !itemIds.has(p.tokenId));
    // Already dropped from state by the GM's write before this client saw the token go
    const currentIds = new Set(state.participants.map((p) => p.id));
    const vanished = prevParticipantsRef.current.filter(
      (p) => !currentIds.has(p.id) && !itemIds.has(p.tokenId)
    );
    prevParticipantsRef.current = state.participants;

    const notified = notifiedRemovalsRef.current;
    const toNotify = [...missing, ...vanished].filter((p) => !notified.has(p.id));
    toNotify.forEach((p) => notified.add(p.id));

    // Re-runs on every state change, so a failed write or a stale write
    // that brings a removed participant back is retried automatically
    if (role === "GM" && missing.length > 0 && !removalWriteInFlightRef.current) {
      removalWriteInFlightRef.current = true;
      try {
        await updateCombatState(removeMissingParticipants(state, itemIds));
      } finally {
        removalWriteInFlightRef.current = false;
      }
    }

    for (const p of toNotify) {
      await OBR.notification.show(`${p.customName || p.name} was removed from combat`);
    }
  }, [role, updateCombatState]);

  // Keep the latest state for subscriptions, then re-check removals
  useEffect(() => {
    combatStateRef.current = combatState;
    syncRemovals();
  }, [combatState, syncRemovals]);

  // Track scene items while combat is active (initial load doubles as the GM reconnect check)
  useEffect(() => {
    if (!isReady || !combatState.isActive) return;
    let cancelled = false;

    const setItems = (items: Item[]) => {
      if (cancelled) return;
      sceneItemIdsRef.current = new Set(items.map((i) => i.id));
      syncRemovals();
    };
    const loadScene = async (ready: boolean) => {
      if (!ready) {
        sceneItemIdsRef.current = null;
        return;
      }
      setItems(await OBR.scene.items.getItems());
    };

    const unsubItems = OBR.scene.items.onChange(setItems);
    const unsubReady = OBR.scene.onReadyChange(loadScene);
    OBR.scene.isReady().then(loadScene);

    return () => {
      cancelled = true;
      unsubItems();
      unsubReady();
      sceneItemIdsRef.current = null;
      prevParticipantsRef.current = [];
      notifiedRemovalsRef.current.clear();
    };
  }, [isReady, combatState.isActive, syncRemovals]);

  // Close the GM card picker on outside click / Escape, or when leaving the drawing phase
  useEffect(() => {
    if (cardPickerId === null) return;
    if (combatState.phase !== "DRAWING") {
      setCardPickerId(null);
      return;
    }
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (cardPickerRef.current?.contains(target)) return;
      if (target.closest(".initiative-card.settable")) return; // card toggles itself
      setCardPickerId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCardPickerId(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [cardPickerId, combatState.phase]);

  // Check if current player can control a participant
  const canControl = (participant: Participant): boolean => {
    if (role === "GM") return true;
    return participant.controlledBy === playerId;
  };

  // Get display name for a participant
  const getDisplayName = (participant: Participant): string => {
    return participant.customName || participant.name;
  };

  // Save a custom name for a participant
  const saveCustomName = async (participantId: string, newName: string) => {
    const trimmed = newName.trim();
    const newParticipants = combatState.participants.map((p) =>
      p.id === participantId
        ? { ...p, customName: trimmed.length > 0 ? trimmed : null }
        : p
    );
    await updateCombatState({ ...combatState, participants: newParticipants });
    setEditingNameId(null);
  };

  // Draw a random card from available pool
  const drawRandomCard = (): number => {
    const available = [];
    for (let i = 1; i <= 10; i++) {
      if (!combatState.drawnCards.includes(i)) {
        available.push(i);
      }
    }
    return available[Math.floor(Math.random() * available.length)];
  };

  // Token has Ferocity duplicates (more than one entry for the same token)
  const hasFerocity = (p: Participant): boolean =>
    combatState.participants.filter((o) => o.tokenId === p.tokenId).length > 1;

  // Veteran and Ferocity are mutually exclusive: a token with Ferocity entries is never a Veteran
  const isVeteran = (p: Participant): boolean => p.hasVeteran && !hasFerocity(p);

  // Veteran who may keep last round's card and hasn't chosen Keep/Draw yet
  const isUndecidedVeteran = (p: Participant): boolean =>
    combatState.phase === "DRAWING" &&
    combatState.roundNumber >= 2 &&
    isVeteran(p) &&
    p.previousCard !== null &&
    p.initiativeCard === null;

  // Non-Veterans may draw only after every Veteran has decided
  const isVeteranGateOpen = (): boolean =>
    !combatState.participants.some(isUndecidedVeteran);

  // === ACTIONS ===

  const startCombat = async () => {
    const selection = await OBR.player.getSelection();
    if (!selection || selection.length === 0) {
      await OBR.notification.show("Select tokens to add to combat", "WARNING");
      return;
    }

    const items = await OBR.scene.items.getItems(selection);
    const participants = items.map((item) => buildParticipant(item, partyPlayers));

    await updateCombatState({
      isActive: true,
      phase: "DRAWING",
      roundNumber: 1,
      participants,
      currentTurnIndex: 0,
      drawnCards: [],
    });

    await OBR.notification.show("Combat started!");
  };

  const drawCard = async (participantId: string) => {
    const participant = combatState.participants.find((p) => p.id === participantId);
    if (!participant || participant.initiativeCard !== null) return;
    if (!isUndecidedVeteran(participant) && !isVeteranGateOpen()) return;

    const card = drawRandomCard();
    const newParticipants = combatState.participants.map((p) =>
      p.id === participantId ? { ...p, initiativeCard: card } : p
    );

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      drawnCards: [...combatState.drawnCards, card],
    });
  };

  // Veteran keeps the card held at the end of the previous round
  const keepCard = async (participantId: string) => {
    const participant = combatState.participants.find((p) => p.id === participantId);
    if (!participant || !isUndecidedVeteran(participant)) return;
    const card = participant.previousCard!;
    if (combatState.drawnCards.includes(card)) return; // card taken (e.g. GM Set card)

    const newParticipants = combatState.participants.map((p) =>
      p.id === participantId ? { ...p, initiativeCard: card } : p
    );

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      drawnCards: [...combatState.drawnCards, card],
    });
  };

  // GM sets a specific card (e.g. Surprise rules). A card held by someone else is swapped:
  // the holder receives the target's old card, or no card if the target had none.
  const setCard = async (participantId: string, card: number) => {
    const target = combatState.participants.find((p) => p.id === participantId);
    if (!target || target.initiativeCard === card) {
      setCardPickerId(null);
      return;
    }
    const oldCard = target.initiativeCard;
    const holder = combatState.participants.find(
      (p) => p.id !== participantId && p.initiativeCard === card
    );

    const newParticipants = combatState.participants.map((p) => {
      if (p.id === participantId) return { ...p, initiativeCard: card };
      if (holder && p.id === holder.id) return { ...p, initiativeCard: oldCard };
      return p;
    });

    // Swap leaves the set of drawn cards unchanged unless the target had no card
    // (then the holder's card just moves). A free card replaces the target's old one.
    const newDrawnCards = holder
      ? combatState.drawnCards
      : [...combatState.drawnCards.filter((c) => c !== oldCard), card];

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      drawnCards: newDrawnCards,
    });
    setCardPickerId(null);
  };

  // GM override: ignores the Veteran gate; undecided Veterans draw a new card
  const drawAllCards = async () => {
    const newParticipants = [...combatState.participants];
    const newDrawnCards = [...combatState.drawnCards];

    for (const p of newParticipants) {
      if (p.initiativeCard === null) {
        const available = [];
        for (let i = 1; i <= 10; i++) {
          if (!newDrawnCards.includes(i)) {
            available.push(i);
          }
        }
        const card = available[Math.floor(Math.random() * available.length)];
        p.initiativeCard = card;
        newDrawnCards.push(card);
      }
    }

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      drawnCards: newDrawnCards,
    });
  };

  const startRound = async () => {
    const sorted = getSortedParticipants(combatState.participants);
    const newParticipants = combatState.participants.map((p) => ({
      ...p,
      status: sorted[0]?.id === p.id ? "ACTIVE" : "PENDING",
    })) as Participant[];

    await updateCombatState({
      ...combatState,
      phase: "ACTIVE",
      participants: newParticipants,
      currentTurnIndex: 0,
    });
  };

  const act = async () => {
    const sorted = getSortedParticipants(combatState.participants);
    const current = sorted[combatState.currentTurnIndex];
    if (!current) return;

    const nextIndex = combatState.currentTurnIndex + 1;
    const isRoundComplete = nextIndex >= sorted.length;

    const newParticipants = combatState.participants.map((p) => {
      if (p.id === current.id) {
        return { ...p, status: "ACTED" as const };
      }
      if (!isRoundComplete && sorted[nextIndex]?.id === p.id) {
        return { ...p, status: "ACTIVE" as const };
      }
      return p;
    });

    await updateCombatState({
      ...combatState,
      phase: isRoundComplete ? "ROUND_COMPLETE" : "ACTIVE",
      participants: newParticipants,
      currentTurnIndex: isRoundComplete ? 0 : nextIndex,
    });
  };

  const initiateSwap = (participantId: string) => {
    setSwappingFrom(participantId);
  };

  const cancelSwap = () => {
    setSwappingFrom(null);
  };

  const executeSwap = async (targetId: string) => {
    const sorted = getSortedParticipants(combatState.participants);
    const swapper = sorted.find((p) => p.id === swappingFrom);
    const target = sorted.find((p) => p.id === targetId);

    if (!swapper || !target) return;

    // Exchange cards - swapper gets higher, target gets lower
    const swapperCard = swapper.initiativeCard!;
    const targetCard = target.initiativeCard!;

    const newParticipants = combatState.participants.map((p) => {
      if (p.id === swapper.id) {
        return {
          ...p,
          initiativeCard: targetCard,
          status: "WAITED" as const,
        };
      }
      if (p.id === target.id) {
        return {
          ...p,
          initiativeCard: swapperCard,
          status: "ACTIVE" as const,
        };
      }
      return p;
    });

    // Find new turn index after swap
    const newSorted = getSortedParticipants(newParticipants);
    const newTurnIndex = newSorted.findIndex((p) => p.status === "ACTIVE");

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      currentTurnIndex: newTurnIndex >= 0 ? newTurnIndex : 0,
    });

    setSwappingFrom(null);
  };

  const getValidSwapTargets = (): Participant[] => {
    const sorted = getSortedParticipants(combatState.participants);
    const current = sorted[combatState.currentTurnIndex];
    if (!current) return [];

    return sorted.filter(
      (p) =>
        p.id !== current.id &&
        p.status !== "ACTED" &&
        p.status !== "WAITED" &&
        (p.initiativeCard ?? 0) > (current.initiativeCard ?? 0)
    );
  };

  const addFerocity = async (participantId: string) => {
    const participant = combatState.participants.find((p) => p.id === participantId);
    if (!participant || participant.hasVeteran) return;

    const duplicate: Participant = {
      id: crypto.randomUUID(),
      tokenId: participant.tokenId,
      name: participant.name,
      customName: participant.customName,
      initiativeCard: null,
      status: "PENDING",
      controlledBy: participant.controlledBy,
      hasVeteran: false, // Veteran tokens cannot get Ferocity
      previousCard: null,
    };

    await updateCombatState({
      ...combatState,
      participants: [...combatState.participants, duplicate],
    });
  };

  const toggleVeteran = async (participantId: string) => {
    const newParticipants = combatState.participants.map((p) =>
      p.id === participantId ? { ...p, hasVeteran: !p.hasVeteran } : p
    );
    await updateCombatState({ ...combatState, participants: newParticipants });
  };

  const newRound = async () => {
    const newParticipants = combatState.participants.map((p) => ({
      ...p,
      // Veterans may keep the card they held at the end of this round (post-swap)
      previousCard: isVeteran(p) ? p.initiativeCard : null,
      initiativeCard: null,
      status: "PENDING" as const,
    }));

    await updateCombatState({
      ...combatState,
      phase: "DRAWING",
      roundNumber: combatState.roundNumber + 1,
      participants: newParticipants,
      currentTurnIndex: 0,
      drawnCards: [],
    });
  };

  const endCombat = async () => {
    await OBR.room.setMetadata({ [METADATA_KEY]: undefined });
    setCombatState(INITIAL_COMBAT_STATE);
    await OBR.notification.show("Combat ended");
  };

  const removeParticipant = async (participantId: string) => {
    const participant = combatState.participants.find((p) => p.id === participantId);
    const newParticipants = combatState.participants.filter(
      (p) => p.id !== participantId
    );

    // Return card to pool if drawn
    let newDrawnCards = combatState.drawnCards;
    if (participant?.initiativeCard) {
      newDrawnCards = combatState.drawnCards.filter(
        (c) => c !== participant.initiativeCard
      );
    }

    // Adjust turn index
    const sorted = getSortedParticipants(combatState.participants);
    const removedIndex = sorted.findIndex((p) => p.id === participantId);
    let newTurnIndex = combatState.currentTurnIndex;
    if (removedIndex !== -1 && removedIndex < combatState.currentTurnIndex) {
      newTurnIndex = Math.max(0, combatState.currentTurnIndex - 1);
    }

    await updateCombatState({
      ...combatState,
      participants: newParticipants,
      drawnCards: newDrawnCards,
      currentTurnIndex: newTurnIndex,
    });
  };

  const addParticipants = async () => {
    const selection = await OBR.player.getSelection();
    if (!selection || selection.length === 0) {
      await OBR.notification.show("Select tokens to add", "WARNING");
      return;
    }

    const existingTokenIds = new Set(combatState.participants.map((p) => p.tokenId));
    const items = await OBR.scene.items.getItems(selection);

    const newItems = items.filter((item: Item) => !existingTokenIds.has(item.id));
    if (newItems.length === 0) {
      await OBR.notification.show("Selected tokens are already in combat", "WARNING");
      return;
    }

    const newParticipants = newItems.map((item) => buildParticipant(item, partyPlayers));

    await updateCombatState({
      ...combatState,
      participants: [...combatState.participants, ...newParticipants],
    });

    await OBR.notification.show(`Added ${newParticipants.length} participant(s)`);
  };

  // === RENDER ===

  if (!isReady) {
    return <div className="loading">Loading...</div>;
  }

  const sorted = getSortedParticipants(combatState.participants);
  const allDrawn = combatState.participants.every((p) => p.initiativeCard !== null);
  const currentParticipant = sorted[combatState.currentTurnIndex];
  const validSwapTargets = getValidSwapTargets();
  const isGM = role === "GM";

  const getStatusText = (): string => {
    if (!combatState.isActive) return "No Combat";
    if (combatState.phase === "DRAWING") return `Round ${combatState.roundNumber} - Drawing`;
    if (combatState.phase === "ROUND_COMPLETE") return `Round ${combatState.roundNumber} - Complete`;
    return `Round ${combatState.roundNumber} - Active`;
  };

  const vetGateOpen = isVeteranGateOpen();

  const getParticipantStatusText = (p: Participant): string => {
    if (p.status === "ACTIVE") return "Active";
    if (p.status === "ACTED") return "Acted";
    if (p.status === "WAITED") return "Waited";
    if (isUndecidedVeteran(p)) return `Keep (${p.previousCard}) or Draw?`;
    if (combatState.phase === "DRAWING" && p.initiativeCard === null) {
      return vetGateOpen ? "Draw card" : "Waiting for Veterans";
    }
    return "";
  };

  // Determine display order
  const displayParticipants =
    combatState.phase === "DRAWING"
      ? combatState.participants
      : sorted.length > 0
      ? sorted
      : combatState.participants;

  return (
    <div className={`app ${theme.toLowerCase()}`}>
      {/* Header */}
      <div className="header">
        <h1>Draw Initiative</h1>
        <span className="status-badge">{getStatusText()}</span>
      </div>

      {/* No Combat State */}
      {!combatState.isActive && (
        <div className="empty-state">
          <p>No active combat</p>
          {isGM && (
            <button className="btn-primary" onClick={startCombat}>
              Start Combat
            </button>
          )}
          {!isGM && <p>Waiting for GM to start combat</p>}
        </div>
      )}

      {/* Combat Active */}
      {combatState.isActive && (
        <>
          <div className="scroll-area">
          {/* Participant List */}
          <div className="participant-list">
            {displayParticipants.map((p) => {
              const isActive = p.status === "ACTIVE" && combatState.phase === "ACTIVE";
              const canDraw =
                combatState.phase === "DRAWING" &&
                p.initiativeCard === null &&
                canControl(p);

              const canSetCard = isGM && combatState.phase === "DRAWING";

              return (
                <Fragment key={p.id}>
                <div
                  className={`participant-row ${isActive ? "active" : ""} ${
                    p.status === "ACTED" ? "acted" : ""
                  } ${p.status === "WAITED" ? "waited" : ""}`}
                >
                  {/* Initiative Card */}
                  {canSetCard ? (
                    <button
                      className={`initiative-card settable ${p.initiativeCard === null ? "empty" : ""} ${
                        cardPickerId === p.id ? "open" : ""
                      }`}
                      onClick={() => setCardPickerId(cardPickerId === p.id ? null : p.id)}
                      title="Set card"
                      aria-expanded={cardPickerId === p.id}
                    >
                      {p.initiativeCard ?? "?"}
                    </button>
                  ) : (
                    <div className={`initiative-card ${p.initiativeCard === null ? "empty" : ""}`}>
                      {p.initiativeCard ?? "?"}
                    </div>
                  )}

                  {/* Info */}
                  <div className="participant-info">
                    <div className="participant-name-row">
                      {isGM && combatState.phase === "DRAWING" && editingNameId === p.id ? (
                        <input
                          className="participant-name-input"
                          value={editingNameValue}
                          onChange={(e) => setEditingNameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveCustomName(p.id, editingNameValue);
                            if (e.key === "Escape") setEditingNameId(null);
                          }}
                          onBlur={() => saveCustomName(p.id, editingNameValue)}
                          autoFocus
                        />
                      ) : (
                        <div
                          className={`participant-name ${isGM && combatState.phase === "DRAWING" ? "editable" : ""}`}
                          onClick={() => {
                            if (isGM && combatState.phase === "DRAWING") {
                              setEditingNameId(p.id);
                              setEditingNameValue(getDisplayName(p));
                            }
                          }}
                        >
                          {getDisplayName(p)}
                        </div>
                      )}
                      {hasFerocity(p) ? null : combatState.phase === "DRAWING" && canControl(p) ? (
                        <button
                          className={`veteran-toggle ${p.hasVeteran ? "on" : ""}`}
                          onClick={() => toggleVeteran(p.id)}
                          aria-pressed={p.hasVeteran}
                          aria-label="Veteran heroic ability"
                          title={
                            p.hasVeteran
                              ? "Veteran: may keep previous card (−1 WP). Click to remove."
                              : "Mark as Veteran (heroic ability)"
                          }
                        >
                          <VeteranIcon active={p.hasVeteran} />
                        </button>
                      ) : (
                        p.hasVeteran && (
                          <span
                            className="veteran-toggle on"
                            role="img"
                            aria-label="Veteran heroic ability"
                            title="Veteran heroic ability"
                          >
                            <VeteranIcon active />
                          </span>
                        )
                      )}
                    </div>
                    <div className="participant-status">
                      {getParticipantStatusText(p)}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="participant-actions">
                    {isGM &&
                      combatState.phase === "DRAWING" &&
                      p.controlledBy === "GM" &&
                      !p.hasVeteran && (
                      <button
                        className="btn-secondary btn-small"
                        onClick={() => addFerocity(p.id)}
                        title="Add Ferocity"
                      >
                        +Ferocity
                      </button>
                    )}
                    {canDraw && isUndecidedVeteran(p) && (
                      <button
                        className="btn-primary btn-small"
                        onClick={() => keepCard(p.id)}
                        disabled={combatState.drawnCards.includes(p.previousCard!)}
                        title={
                          combatState.drawnCards.includes(p.previousCard!)
                            ? "Card taken"
                            : "Keep previous card (−1 WP)"
                        }
                      >
                        Keep {p.previousCard}
                      </button>
                    )}
                    {canDraw && (
                      <button
                        className="btn-primary btn-small"
                        onClick={() => drawCard(p.id)}
                        disabled={!isUndecidedVeteran(p) && !vetGateOpen}
                        title={
                          !isUndecidedVeteran(p) && !vetGateOpen
                            ? "Waiting for Veterans to keep or draw"
                            : undefined
                        }
                      >
                        Draw
                      </button>
                    )}

                    {isGM && (
                      <button
                        className="btn-danger btn-small"
                        onClick={() => removeParticipant(p.id)}
                        title="Remove"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                {/* GM card picker */}
                {canSetCard && cardPickerId === p.id && (
                  <div className="card-picker" ref={cardPickerRef}>
                    <div className="card-picker-title">Set card for {getDisplayName(p)}</div>
                    <div className="card-picker-grid">
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                        const holder = combatState.participants.find(
                          (o) => o.initiativeCard === n
                        );
                        const isCurrent = holder?.id === p.id;
                        const isTaken = !!holder && !isCurrent;
                        return (
                          <button
                            key={n}
                            className={`initiative-card card-picker-option ${
                              isCurrent ? "current" : ""
                            } ${isTaken ? "taken" : ""}`}
                            onClick={() => setCard(p.id, n)}
                            title={
                              isCurrent
                                ? "Current card"
                                : isTaken
                                ? `Held by ${getDisplayName(holder!)} — swap`
                                : `Set card ${n}`
                            }
                          >
                            {n}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                </Fragment>
              );
            })}
          </div>

          {/* Active Turn Actions */}
          {combatState.phase === "ACTIVE" && currentParticipant && canControl(currentParticipant) && (
            <div className="action-buttons sticky-actions">
              {swappingFrom === null ? (
                <>
                  <button className="btn-primary btn-full" onClick={act}>
                    Act
                  </button>
                  {validSwapTargets.length > 0 && (
                    <button
                      className="btn-secondary btn-full"
                      onClick={() => initiateSwap(currentParticipant.id)}
                    >
                      Wait
                    </button>
                  )}
                </>
              ) : (
                <div className="swap-targets">
                  <h4>Select swap target:</h4>
                  {validSwapTargets.map((t) => (
                    <button
                      key={t.id}
                      className="swap-target-btn btn-secondary"
                      onClick={() => executeSwap(t.id)}
                    >
                      <span className="initiative-card">{t.initiativeCard}</span>
                      <span>{getDisplayName(t)}</span>
                    </button>
                  ))}
                  <button className="btn-danger btn-full" onClick={cancelSwap}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Phase-specific GM actions */}
          {isGM && combatState.phase === "DRAWING" && (
            <div className="action-buttons sticky-actions">
              <button className="btn-secondary btn-full" onClick={drawAllCards} disabled={allDrawn}>
                Draw All Cards
              </button>
              <button className="btn-primary btn-full" onClick={startRound} disabled={!allDrawn}>
                Start Round
              </button>
            </div>
          )}

          {isGM && combatState.phase === "ROUND_COMPLETE" && (
            <div className="action-buttons sticky-actions">
              <button className="btn-primary btn-full" onClick={newRound}>
                Draw New Round
              </button>
            </div>
          )}

          </div>

          {/* Footer */}
          <div className="footer">
            <div className="footer-buttons">
              {isGM && combatState.phase === "DRAWING" && (
                <button className="btn-secondary" onClick={addParticipants}>
                  Add Participants
                </button>
              )}
              {isGM && (
                <button className="btn-danger" onClick={endCombat}>
                  End Combat
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default App;
