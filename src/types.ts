export type CombatPhase = "DRAWING" | "ACTIVE" | "ROUND_COMPLETE";

export type ParticipantStatus = "PENDING" | "ACTIVE" | "ACTED" | "WAITED";

export interface Participant {
  id: string;
  tokenId: string;
  name: string;
  customName: string | null;
  initiativeCard: number | null;
  status: ParticipantStatus;
  controlledBy: string; // Player ID or "GM"
  hasVeteran: boolean; // Veteran heroic ability: may keep previous round's card
  previousCard: number | null; // Card held at end of previous round (Veterans only)
}

export interface CombatState {
  isActive: boolean;
  phase: CombatPhase;
  roundNumber: number;
  participants: Participant[];
  currentTurnIndex: number;
  drawnCards: number[];
}

export const INITIAL_COMBAT_STATE: CombatState = {
  isActive: false,
  phase: "DRAWING",
  roundNumber: 0,
  participants: [],
  currentTurnIndex: 0,
  drawnCards: [],
};

// Fill in fields missing from combat state saved by older versions
export const normalizeCombatState = (state: CombatState): CombatState => ({
  ...state,
  participants: state.participants.map((p) => ({
    ...p,
    hasVeteran: p.hasVeteran ?? false,
    previousCard: p.previousCard ?? null,
  })),
});

export const METADATA_KEY = "com.dragonbane-initiative/combat-state";
