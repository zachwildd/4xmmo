// Factions: who the ships that sail themselves belong to. A player's ships are in none: they
// belong to the player. Every faction sails alike for now, each kind of ship in the way its row in
// kinds/ships.ts says, and that row names its faction too. What a faction looks like is in
// render3d/nameplates.ts.

export type FactionId = 'traders' | 'navy' | 'pirates';
