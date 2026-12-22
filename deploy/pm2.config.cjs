// pm2 process for the Tug of Tails server (run from ~/tug-mb/app on the VPS).
// It only listens on localhost; the Cloudflare tunnel publishes it. The box also runs another app
// as `tug` on port 8797 (~/tug): different name, port and folder, never touched from here.
module.exports = {
  apps: [
    {
      name: "tug-mb",
      cwd: "./apps/server",
      script: "src/main.ts",
      interpreter: "node", // pnpm's .bin/tsx is a shell script, which pm2 can't run
      interpreter_args: "--import tsx --env-file=../../.env",
      env: { NODE_ENV: "production", PORT: "8798", HOST: "127.0.0.1" },
      max_memory_restart: "450M",
      kill_timeout: 8000, // time to save the oracle history on restarts
      time: true,
    },
  ],
};
