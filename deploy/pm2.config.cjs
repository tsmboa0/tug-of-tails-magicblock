// pm2 process for the Tug of Tails server (run from ~/tug/app on the VPS).
// It only listens on localhost; the Cloudflare tunnel publishes it.
module.exports = {
  apps: [
    {
      name: "tug",
      cwd: "./apps/server",
      script: "src/main.ts",
      interpreter: "node", // pnpm's .bin/tsx is a shell script, which pm2 can't run
      interpreter_args: "--import tsx --env-file=../../.env",
      env: { NODE_ENV: "production", PORT: "8797", HOST: "127.0.0.1" },
      max_memory_restart: "400M",
      time: true,
    },
  ],
};
