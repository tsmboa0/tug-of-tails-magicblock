// pm2 process for the Tug of Tails MagicBlock edition (run from ~/tug-mb/app on the VPS).
// It only listens on localhost; the Cloudflare tunnel publishes it. The original game's `tug`
// process (port 8797, ~/tug) is separate and untouched.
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
