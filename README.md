# Play

### Online

Play the game without downloading https://wwwxkz.github.io/warSeason/

### Download

You can download by clicking <a href="https://github.com/wwwxkz/warSeason/archive/refs/heads/main.zip">here</a>, then extract the .zip file, and open index.html 

You can have more information about the game by opening your browser's dev console (usually by clicking F12) and going to console option. There will be logs about all the game actions, and functions not integrated with the interface yet.

### Run the server

With Docker: `docker compose up -d --build`. Without it (Node 22 or newer): `npm start`. The game is at http://localhost:8080 with Docker and http://localhost:3000 with `npm start`

### How to play

The interface is in Portuguese. Each turn has three steps, as in the War board game: reinforce, attack and move. The first round is only for placing armies. The book icon in the game opens a step-by-step tutorial.

**Reinforce.** You receive points: one per two territories you hold (at least 3), plus a bonus for each whole continent. Buy units with them:

| Unit | Cost | Hits to destroy | Special |
|---|---|---|---|
| Soldier | 1 | 1 | |
| Artillery | 2 | 1 | 3 shots before the fight, each hits on 5 or 6 (at most 3 guns fire) |
| Tank | 3 | 2 | +1 when attacking, can move 2 territories |

Every territory starts with 3 soldiers. You can undo placements, and you can end the step early to keep the unspent points.

**Attack.** Tap a territory of yours, then the ⚔ mark on an enemy. Attack as many times as you like. The attack starts at once. Every troop that can leave goes. They fight until they conquer the territory or fall: survivors move in, and whoever stayed home is safe if the attack fails. Under the hood each exchange compares up to 3 rolls per side and ties go to the defender. Losses are soldiers first, then artillery, tanks last. Your weakest unit always stays behind. Artillery fires the first time each turn its territory attacks.

**Move.** After attacking, tap a territory of yours and the ➜ mark on the destination. Move as often as you like, but each unit only once per turn. Units go to a neighboring territory of yours; tanks alone may go 2 territories, through your own land.

**Cards.** You get at most one card a turn: a 50% chance on your second conquest, certain on the third. A die decides which: 1-2 soldier, 3-4 artillery, 5 tank, 6 joker. Trade three equal or three different ones (jokers are wild). The value grows for everybody: 4, 6, 8, 10, 12, 15, then +5. If you own the territory on a traded card it gets 2 soldiers. With 5 or more cards you must trade. Eliminating a player gives you their cards.

**Reinforcement cards.** Conquering 3 territories in one turn gives a card worth 3 extra points, to use in any of your reinforce steps.

**Soldiers only.** The host can turn this on in the room: no tanks or artillery, and every card is a soldier.

**Winning.** In mission mode each player (or team) has a secret objective: conquer two continents, hold a number of territories, hold territories with at least 2 units, or eliminate an opponent. The other modes are quick (3 more territories) and world domination. Victory is only confirmed at the end of a round.

### Create your own map

Add the territories and borders in `maps.js`, list its continents (every territory in exactly one) and add the matching polygons to `mapshapes.js`.

# About
### What

Risk is a strategy board game of diplomacy, conflict and conquest for two to six players. The standard version is played on a board depicting a political map of the world, divided into forty-two territories, which are grouped into six continents. Turns rotate among players who control armies of playing pieces with which they attempt to capture territories from other players, with results determined by dice rolls. Players may form and dissolve alliances during the course of the game. The goal of the game is to occupy every territory on the board and, in doing so, eliminate the other players. The game can be lengthy, requiring several hours to multiple days to finish. European versions are structured so that each player has a limited "secret mission" objective that shortens the game.
<br>
-> From wikipedia <a href="https://en.wikipedia.org/wiki/Risk_(game)">Source</a>
<br><br>
Based on Board Game "War" by Grow, widely known as "Risk" or "La Conquête du Monde"

### Why

As a group of friends was playing War in its online version, we came across many ideas and improvements to the game, here is a quick list and goals we want to address with this project:

- Team mode <br>
  When playing with 5 or 6 players we often created teams and tried to win with one goal or another, having a Team mode and just one Goal for both makes this interaction easier
  
- Alliances <br>
  Having a contract for X time of rounds is a fair and simple way to set alliances and encourage conversations   while playing the game
  
- Winning just at the end of the round <br>
  Giving players time to address an enemy wins makes the game more dynamic, as the enemy has to plan well his     last round, and the players can address the situation together as everyone knows what is about to happen
  
- More maps <br>
  World map and Roman empire are awesome, but South/North America and other regions would be even better
  
- HTML5 and Javascript ES6 <br>
  War was made in Flash, having an HTML5 and ES6 option is not just faster, but more reliable and compatible with new versions of browsers deactivating Flash
  
- Events <br>
  Wars, Tsunamis, Pandemics, and world events make the game more dynamic and fun to play as the game is never   predictable and no one has sure of winning a game

- Connections problems <br>
  Whenever someone lost connection and the round passes, the troops got from the round are never placed in a country and it gets lost in the next round. Saving it for the next round does not alter the gameplay and makes the reconnection process less painful

Previously named as mextWar <br>
MEXT comes from Monbukagakusho, a Japanese scholarships that brought everyone together
<br>
-> It is interesting, check it out <a href="https://en.wikipedia.org/wiki/Monbukagakusho_Scholarship">here</a>

### How

- Frontend
  - CSS
  - Javascript
  - <a href="https://threejs.org/">three.js</a>
    
- Backend 
  - Javascript
- Server / Client
  - Gathering options

### Dev Progress

Game rules (`engine.js`, `rooms.js`, `maps.js`, covered by `node --test`)

- [X] Restrict attack to border countries
- [X] Random territory deal and player colors
- [X] Missions and quick / world modes, victory at the end of the round
- [X] Soldiers, tanks and artillery
- [X] Continent bonuses
- [X] Cards with progressive trades
- [X] Attack as long as you can
- [X] Auto round end and turn time limit
- [X] FromCountry never goes below 1
- [X] World events
- [X] Reinforcement cards and soldiers-only games
- [X] Teams and alliances
- [X] Bots that play step by step
- [X] Server / client rooms with invite code, ready check, chat and rematch
- [X] Vote for the next map

Interface

- [X] Choose how many troops attack; survivors occupy the territory
- [X] Dark theme, volume control and step-by-step tutorial
- [X] Player and total troops
- [X] Turn steps
- [X] Cards
- [X] 3D tabletop board (three.js), animated battles and sound effects
- [X] Solo mode against bots, running in the browser

Not planned yet

- [ ] Add players by IP (rooms are joined by invite code instead)
