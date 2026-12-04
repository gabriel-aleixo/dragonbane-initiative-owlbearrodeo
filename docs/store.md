---
title: Draw Initiative for Dragonbane
description: Initiative tracker using the Dragonbane RPG card-based system
author: Gabe A.
image: https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/hero.jpg
icon: https://drawinitiative.gabrielaleixo.com/icon.svg
tags:
  - combat
manifest: https://drawinitiative.gabrielaleixo.com/manifest.json
learn-more: https://drawinitiative.gabrielaleixo.com
---

# Draw Initiative for Dragonbane

An Owlbear Rodeo extension that implements the Dragonbane RPG initiative system. Manage combat turns using a card-based initiative mechanic where participants can act or swap their position in the turn order.

## How It Works

In the Dragonbane RPG, initiative is determined by drawing numbered cards (1–10) from a shared deck. Each participant draws one card per round, and turns proceed from lowest number to highest. Players can wait and swap cards with others to take their turn strategically. This extension automates the entire system directly inside Owlbear Rodeo, including the Veteran heroic ability and the Surprise rules.

## Features

### Starting Combat

The GM opens the initiative tracker extension and selects one or more tokens on the battle map. The GM clicks **"Start Combat"** button and all selected tokens are added as combat participants. At this point, the GM can edit the names of the participants, add or remove participants, duplicate participants for Ferocity, mark Veterans, set specific cards for a Surprise attack (see below), and start the drawing phase.

![Starting Combat](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/hero.jpg)

#### Ferocity

Some monsters have a Ferocity score, allowing them to take multiple turns per round. To handle this, the GM can click **"+Ferocity"** next to a participant to create a duplicate entry in the initiative list. Each entry draws its own initiative card. The GM can click "+Ferocity" multiple times for Ferocity 3, 4, etc. Ferocity and Veteran (below) can't be combined: a Veteran has no "+Ferocity" button, and a token with Ferocity entries has no Veteran medal icon.


### Drawing Phase

Each round begins with participants drawing cards from the deck. The GM controls when drawing starts, and each player draws their own card. The GM also has the ability to draw all cards for all participants at once. Once all cards are drawn, the GM clicks **"Start Round"** to start the round.

![Drawing Phase](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/gm-initial-view.jpg)

#### Veteran

Characters with the Veteran heroic ability can spend 1 WP at the start of a round to keep the initiative card they held at the end of the previous round. During the drawing phase, the GM or the player who owns the token clicks the **medal icon** next to the participant's name to mark them as a Veteran (the icon turns solid when on). From the next round on, Veterans choose first: **"Keep"** their previous card or **"Draw"** a new one. Everyone else can draw once all Veterans have decided, so any card a Veteran gives up is back in the deck. The extension does not track Willpower Points, so remember to deduct 1 WP on your character sheet.

![Veteran deciding: GM view](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/gm-veteran-chose.jpg)
![Others waiting for Veterans: player view](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/player-waiting-veterans.jpg)

#### Set Card and Surprise

During the drawing phase of any round, the GM can click a participant's card to pick a specific number. Picking a card someone else already holds swaps the two cards. Use this for the Surprise rules: in round 1, set the card each surprising participant chose, then let everyone else draw from the cards that remain. It is also handy to fix mistakes.

![Set Card](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/gm-set-card.jpg)

### Active Round

Once the round starts, the participants are sorted by initiative number (ascending: 1 first, then 2, etc.). The participant with the lowest number is highlighted as the **active turn**. The active participant can click **"Act"** to complete their turn and advance to the next number, or click **"Wait"** to swap their initiative card with another participant who has a higher card number and hasn't acted yet. The swapper is marked as "waited" and can no longer be targeted for swaps.

![Active Round: Wait and pick a swap target](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/player-wait.jpg)

### GM and Player Roles

The GM sees full controls — add/remove participants, start rounds, set cards, and manage all combatants. Players see the whole initiative list but only get buttons for their own character: drawing their card, marking Veteran and choosing Keep or Draw, and Act or Wait on their turn.

A token belongs to a player when they are set as its owner before the GM starts combat. This is done by clicking the token on the map and selecting the Owner option in the token toolbar.

![Player View](https://raw.githubusercontent.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/master/docs/images/player-turn.jpg)

### Real-Time Sync

All combat state is synced in real time through Owlbear Rodeo's room metadata. State persists across page refreshes and scene changes — no data is lost if someone disconnects. *Note on race conditions*: in the rare case two players click draw at the same time and happen to draw the same card, once the state is synced, one of the players may see their card number refreshed to a new number.

## Installation

1. Copy the manifest URL: `https://drawinitiative.gabrielaleixo.com/manifest.json`
2. In Owlbear Rodeo, open the extensions menu
3. Paste the manifest URL and add the extension

## Support

Found a bug or have a feature request? Open an issue on [GitHub](https://github.com/gabriel-aleixo/dragonbane-initiative-owlbearrodeo/issues).

## Changelog

- **1.2.1:** Participants are named after their token's label (fixes identical names like "Undead"). More reliable syncing when tokens are deleted.
- **1.2.0:** Veteran heroic ability (Keep or Draw). GM Set card tool for Surprise rules.
- **1.1.0:** GM can Wait (swap) for NPCs and monsters. Player-owned tokens show the player's name. GM can rename participants. Taller, scrollable layout.
- **1.0.0:** Initial release.
