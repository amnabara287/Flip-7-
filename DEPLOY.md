# Deploy Seven Flip Rooms online

This app is a Node.js + Express + Socket.IO web game. It needs a web service that can run Node.js.

## Render setup

1. Create a GitHub repository and upload all files from this folder.
2. Go to Render and create a new Web Service.
3. Connect the GitHub repository.
4. Use these settings:
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `npm start`
5. Deploy.
6. Open the generated public URL and share it with friends.

The app reads the server port from `process.env.PORT`, so it should work on most Node hosting services.

## Local setup

```bash
npm install
npm start
```

Then open http://localhost:3000
