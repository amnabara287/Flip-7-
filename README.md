# Seven Flip Rooms

A complete web-based room card game inspired by the push-your-luck feel of Flip 7, but with original naming, UI, and generic card labels.

## Features

- Create a private room code
- Join by room code or invite link
- 2–8 players per room
- Host-only game start
- Game cannot start with fewer than 2 players
- Real-time turns using Socket.IO
- Push-your-luck draw/bank gameplay
- Number cards, boost cards, shield cards, freeze cards, and forced Flip 3 cards
- First player to 200 points wins
- Mobile-friendly browser UI

## Run locally

1. Install Node.js 18 or newer.
2. Unzip this project.
3. Open a terminal inside the project folder.
4. Run:

```bash
npm install
npm start
```

5. Open:

```text
http://localhost:3000
```

To test multiplayer on one computer, open the same link in two different browser tabs. Create a room in the first tab, then join from the second tab using the room code.

## Deploying online

This app is a normal Node.js app. You can deploy it to services like Render, Railway, Fly.io, or a VPS.

Use:

```bash
npm install
npm start
```

The server uses the `PORT` environment variable automatically when the host provides one.

## Game rules in this version

- On your turn, choose **Flip** or **Bank**.
- Number cards score their face value.
- If you flip a number you already have, you bust and score 0 for the round.
- A Shield protects you from one duplicate number.
- Boost cards add points to your current round score.
- Freeze banks your current round score immediately.
- Flip 3 forces three extra flips.
- Reaching seven unique numbers ends the round for you and adds a +15 bonus.
- First player to 200 total points wins.

## Important note

This is not an official Flip 7 product and does not include official branding, art, copyrighted text, or assets. It is an original web implementation of a similar push-your-luck room-card concept.
